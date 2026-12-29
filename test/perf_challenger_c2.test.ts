import crypto from "node:crypto";
import { Readable } from "node:stream";
import zlib from "node:zlib";

import {
  DynamicEvaluator,
  KnxApplicationProgram,
  KnxDataDecode,
  KnxDataEncoder,
  KnxProject,
  SystemBCompiler,
  ZipReader,
  ZipWriter,
  computeCrc32,
  deriveEts6ZipPassword,
  parseApplicationProgramStream,
} from "../src";
import { InvalidParametersForDpt } from "../src/errors/DPTNotFound";
import { scanXmlSync } from "../src/project/KnxProjectXmlParser";

describe("Gate 2 Challenger C2 — Boundary & Regression Probes", () => {
  describe("1. DPT Dispatch, Validation & Bitfield Parity", () => {
    test("interleaved KnxDataDecode.resolveDpt vs KnxDataEncoder.resolveDpt for 15.000 and 12.002", () => {
      const decResolve = (d: string | number) => (KnxDataDecode as any).resolveDpt(d);
      const encResolve = (d: string | number) => (KnxDataEncoder as any).resolveDpt(d);

      for (let i = 0; i < 8; i++) {
        expect(decResolve("15.000")).toBe(15000);
        expect(encResolve("15.000")).toBe(15);
        expect(decResolve("12.002")).toBe(12002);
        expect(encResolve("12.002")).toBe(12);
        expect(encResolve("15.000")).toBe(15);
        expect(decResolve("15.000")).toBe(15000);
        expect(encResolve("12.002")).toBe(12);
        expect(decResolve("12.002")).toBe(12002);
        expect(decResolve(15000)).toBe(15000);
        expect(encResolve(15000)).toBe(15);
        expect(decResolve(12002)).toBe(12002);
        expect(encResolve(12002)).toBe(12);
      }
    });

    test("encodeThisOnlyVerify validates valid and rejects invalid layout/enum DPTs", () => {
      const valid19 = {
        year: 2025,
        month: 5,
        dayOfMonth: 12,
        dayOfWeek: 1,
        hour: 14,
        minutes: 30,
        seconds: 45,
        summerTime: true,
        timeInvalid: false,
        dayOfWeekInvalid: false,
        dateInvalid: false,
        yearInvalid: false,
        workingDayInvalid: false,
        workingDay: true,
        fault: false,
        reliableSource: true,
        externalSync: false,
      };
      expect(KnxDataEncoder.encodeThisOnlyVerify("19.001", valid19)).toBe(valid19);
      expect(KnxDataEncoder.encodeThisOnlyVerify("20.001", "slave")).toBe("slave");
      expect(KnxDataEncoder.encodeThisOnlyVerify("20.100", "gas")).toBe("gas");
      const valid221 = { manufacturerCode: 0x00fa, incrementedNumber: 0x12345678 };
      expect(KnxDataEncoder.encodeThisOnlyVerify("221.001", valid221)).toBe(valid221);

      expect(() => KnxDataEncoder.encodeThisOnlyVerify("19.001", { ...valid19, month: 0 })).toThrow(
        InvalidParametersForDpt,
      );
      expect(() =>
        KnxDataEncoder.encodeThisOnlyVerify("19.001", { ...valid19, hour: 24, minutes: 1, seconds: 0 }),
      ).toThrow(InvalidParametersForDpt);
      expect(() => KnxDataEncoder.encodeThisOnlyVerify("20.001", 3 as any)).toThrow(InvalidParametersForDpt);
      expect(() => KnxDataEncoder.encodeThisOnlyVerify("20.100", 99 as any)).toThrow(InvalidParametersForDpt);
      expect(() => KnxDataEncoder.encodeThisOnlyVerify("20.100", "Unknown" as any)).toThrow(InvalidParametersForDpt);
      expect(() =>
        KnxDataEncoder.encodeThisOnlyVerify("221.001", { manufacturerCode: -1, incrementedNumber: 1 }),
      ).toThrow(InvalidParametersForDpt);
      expect(() =>
        KnxDataEncoder.encodeThisOnlyVerify("221.001", { manufacturerCode: 1, incrementedNumber: 4294967296 }),
      ).toThrow(InvalidParametersForDpt);
    });

    test("unaligned bitfields in readBits/writeBits and UTF-8 / Latin-1 edge cases", () => {
      const v217 = { magic: 25, version: 19, revision: 53 };
      expect(KnxDataDecode.decodeThis("217.001", KnxDataEncoder.encodeThis("217.001", v217))).toEqual(v217);

      const v237 = {
        group: true,
        read: false,
        lampFailure: true,
        ballastFailure: false,
        convertorError: true,
        address: 13,
      };
      expect(KnxDataDecode.decodeThis("237.600", KnxDataEncoder.encodeThis("237.600", v237))).toEqual(v237);

      const b16001 = KnxDataEncoder.encodeThis("16.001", { text: "äöüßÿÄÖÜ" });
      expect(KnxDataDecode.decodeThis("16.001", b16001)).toBe("äöüßÿÄÖÜ");
      expect(() => KnxDataEncoder.encodeThis("16.001", { text: "10€" })).toThrow(InvalidParametersForDpt);

      const b16002 = KnxDataEncoder.encodeThis("16.002", { hex: "01 23 AB cd" });
      expect(KnxDataDecode.decodeThis("16.002", b16002)).toEqual({
        hex: "0123ABCD",
        decimal: String(0x0123abcd),
      });

      const utf8Text = "€ ä 中 🚀 Hello!";
      expect(KnxDataDecode.decodeThis("28.001", KnxDataEncoder.encodeThis("28.001", utf8Text))).toBe(utf8Text);
      expect(() => KnxDataEncoder.encodeThis("28.001", "a\0b")).toThrow(InvalidParametersForDpt);
    });
  });

  describe("2. Zip / WinZip AES-256 / CRC-32 & XML Streaming", () => {
    test("WinZip AES-256 roundtrips across 64KB batch boundaries and unaligned offsets", () => {
      const sizes = [0, 1, 15, 16, 17, 31, 64, 65535, 65536, 65537, 131072];
      const rawPwd = "P@ssw0rd-€-🚀";
      const derivedPwd = deriveEts6ZipPassword(rawPwd);

      for (const compress of [false, true]) {
        const writer = new ZipWriter();
        const originals = new Map<string, Buffer>();
        for (let i = 0; i < sizes.length; i++) {
          const sz = sizes[i];
          const buf = sz === 0 ? Buffer.alloc(0) : crypto.randomBytes(sz);
          const name = `entry_${i}_${sz}.bin`;
          originals.set(name, buf);
          writer.addBuffer(name, buf, {
            compress,
            encryption: { method: "aes-256", password: i % 2 === 0 ? rawPwd : derivedPwd },
          });
        }
        const reader = ZipReader.fromBuffer(writer.toBuffer());
        for (let i = 0; i < sizes.length; i++) {
          const name = `entry_${i}_${sizes[i]}.bin`;
          const pwd = i % 2 === 0 ? rawPwd : derivedPwd;
          const out = reader.readEntryBuffer(name, pwd);
          expect(out.equals(originals.get(name)!)).toBe(true);
        }
      }

      const buf = crypto.randomBytes(65537);
      expect(computeCrc32(buf)).toBe(zlib.crc32(buf) >>> 0);
    });

    test("parseApplicationProgramStream handles split multi-byte UTF-8 and <Language> vs <Languages> prefix tags", async () => {
      const pad = "A".repeat(65530 - 300);
      const utf8Str = "€ä中🚀";
      const xml =
        `<?xml version="1.0" encoding="utf-8"?>` +
        `<KNX xmlns="http://knx.org/xml/project/20">` +
        `<ManufacturerData><Manufacturer RefId="M-0001"><ApplicationPrograms>` +
        `<ApplicationProgram Id="M-0001_A-1" ApplicationNumber="1" ApplicationVersion="1" Name="App${pad}${utf8Str}" MaskVersion="MV-07B0">` +
        `<Static><Parameters><Parameter Id="P-1" Name="Param${utf8Str}" ParameterType="PT-1" Value="val-${utf8Str}"/></Parameters></Static>` +
        `<Languages>` +
        `<Language Identifier="de-DE"><TranslationElement RefId="P-1"><LanguageData Attr="x"/><Translation AttributeName="Text" Text="DE ${utf8Str}"/></TranslationElement></Language>` +
        `<Language Identifier="en-US"><TranslationElement RefId="P-1"><Translation AttributeName="Text" Text="EN ${utf8Str}"/><LanguageCode Code="en"/></TranslationElement></Language>` +
        `<Language Identifier="fr-FR"/>` +
        `</Languages>` +
        `</ApplicationProgram></ApplicationPrograms></Manufacturer></ManufacturerData></KNX>`;

      const xmlBuf = Buffer.from(xml, "utf8");
      const chunks3: Buffer[] = [];
      for (let i = 0; i < xmlBuf.length; i += 3) {
        chunks3.push(xmlBuf.subarray(i, Math.min(i + 3, xmlBuf.length)));
      }
      const apps3 = await parseApplicationProgramStream(Readable.from(chunks3), { language: "en-US" });
      expect(apps3).toHaveLength(1);
      expect(apps3[0].name.endsWith(utf8Str)).toBe(true);
      expect(apps3[0].availableLanguages).toEqual(["de-DE", "en-US", "fr-FR"]);
      expect(apps3[0].translations?.get("P-1")?.Text).toBe(`EN ${utf8Str}`);

      const seenTags: string[] = [];
      scanXmlSync(
        `<Root><Language Identifier="de-DE"><LanguageExtra/><Translation Text="skip"/></Language><Languages><Item/></Languages><After/></Root>`,
        {
          onStart(tag, attrs) {
            if (tag === "Language" && attrs.Identifier !== "en-US") return "skip";
            seenTags.push(tag);
          },
        },
      );
      expect(seenTags).toEqual(["Root", "Languages", "Item", "After"]);
    });

    test("parseApplicationProgramStream does not leak '&' from a preceding XML comment into text across chunk boundaries", async () => {
      const chunk1 =
        `<KNX><ManufacturerData><Manufacturer RefId="M-0001"><ApplicationPrograms>` +
        `<ApplicationProgram Id="M-0001_A-1" ApplicationNumber="1" ApplicationVersion="1" Name="AmpTest" MaskVersion="MV-07B0">` +
        `<Static><ParameterTypes><ParameterType Id="PT-1" Name="T1"><TypeNumber SizeInBit="8" Type="unsignedInt"/></ParameterType></ParameterTypes>` +
        `<Parameters><Parameter Id="P-1" Name="P1" ParameterType="PT-1" Value="1"/></Parameters>` +
        `<ParameterRefs><ParameterRef Id="PR-1" RefId="P-1"/></ParameterRefs>` +
        `<ParameterCalculations><ParameterCalculation Id="PC-1" Name="C1" Language="JavaScript">` +
        `<LParameters><ParameterRefRef RefId="PR-1" AliasName="x"/></LParameters>` +
        `<RParameters><ParameterRefRef RefId="PR-1" AliasName="y"/></RParameters>` +
        `<LRTransformation>y = x + <!-- & -->12345`;
      const chunk2 = `;</LRTransformation></ParameterCalculation></ParameterCalculations></Static></ApplicationProgram></ApplicationPrograms></Manufacturer></ManufacturerData></KNX>`;

      const apps = await parseApplicationProgramStream(Readable.from([Buffer.from(chunk1), Buffer.from(chunk2)]));
      expect(apps[0].parameterCalculations[0].lrTransformation).toBe("y = x + 12345;");
    });
  });

  describe("3. DynamicEvaluator, SystemBCompiler & KnxProject", () => {
    test("DynamicEvaluator isolates var/function/let/const/globals and re-evaluates newly active lParameter on pass 2", () => {
      const app: KnxApplicationProgram = {
        id: "M-0001_A-1",
        manufacturerRefId: "M-0001",
        manufacturerId: 1,
        applicationNumber: 1,
        applicationVersion: 1,
        programType: "ApplicationProgram",
        maskVersionId: "MV-07B0",
        maskVersion: 0x07b0,
        name: "CalcTest",
        loadProcedureStyle: "MergedProcedure",
        peiType: 0,
        defaultLanguage: "en-US",
        dynamicTableManagement: false,
        linkable: false,
        isSecureEnabled: false,
        addressTableMaxEntries: 255,
        associationTableMaxEntries: 255,
        options: {
          parameterByteOrder: "BigEndian",
          textParameterEncoding: "us-ascii",
          textParameterZeroTerminate: false,
          preferPartialDownloadIfApplicationLoaded: false,
          supportsExtendedMemoryServices: false,
          supportsExtendedPropertyServices: false,
        },
        codeSegments: new Map(),
        parameterTypes: new Map([
          ["PT-U8", { id: "PT-U8", name: "U8", detail: { kind: "Number", sizeInBit: 8, numberType: "unsignedInt" } }],
        ]),
        parameters: new Map([
          ["P-Gate", { id: "P-Gate", name: "Gate", parameterTypeId: "PT-U8", defaultValue: "0" }],
          ["P-Trigger", { id: "P-Trigger", name: "Trigger", parameterTypeId: "PT-U8", defaultValue: "1" }],
          ["P-C", { id: "P-C", name: "C", parameterTypeId: "PT-U8", defaultValue: "10" }],
          ["P-Out1", { id: "P-Out1", name: "Out1", parameterTypeId: "PT-U8", defaultValue: "0" }],
          ["P-Out2", { id: "P-Out2", name: "Out2", parameterTypeId: "PT-U8", defaultValue: "0" }],
          ["P-Out3", { id: "P-Out3", name: "Out3", parameterTypeId: "PT-U8", defaultValue: "0" }],
        ]),
        parameterRefs: new Map([
          ["PR-Gate", { id: "PR-Gate", refId: "P-Gate" }],
          ["PR-Trigger", { id: "PR-Trigger", refId: "P-Trigger" }],
          ["PR-C", { id: "PR-C", refId: "P-C" }],
          ["PR-Out1", { id: "PR-Out1", refId: "P-Out1" }],
          ["PR-Out2", { id: "PR-Out2", refId: "P-Out2" }],
          ["PR-Out3", { id: "PR-Out3", refId: "P-Out3" }],
        ]),
        comObjects: new Map(),
        comObjectRefs: new Map(),
        parameterCalculations: [
          {
            id: "PC-1",
            name: "Calc1",
            language: "JavaScript",
            lParameters: [{ refId: "PR-Trigger", aliasName: "inp" }],
            rParameters: [{ refId: "PR-Out1", aliasName: "out1" }],
            lrTransformation: `
              const factor = 3;
              let bias = 4;
              var tmp = inp * factor;
              function helper(v) { return v + bias; }
              leakedGlobal = 999;
              out1 = helper(tmp);
            `,
          },
          {
            id: "PC-2",
            name: "Calc2",
            language: "JavaScript",
            lParameters: [{ refId: "PR-Out1", aliasName: "inp" }],
            rParameters: [{ refId: "PR-Out2", aliasName: "out2" }],
            lrTransformation: `
              const factor = 2;
              let bias = (typeof leakedGlobal === "undefined") ? 1 : 100;
              function helper(v) { return v * factor + bias; }
              out2 = helper(inp);
            `,
          },
          {
            id: "PC-3",
            name: "Calc3",
            language: "JavaScript",
            lParameters: [{ refId: "PR-C", aliasName: "cVal" }],
            rParameters: [{ refId: "PR-Out3", aliasName: "out3" }],
            lrTransformation: `out3 = cVal + 5;`,
          },
        ],
        allocators: new Map(),
        moduleDefs: new Map(),
        loadProcedures: [],
        dynamic: [
          { type: "ParameterRefRef", refId: "PR-Trigger" },
          { type: "Assign", targetParamRefRef: "PR-Gate", value: "1" },
          {
            type: "Choose",
            paramRefId: "PR-Gate",
            whens: [{ test: "1", isDefault: false, children: [{ type: "ParameterRefRef", refId: "PR-C" }] }],
          },
        ],
      };

      const res = DynamicEvaluator.evaluate(app);
      expect(res.warnings).toEqual([]);
      expect(res.parameterValues.get("P-Out1")).toBe("7");
      expect(res.parameterValues.get("P-Out2")).toBe("15");
      expect(res.parameterValues.get("P-Out3")).toBe("15");
    });

    test("SystemBCompiler encodes 32-bit signed/unsigned, unaligned bit lengths, and Pass 1->2a->2b precedence", () => {
      const buildApp = (byteOrder: "BigEndian" | "LittleEndian"): KnxApplicationProgram => ({
        id: "M-0001_A-2",
        manufacturerRefId: "M-0001",
        manufacturerId: 1,
        applicationNumber: 2,
        applicationVersion: 1,
        programType: "ApplicationProgram",
        maskVersionId: "MV-07B0",
        maskVersion: 0x07b0,
        name: "CompTest",
        loadProcedureStyle: "MergedProcedure",
        peiType: 0,
        defaultLanguage: "en-US",
        dynamicTableManagement: false,
        linkable: false,
        isSecureEnabled: false,
        addressTableMaxEntries: 255,
        associationTableMaxEntries: 255,
        options: {
          parameterByteOrder: byteOrder,
          textParameterEncoding: "us-ascii",
          textParameterZeroTerminate: false,
          preferPartialDownloadIfApplicationLoaded: false,
          supportsExtendedMemoryServices: false,
          supportsExtendedPropertyServices: false,
        },
        codeSegments: new Map([
          [
            "RS-1",
            { kind: "RelativeSegment", id: "RS-1", size: 32, loadStateMachine: 4, offset: 0, data: Buffer.alloc(32, 0) },
          ],
        ]),
        parameterTypes: new Map([
          ["PT-1b", { id: "PT-1b", name: "1b", detail: { kind: "Number", sizeInBit: 1, numberType: "unsignedInt" } }],
          ["PT-3b", { id: "PT-3b", name: "3b", detail: { kind: "Number", sizeInBit: 3, numberType: "unsignedInt" } }],
          ["PT-7b", { id: "PT-7b", name: "7b", detail: { kind: "Number", sizeInBit: 7, numberType: "unsignedInt" } }],
          ["PT-12b", { id: "PT-12b", name: "12b", detail: { kind: "Number", sizeInBit: 12, numberType: "unsignedInt" } }],
          ["PT-20b", { id: "PT-20b", name: "20b", detail: { kind: "Number", sizeInBit: 20, numberType: "unsignedInt" } }],
          ["PT-24b", { id: "PT-24b", name: "24b", detail: { kind: "Number", sizeInBit: 24, numberType: "unsignedInt" } }],
          ["PT-S32", { id: "PT-S32", name: "S32", detail: { kind: "Number", sizeInBit: 32, numberType: "signedInt" } }],
          ["PT-U32", { id: "PT-U32", name: "U32", detail: { kind: "Number", sizeInBit: 32, numberType: "unsignedInt" } }],
          ["PT-U8", { id: "PT-U8", name: "U8", detail: { kind: "Number", sizeInBit: 8, numberType: "unsignedInt" } }],
        ]),
        parameters: new Map([
          ["P-1b", { id: "P-1b", name: "p1b", parameterTypeId: "PT-1b", defaultValue: "1", memory: { codeSegment: "RS-1", offset: 0, bitOffset: 0 } }],
          ["P-3b", { id: "P-3b", name: "p3b", parameterTypeId: "PT-3b", defaultValue: "5", memory: { codeSegment: "RS-1", offset: 0, bitOffset: 1 } }],
          ["P-7b", { id: "P-7b", name: "p7b", parameterTypeId: "PT-7b", defaultValue: "85", memory: { codeSegment: "RS-1", offset: 0, bitOffset: 4 } }],
          ["P-12b", { id: "P-12b", name: "p12b", parameterTypeId: "PT-12b", defaultValue: "2748", memory: { codeSegment: "RS-1", offset: 1, bitOffset: 3 } }],
          ["P-20b", { id: "P-20b", name: "p20b", parameterTypeId: "PT-20b", defaultValue: "74565", memory: { codeSegment: "RS-1", offset: 3, bitOffset: 0 } }],
          ["P-24b", { id: "P-24b", name: "p24b", parameterTypeId: "PT-24b", defaultValue: "11259375", memory: { codeSegment: "RS-1", offset: 6, bitOffset: 0 } }],
          ["P-S32-Neg1", { id: "P-S32-Neg1", name: "s32n1", parameterTypeId: "PT-S32", defaultValue: "-1", memory: { codeSegment: "RS-1", offset: 10, bitOffset: 0 } }],
          ["P-S32-Min", { id: "P-S32-Min", name: "s32min", parameterTypeId: "PT-S32", defaultValue: "-2147483648", memory: { codeSegment: "RS-1", offset: 14, bitOffset: 0 } }],
          ["P-S32-Max", { id: "P-S32-Max", name: "s32max", parameterTypeId: "PT-S32", defaultValue: "2147483647", memory: { codeSegment: "RS-1", offset: 18, bitOffset: 0 } }],
          ["P-U32-Max", { id: "P-U32-Max", name: "u32max", parameterTypeId: "PT-U32", defaultValue: "4294967295", memory: { codeSegment: "RS-1", offset: 22, bitOffset: 0 } }],
          ["P-Bg", { id: "P-Bg", name: "bg", parameterTypeId: "PT-U8", defaultValue: "17", memory: { codeSegment: "RS-1", offset: 30, bitOffset: 0 } }],
          ["P-ModInact", { id: "P-ModInact", name: "modInact", parameterTypeId: "PT-U8", defaultValue: "99", memory: { codeSegment: "RS-1", offset: 30, bitOffset: 0 } }],
          ["P-Act", { id: "P-Act", name: "act", parameterTypeId: "PT-U8", defaultValue: "51", memory: { codeSegment: "RS-1", offset: 30, bitOffset: 0 } }],
          ["P-Bg2", { id: "P-Bg2", name: "bg2", parameterTypeId: "PT-U8", defaultValue: "68", memory: { codeSegment: "RS-1", offset: 31, bitOffset: 0 } }],
          ["P-ModInact2", { id: "P-ModInact2", name: "modInact2", parameterTypeId: "PT-U8", defaultValue: "99", memory: { codeSegment: "RS-1", offset: 31, bitOffset: 0 } }],
        ]),
        parameterRefs: new Map([
          ["PR-1b", { id: "PR-1b", refId: "P-1b" }],
          ["PR-3b", { id: "PR-3b", refId: "P-3b" }],
          ["PR-7b", { id: "PR-7b", refId: "P-7b" }],
          ["PR-12b", { id: "PR-12b", refId: "P-12b" }],
          ["PR-20b", { id: "PR-20b", refId: "P-20b" }],
          ["PR-24b", { id: "PR-24b", refId: "P-24b" }],
          ["PR-S32-Neg1", { id: "PR-S32-Neg1", refId: "P-S32-Neg1" }],
          ["PR-S32-Min", { id: "PR-S32-Min", refId: "P-S32-Min" }],
          ["PR-S32-Max", { id: "PR-S32-Max", refId: "P-S32-Max" }],
          ["PR-U32-Max", { id: "PR-U32-Max", refId: "P-U32-Max" }],
          ["PR-ModInact", { id: "PR-ModInact", refId: "P-ModInact" }],
          ["PR-Act", { id: "PR-Act", refId: "P-Act" }],
          ["PR-ModInact2", { id: "PR-ModInact2", refId: "P-ModInact2" }],
        ]),
        comObjects: new Map(),
        comObjectRefs: new Map(),
        parameterCalculations: [],
        allocators: new Map(),
        moduleDefs: new Map(),
        loadProcedures: [],
        dynamic: [
          { type: "ParameterRefRef", refId: "PR-1b" },
          { type: "ParameterRefRef", refId: "PR-3b" },
          { type: "ParameterRefRef", refId: "PR-7b" },
          { type: "ParameterRefRef", refId: "PR-12b" },
          { type: "ParameterRefRef", refId: "PR-20b" },
          { type: "ParameterRefRef", refId: "PR-24b" },
          { type: "ParameterRefRef", refId: "PR-S32-Neg1" },
          { type: "ParameterRefRef", refId: "PR-S32-Min" },
          { type: "ParameterRefRef", refId: "PR-S32-Max" },
          { type: "ParameterRefRef", refId: "PR-U32-Max" },
          { type: "Assign", targetParamRefRef: "PR-ModInact", value: "34" },
          { type: "ParameterRefRef", refId: "PR-Act" },
          { type: "Assign", targetParamRefRef: "PR-ModInact2", value: "85" },
        ],
      });

      const imgBE = SystemBCompiler.compile(buildApp("BigEndian")).segmentsById.get("RS-1")!.image;
      expect([imgBE[0], imgBE[1], imgBE[2]]).toEqual([0xda, 0xb5, 0x78]);
      expect([imgBE[3], imgBE[4], imgBE[5]]).toEqual([0x12, 0x34, 0x50]);
      expect([imgBE[6], imgBE[7], imgBE[8]]).toEqual([0xab, 0xcd, 0xef]);
      expect(imgBE.readInt32BE(10)).toBe(-1);
      expect(imgBE.readInt32BE(14)).toBe(-2147483648);
      expect(imgBE.readInt32BE(18)).toBe(2147483647);
      expect(imgBE.readUInt32BE(22)).toBe(4294967295);
      expect(imgBE[30]).toBe(0x33);
      expect(imgBE[31]).toBe(0x55);

      const imgLE = SystemBCompiler.compile(buildApp("LittleEndian")).segmentsById.get("RS-1")!.image;
      expect([imgLE[0], imgLE[1], imgLE[2]]).toEqual([0xda, 0xb5, 0x78]);
      expect([imgLE[3], imgLE[4], imgLE[5]]).toEqual([0x12, 0x34, 0x50]);
      expect([imgLE[6], imgLE[7], imgLE[8]]).toEqual([0xef, 0xcd, 0xab]);
      expect(imgLE.readInt32LE(10)).toBe(-1);
      expect(imgLE.readInt32LE(14)).toBe(-2147483648);
      expect(imgLE.readInt32LE(18)).toBe(2147483647);
      expect(imgLE.readUInt32LE(22)).toBe(4294967295);
    });

    test("KnxProject add -> update -> remove -> re-add maintains lazy indexes and getSnapshot() isolation", () => {
      const proj = KnxProject.create({ name: "ProbeProj" });
      expect(proj.getDevices()).toHaveLength(0);
      expect(proj.getGroupAddresses()).toHaveLength(0);
      expect(proj.getCommunicationMatrix()).toHaveLength(0);

      const d1 = proj.addDevice({ area: 1, line: 1 }, { address: 10, name: "Dev1" });
      const g1 = proj.addGroupAddress({ address: "1/0/1", name: "GA1", datapointType: "1.001" });
      proj.linkComObjectToGroupAddress(d1.id, "O-1", g1.id);

      expect(proj.getDevice("1.1.10")?.id).toBe(d1.id);
      expect(proj.getGroupAddress("1/0/1")?.id).toBe(g1.id);
      expect(proj.getCommunicationMatrix()).toHaveLength(1);

      proj.updateDevice(d1.id, { address: 11, name: "Dev1Updated" });
      proj.updateGroupAddress(g1.id, { address: "1/0/2", name: "GA1Updated" });
      expect(proj.getDevice("1.1.10")).toBeUndefined();
      expect(proj.getDevice("1.1.11")?.name).toBe("Dev1Updated");
      expect(proj.getGroupAddress("1/0/1")).toBeUndefined();
      expect(proj.getGroupAddress("1/0/2")?.name).toBe("GA1Updated");

      expect(proj.removeDevice(d1.id)).toBe(true);
      expect(proj.removeGroupAddress(g1.id)).toBe(true);
      expect(proj.getDevice("1.1.11")).toBeUndefined();
      expect(proj.getGroupAddress("1/0/2")).toBeUndefined();
      expect(proj.getCommunicationMatrix()).toHaveLength(0);

      const d2 = proj.addDevice({ area: 1, line: 1 }, { address: 11, name: "Dev2Readded", id: d1.id });
      const g2 = proj.addGroupAddress({ address: "1/0/2", name: "GA2Readded", id: g1.id });
      proj.linkComObjectToGroupAddress(d2.id, "O-2", g2.id);

      const snap = proj.getSnapshot({ includeCatalogs: true, includeMasterData: true });
      snap.projectInfo.name = "MUTATED";
      snap.installations[0].topology.areas[1].lines[1].devices[0].name = "MUTATED_DEV";
      snap.installations[0].topology.areas[1].lines[1].devices[0].comObjectInstanceRefs[0].links.push("BOGUS");
      snap.installations[0].groupRanges[0].groupRanges[0].groupAddresses[0].name = "MUTATED_GA";

      expect(proj.getProjectInfo().name).toBe("ProbeProj");
      expect(proj.getDevice("1.1.11")?.name).toBe("Dev2Readded");
      expect(proj.getDevice("1.1.11")?.comObjectInstanceRefs[0].links).toHaveLength(1);
      expect(proj.getGroupAddress("1/0/2")?.name).toBe("GA2Readded");
    });
  });
});
