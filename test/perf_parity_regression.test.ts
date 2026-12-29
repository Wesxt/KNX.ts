import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Mock serialport before importing TPUARTConnection so Receiver can be exercised black-box
class MockSerialPort extends EventEmitter {
  public static lastInstance: MockSerialPort | null = null;
  public isOpen = false;
  public written: Buffer[] = [];

  constructor(public config: any) {
    super();
    MockSerialPort.lastInstance = this;
  }

  open(cb?: (err?: Error | null) => void) {
    this.isOpen = true;
    cb?.(null);
  }

  write(data: number[] | Buffer, cb?: (err?: Error | null) => void) {
    const buf = Buffer.isBuffer(data) ? Buffer.from(data) : Buffer.from(data);
    this.written.push(buf);
    cb?.(null);
    return true;
  }

  close(cb?: (err?: Error | null) => void) {
    this.isOpen = false;
    cb?.(null);
  }
}

jest.mock("serialport", () => ({
  SerialPort: MockSerialPort,
}));

import {
  APCI,
  APCIEnum,
  APDU,
  AddressType,
  BusmonitorStatusInfo,
  CEMI,
  ControlField,
  DeviceApplicationConfig,
  DynamicEvaluator,
  EMI,
  ExtendedControlField,
  ExtendedRelativeTimestamp,
  KnxApplicationProgram,
  KnxDataDecode,
  KnxDataEncoder,
  KnxDataSecure,
  KnxProject,
  RFMediumInformation,
  SecureWrapper,
  SystemBCompiler,
  TPCI,
  TPCIType,
  TPDU,
  TPUARTConnection,
  TcpFrameReader,
  TimestampRelative,
  ZipReader,
  ZipWriter,
  buildSADataPdu,
  calculateCbcMac,
  ccmComputeAuthMac,
  ccmDecrypt,
  ccmEncrypt,
  ccmVerifyAuthMac,
  computeCrc32,
  decryptSADataPdu,
} from "../src";
import { KNXnetIPHeader } from "../src/core/KNXnetIPHeader";
import { KNXnetIPServiceType } from "../src/core/enum/KNXnetIPEnum";
import { InvalidParametersForDpt } from "../src/errors/DPTNotFound";
import { InvalidKnxAddressException } from "../src/errors/InvalidKnxAddresExeption";
import { KNXHelper } from "../src/utils/KNXHelper";

function makeTp1Frame(payloadWithoutFcs: number[]): Buffer {
  let xor = 0;
  for (const b of payloadWithoutFcs) xor ^= b;
  return Buffer.from([...payloadWithoutFcs, (xor ^ 0xff) & 0xff]);
}

describe("P0/P1 Performance Parity & Regression Suite", () => {
  // ==========================================================================
  // 1. Protocol Frames & Helpers (M1)
  // ==========================================================================
  describe("1. Protocol Frames & Helpers (M1)", () => {
    test("KNXHelper address conversions and validation boundaries", () => {
      // Numeric -> String parity (3-level, 2-level, individual)
      expect(KNXHelper.GetAddress(0x0a03, "/", true)).toBe("1/2/3");
      expect(KNXHelper.GetAddress(0x0a03, "/", false)).toBe("1/515");
      expect(KNXHelper.GetAddress(0x110a, ".")).toBe("1.1.10");
      expect(KNXHelper.GetAddress(0xffff, "/", true)).toBe("31/7/255");
      expect(KNXHelper.GetAddress(0x0000, ".")).toBe("0.0.0");

      // String -> Buffer parity between GetAddress_ and addressToBuffer
      expect(KNXHelper.GetAddress_("1/2/3")).toEqual(Buffer.from([0x0a, 0x03]));
      expect(KNXHelper.addressToBuffer("1/2/3", "/", true, true)).toEqual(Buffer.from([0x0a, 0x03]));
      expect(KNXHelper.GetAddress_("1/515")).toEqual(Buffer.from([0x0a, 0x03]));
      expect(KNXHelper.addressToBuffer("1/515", "/", true, false)).toEqual(Buffer.from([0x0a, 0x03]));
      expect(KNXHelper.GetAddress_("1.1.10")).toEqual(Buffer.from([0x11, 0x0a]));
      expect(KNXHelper.addressToBuffer("1.1.10", ".", false, true)).toEqual(Buffer.from([0x11, 0x0a]));

      // Invalid addresses throw InvalidKnxAddressException
      for (const bad of ["32/0/0", "1/8/0", "1/0/256", "16/2048", "16.0.1", "0.16.1", "1.1.256", "abc"]) {
        expect(() => KNXHelper.GetAddress_(bad)).toThrow(InvalidKnxAddressException);
      }

      // isValidGroupAddress (1/2/3-level + boundaries)
      expect(KNXHelper.isValidGroupAddress("0/0/0")).toBe(true);
      expect(KNXHelper.isValidGroupAddress("31/7/255")).toBe(true);
      expect(KNXHelper.isValidGroupAddress("31/2047")).toBe(true);
      expect(KNXHelper.isValidGroupAddress("0")).toBe(true);
      expect(KNXHelper.isValidGroupAddress("65535")).toBe(true);
      expect(KNXHelper.isValidGroupAddress("32/0/0")).toBe(false);
      expect(KNXHelper.isValidGroupAddress("0/8/0")).toBe(false);
      expect(KNXHelper.isValidGroupAddress("0/0/256")).toBe(false);
      expect(KNXHelper.isValidGroupAddress("32/0")).toBe(false);
      expect(KNXHelper.isValidGroupAddress("0/2048")).toBe(false);
      expect(KNXHelper.isValidGroupAddress("65536")).toBe(false);
      expect(KNXHelper.isValidGroupAddress("1.1.1")).toBe(false);

      // isValidIndividualAddress + individualAddressToString
      expect(KNXHelper.isValidIndividualAddress("0.0.0")).toBe(true);
      expect(KNXHelper.isValidIndividualAddress("15.15.255")).toBe(true);
      expect(KNXHelper.isValidIndividualAddress("16.0.0")).toBe(false);
      expect(KNXHelper.isValidIndividualAddress("0.16.0")).toBe(false);
      expect(KNXHelper.isValidIndividualAddress("0.0.256")).toBe(false);
      expect(KNXHelper.isValidIndividualAddress("1/2/3")).toBe(false);
      expect(KNXHelper.individualAddressToString(0x110a)).toBe("1.1.10");
    });

    test("ControlField & ExtendedControlField buffer aliasing and getter/setter sync", () => {
      const cf = new ControlField(0xbc);
      expect(cf.frameType).toBe(true);
      expect(cf.repeat).toBe(true);
      expect(cf.systemBroadcast).toBe(true);
      expect(cf.priority).toBe(3);
      expect(cf.ackRequest).toBe(false);
      expect(cf.confirm).toBe(false);

      // External mutation of cf.buffer[0] must reflect across all getters and describe()
      cf.buffer[0] = 0x2f; // FT=0, repeat=1, SB=0, prio=3, ack=1, confirm=1
      expect(cf.frameType).toBe(false);
      expect(cf.repeat).toBe(true);
      expect(cf.systemBroadcast).toBe(false);
      expect(cf.priority).toBe(3);
      expect(cf.ackRequest).toBe(true);
      expect(cf.confirm).toBe(true);
      expect(cf.describe().hex).toBe("0x2f");

      // Setter mutation must sync back into cf.buffer[0]
      cf.frameType = true;
      cf.confirm = false;
      expect(cf.buffer[0]).toBe(0xae);

      // ExtendedControlField constructed with external Buffer preserves aliasing
      const extBuf = Buffer.from([0xe0, 0x99]);
      const ecf = new ExtendedControlField(extBuf);
      expect(ecf.addressType).toBe(AddressType.GROUP);
      expect(ecf.hopCount).toBe(6);
      expect(ecf.eff).toBe(0);

      extBuf[0] = 0x53; // INDIVIDUAL, hopCount=5, eff=3
      expect(ecf.addressType).toBe(AddressType.INDIVIDUAL);
      expect(ecf.hopCount).toBe(5);
      expect(ecf.eff).toBe(3);
      expect(ecf.toNumber()).toBe(0x53);
      expect(ecf.toHexString()).toBe("53");
      expect(ecf.describe().hex).toBe("0x53");

      ecf.hopCount = 2;
      ecf.eff = 7;
      expect(extBuf[0]).toBe(0x27);
      expect(ecf.getBuffer()[0]).toBe(0x27);
    });

    test("CEMI wire roundtrip (L_Data.req/con/ind standard, extended, with AddInfo)", () => {
      const shortTpdu = new TPDU(
        new TPCI(TPCIType.T_DATA_GROUP_PDU),
        new APDU(
          new TPCI(TPCIType.T_DATA_GROUP_PDU),
          new APCI(APCIEnum.A_GroupValue_Write_Protocol_Data_Unit),
          Buffer.from([0x01]),
          true,
        ),
        Buffer.from([0x01]),
      );
      const longPayload = Buffer.from("0102030405060708090a0b0c0d0e0f10", "hex");
      const extTpdu = new TPDU(
        new TPCI(TPCIType.T_DATA_GROUP_PDU),
        new APDU(
          new TPCI(TPCIType.T_DATA_GROUP_PDU),
          new APCI(APCIEnum.A_GroupValue_Write_Protocol_Data_Unit),
          longPayload,
          false,
        ),
        longPayload,
      );

      const frames = [
        new CEMI.DataLinkLayerCEMI["L_Data.req"](
          null,
          new ControlField(0xbc),
          new ExtendedControlField(0xe0),
          "1.1.10",
          "1/2/3",
          shortTpdu,
        ),
        new CEMI.DataLinkLayerCEMI["L_Data.con"](
          null,
          new ControlField(0xbc),
          new ExtendedControlField(0xe0),
          "1.1.10",
          "1/2/3",
          shortTpdu,
        ),
        new CEMI.DataLinkLayerCEMI["L_Data.ind"](
          [
            new TimestampRelative(Buffer.from([0x04, 0x02, 0x12, 0x34])),
            new ExtendedRelativeTimestamp(Buffer.from([0x06, 0x04, 0xaa, 0xbb, 0xcc, 0xdd])),
            new BusmonitorStatusInfo(Buffer.from([0x03, 0x01, 0x00])),
            new RFMediumInformation(Buffer.from([0x02, 0x08, 0x02, 1, 2, 3, 4, 5, 6, 0x07])),
          ],
          new ControlField(0x3c), // Extended frame (FT=0)
          new ExtendedControlField(0xe0),
          "1.1.20",
          "2/3/4",
          extTpdu,
        ),
      ];

      for (const frame of frames) {
        const wire = frame.toBuffer();
        const parsed = CEMI.fromBuffer(wire);
        expect(parsed.toBuffer()).toEqual(wire);
      }
    });

    test("EMI/CEMI.fromBuffer message-code precedence and TPDU/APDU short/empty payload parity", () => {
      // EMI.fromBuffer: 0x10 must resolve to L_Plain_Data.req (ahead of L_Raw.req)
      const plainData = new EMI.BusmonitorEMI["L_Plain_Data.req"](0x01020304, Buffer.from([0xaa, 0xbb, 0xcc]));
      const plainWire = plainData.toBuffer();
      expect(plainWire[0]).toBe(0x10);
      const parsedPlain = EMI.fromBuffer(plainWire);
      expect(parsedPlain.constructor.name).toBe("LPlainDataReq");
      expect(parsedPlain.toBuffer()).toEqual(plainWire);

      // EMI.fromBuffer: 0xfa resolves to M_FuncPropCommand.con (ahead of M_FuncPropStateRead.con),
      // while ManagementEMI is not in EMI.fromBuffer's dispatch groups (parity with baseline groups list)
      const emiFuncPropCon = new EMI.ManagementEMI["M_FuncPropCommand.con"](0, 1, 52, 0, Buffer.from([0x12, 0x34]));
      const emiFuncWire = emiFuncPropCon.toBuffer();
      expect(emiFuncWire[0]).toBe(0xfa);
      expect(() => EMI.fromBuffer(emiFuncWire)).toThrow(/M_FuncPropCommand\.con/);

      // CEMI.fromBuffer: 0xfa must resolve to M_FuncPropCommand.con (ahead of M_FuncPropStateRead.req/con)
      const funcPropCon = new CEMI.ManagementCEMI["M_FuncPropCommand.con"](0, 1, 52, 0, Buffer.from([0x12, 0x34]));
      const funcWire = funcPropCon.toBuffer();
      expect(funcWire[0]).toBe(0xfa);
      const parsedFunc = CEMI.fromBuffer(funcWire);
      expect(parsedFunc.constructor.name).toBe("M_FuncPropCommand_con");
      expect(parsedFunc.toBuffer()).toEqual(funcWire);

      // TPDU.length matches TPDU.toBuffer().length for short, multi-byte, and control TPDUs
      const tpduShort = new TPDU(
        new TPCI(TPCIType.T_DATA_GROUP_PDU),
        new APDU(
          new TPCI(TPCIType.T_DATA_GROUP_PDU),
          new APCI(APCIEnum.A_GroupValue_Write_Protocol_Data_Unit),
          Buffer.from([0x1f]),
          true,
        ),
        Buffer.from([0x1f]),
      );
      expect(tpduShort.length).toBe(tpduShort.toBuffer().length);
      expect(tpduShort.length).toBe(2);

      const tpduLong = new TPDU(
        new TPCI(TPCIType.T_DATA_GROUP_PDU),
        new APDU(
          new TPCI(TPCIType.T_DATA_GROUP_PDU),
          new APCI(APCIEnum.A_GroupValue_Write_Protocol_Data_Unit),
          Buffer.from([0x0c, 0x7e]),
          false,
        ),
        Buffer.from([0x0c, 0x7e]),
      );
      expect(tpduLong.length).toBe(tpduLong.toBuffer().length);
      expect(tpduLong.length).toBe(4);

      const tpduCtrl = new TPDU(
        new TPCI(TPCIType.T_CONNECT_PDU),
        new APDU(new TPCI(TPCIType.T_CONNECT_PDU), new APCI(0), Buffer.alloc(0), false),
        Buffer.alloc(0),
      );
      expect(tpduCtrl.length).toBe(tpduCtrl.toBuffer().length);
      expect(tpduCtrl.length).toBe(1);

      // APDU GroupValue_Read empty payload & short data roundtrip
      const readApdu = new APDU(
        new TPCI(TPCIType.T_DATA_GROUP_PDU),
        new APCI(APCIEnum.A_GroupValue_Read_Protocol_Data_Unit),
        Buffer.alloc(0),
        false,
      );
      const readWire = readApdu.toBuffer();
      expect(readWire).toEqual(Buffer.from([0x00]));
      const readDecoded = APDU.fromBuffer(readWire);
      expect(readDecoded.apci.value).toBe(APCIEnum.A_GroupValue_Read_Protocol_Data_Unit);
      expect(readDecoded.data).toEqual(Buffer.alloc(0));
      expect(readDecoded.toBuffer()).toEqual(readWire);

      const shortDecoded = APDU.fromBuffer(tpduShort.toBuffer());
      expect(shortDecoded.isShort).toBe(true);
      expect(shortDecoded.data).toEqual(Buffer.from([0x1f]));
      expect(shortDecoded.toBuffer()).toEqual(tpduShort.toBuffer());
    });
  });

  // ==========================================================================
  // 2. DPT Encode/Decode (M2)
  // ==========================================================================
  describe("2. DPT Encode/Decode (M2)", () => {
    test("decode vs encode DPT resolution asymmetry for 15.000 and 12.002 vs 12.001", () => {
      // 15.000: decoder resolves to 15000 (structured object), encoder resolves to 15 (4-octet BCD+flags input)
      const encoded15 = KnxDataEncoder.encodeThis("15.000", {
        D6: 1,
        D5: 2,
        D4: 3,
        D3: 4,
        D2: 5,
        D1: 6,
        E: 0,
        P: 1,
        D: 0,
        C: 0,
        index: 13,
      });
      expect(encoded15).toEqual(Buffer.from("1234564d", "hex"));
      expect(KnxDataDecode.decodeThis("15.000", encoded15)).toEqual({
        accessCode: "123456",
        error: false,
        permission: true,
        readDirection: false,
        encryption: false,
        index: 13,
      });

      // 12.002 vs 12.001: encoder falls back 12.002 -> 12 (raw uint32), decoder uses 12002 ({ value, unit: "s" })
      const encoded12002 = KnxDataEncoder.encodeThis("12.002", 42);
      expect(encoded12002).toEqual(Buffer.from([0, 0, 0, 42]));
      expect(KnxDataDecode.decodeThis("12.002", encoded12002)).toEqual({ value: 42, unit: "s" });

      const encoded12001 = KnxDataEncoder.encodeThis("12.001", 42);
      expect(encoded12001).toEqual(Buffer.from([0, 0, 0, 42]));
      expect(KnxDataDecode.decodeThis("12.001", encoded12001)).toEqual({ value: 42, unit: "pulses" });
    });

    test("encodeThisOnlyVerify throws InvalidParametersForDpt on invalid table-DPT inputs", () => {
      // DPT_LAYOUTS: 19.001 invalid month (month=0 without dateInvalid=true)
      expect(() =>
        KnxDataEncoder.encodeThisOnlyVerify("19.001", {
          year: 2026,
          month: 0,
          dayOfMonth: 15,
          dayOfWeek: 1,
          hour: 12,
          minutes: 0,
          seconds: 0,
          fault: false,
          workingDay: true,
          workingDayInvalid: false,
          yearInvalid: false,
          dateInvalid: false,
          dayOfWeekInvalid: false,
          timeInvalid: false,
          summerTime: false,
          externalSync: false,
          reliableSource: true,
        }),
      ).toThrow(InvalidParametersForDpt);

      // DPT_LAYOUTS: 255.001 missing latitude
      expect(() => KnxDataEncoder.encodeThisOnlyVerify("255.001", { longitude: 10.5 } as any)).toThrow(
        InvalidParametersForDpt,
      );

      // DPT_ENUMERATIONS: 20.102 reserved code & unknown text
      expect(() => KnxDataEncoder.encodeThisOnlyVerify("20.102", 99 as any)).toThrow(InvalidParametersForDpt);
      expect(() => KnxDataEncoder.encodeThisOnlyVerify("20.102", "NonExistentMode" as any)).toThrow(
        InvalidParametersForDpt,
      );
      expect(KnxDataEncoder.encodeThisOnlyVerify("20.102", "Comfort")).toBe("Comfort");
    });

    test("encode/decode parity across representative DPTs", () => {
      // 1.001
      const b1 = KnxDataEncoder.encodeThis("1.001", true);
      expect(b1).toEqual(Buffer.from([0x01]));
      expect(KnxDataDecode.decodeThis("1.001", b1)).toBe(true);

      // 3.007
      const b3 = KnxDataEncoder.encodeThis("3.007", { control: 1, stepCode: 5 });
      expect(b3).toEqual(Buffer.from([0x0d]));
      expect(KnxDataDecode.decodeThis("3.007", b3)).toMatchObject({ control: 1, stepCode: 5 });

      // 5.001
      const b5 = KnxDataEncoder.encodeThis("5.001", 100);
      expect(b5).toEqual(Buffer.from([0xff]));
      expect(KnxDataDecode.decodeThis("5.001", b5)).toEqual({ value: 100, unit: "%" });

      // 9.001
      const b9 = KnxDataEncoder.encodeThis("9.001", 21.5);
      expect(KnxDataDecode.decodeThis("9.001", b9)).toBeCloseTo(21.5, 2);

      // 13.001
      const b13 = KnxDataEncoder.encodeThis("13.001", -123456);
      expect(KnxDataDecode.decodeThis("13.001", b13)).toEqual({ value: -123456, unit: "pulses" });

      // 14.056
      const b14 = KnxDataEncoder.encodeThis("14.056", 123.5);
      expect(KnxDataDecode.decodeThis("14.056", b14)).toBeCloseTo(123.5, 4);

      // 16.001 (Latin-1 14B)
      const b16 = KnxDataEncoder.encodeThis("16.001", { text: "Café KNX" });
      expect(b16.length).toBe(14);
      expect(KnxDataDecode.decodeThis("16.001", b16)).toBe("Café KNX");

      // 16.002 (Hex 14B)
      const b16h = KnxDataEncoder.encodeThis("16.002", { hex: "4b4e58" });
      expect(b16h.length).toBe(14);
      expect(KnxDataDecode.decodeThis("16.002", b16h)).toEqual({ hex: "4B4E58", decimal: "4935256" });

      // 19.001
      const dtInput = {
        year: 2026,
        month: 12,
        dayOfMonth: 28,
        dayOfWeek: 1,
        hour: 21,
        minutes: 30,
        seconds: 45,
        fault: false,
        workingDay: true,
        workingDayInvalid: false,
        yearInvalid: false,
        dateInvalid: false,
        dayOfWeekInvalid: false,
        timeInvalid: false,
        summerTime: false,
        externalSync: true,
        reliableSource: true,
      };
      const b19 = KnxDataEncoder.encodeThis("19.001", dtInput);
      expect(b19.length).toBe(8);
      expect(KnxDataDecode.decodeThis("19.001", b19)).toMatchObject(dtInput);

      // 20.001
      const b20 = KnxDataEncoder.encodeThis("20.001", 2);
      expect(b20).toEqual(Buffer.from([0x02]));
      expect(KnxDataDecode.decodeThis("20.001", b20)).toBe("master");

      // 232.600
      const b232 = KnxDataEncoder.encodeThis("232.600", { R: 10, G: 200, B: 30 });
      expect(b232).toEqual(Buffer.from([10, 200, 30]));
      expect(KnxDataDecode.decodeThis("232.600", b232)).toMatchObject({ rgb: { R: 10, G: 200, B: 30 } });

      // 251.600
      const b251 = KnxDataEncoder.encodeThis("251.600", { R: 1, G: 2, B: 3, W: 4, mR: 1, mG: 0, mB: 1, mW: 1 });
      expect(b251).toEqual(Buffer.from([1, 2, 3, 4, 0, 0x0b]));
      expect(KnxDataDecode.decodeThis("251.600", b251)).toEqual({
        R: { value: 1, valid: true },
        G: { value: 2, valid: false },
        B: { value: 3, valid: true },
        W: { value: 4, valid: true },
      });

      // 267.001
      const b267 = KnxDataEncoder.encodeThis("267.001", { dateTime: dtInput, text: "OK_UTF8" });
      const dec267 = KnxDataDecode.decodeThis("267.001", b267);
      expect(dec267.dateTime).toMatchObject(dtInput);
      expect(dec267.text).toBe("OK_UTF8");

      // 28.001 (UTF-8)
      const utf8Str = "Café 🚀 KNX";
      const b28 = KnxDataEncoder.encodeThis("28.001", utf8Str);
      expect(b28.toString("utf8")).toBe(`${utf8Str}\0`);
      expect(KnxDataDecode.decodeThis("28.001", b28)).toBe(utf8Str);
    });
  });

  // ==========================================================================
  // 3. Crypto, Data Secure & SecureWrapper (M3)
  // ==========================================================================
  describe("3. Crypto, Data Secure & SecureWrapper (M3)", () => {
    const key = Buffer.from("00112233445566778899aabbccddeeff", "hex");
    const b0 = Buffer.from("00000000000100fa12345678affe0011", "hex");
    const ctr0 = Buffer.from("00000000000100fa12345678affeff00", "hex");

    test.each([0, 17, 64, 512])("KnxCcm encrypt/decrypt/auth parity for %iB payload", (len) => {
      const payload = Buffer.alloc(len);
      for (let i = 0; i < len; i++) payload[i] = (i * 31 + 7) & 0xff;
      const aad = Buffer.from("06100950002e0001aabbccddeeff01", "hex"); // 15 bytes (unaligned)

      const macDirect = calculateCbcMac(key, aad, payload, b0);
      expect(macDirect).toHaveLength(16);

      const { ciphertext, mac } = ccmEncrypt(key, ctr0, b0, aad, payload);
      expect(ciphertext).toHaveLength(len);
      expect(mac).toHaveLength(16);

      const decrypted = ccmDecrypt(key, ctr0, b0, aad, ciphertext, mac);
      expect(decrypted).toEqual(payload);

      // Tampering MAC or AAD rejects decryption
      const badMac = Buffer.from(mac);
      badMac[0] ^= 0x01;
      expect(ccmDecrypt(key, ctr0, b0, aad, ciphertext, badMac)).toBeNull();
      const badAad = Buffer.from(aad);
      badAad[aad.length - 1] ^= 0x01;
      expect(ccmDecrypt(key, ctr0, b0, badAad, ciphertext, mac)).toBeNull();

      if (len === 0) {
        const authMac = ccmComputeAuthMac(key, aad, ctr0, b0);
        expect(authMac).toEqual(mac);
        expect(ccmVerifyAuthMac(key, aad, authMac, ctr0, b0)).toBe(true);
        expect(ccmVerifyAuthMac(key, badAad, authMac, ctr0, b0)).toBe(false);
      }
    });

    test("KnxDataSecureCcm auth-only and auth+conf roundtrip & wire buffer non-mutation", () => {
      const plainApdu = Buffer.from([0x00, 0x80, 0x0c, 0x7e]);
      for (const confidentiality of [true, false]) {
        const built = buildSADataPdu({
          key,
          seqNr: 123456n,
          plainApdu,
          confidentiality,
          toolAccess: false,
          systemBroadcast: false,
          sourceAddress: "1.1.10",
          destinationAddress: "1/2/3",
          addressType: AddressType.GROUP,
          isExtendedFrame: false,
          eff: 0,
          tpciByte: 0x00,
        });

        const dec = decryptSADataPdu({
          key,
          secureAsdu: built.secureAsdu,
          sourceAddress: "1.1.10",
          destinationAddress: "1/2/3",
          addressType: AddressType.GROUP,
          isExtendedFrame: false,
          eff: 0,
          tpciByte: 0x00,
        });
        expect(dec.ok).toBe(true);
        expect(dec.plainApdu).toEqual(plainApdu);
      }

      // Verify CCM_AUTH_ONLY unwrapCemi does NOT mutate caller's incoming wire buffer
      const authOnly = buildSADataPdu({
        key,
        seqNr: 10n,
        plainApdu: Buffer.from([0x00, 0x81]),
        confidentiality: false,
        toolAccess: false,
        systemBroadcast: false,
        sourceAddress: "1.1.10",
        destinationAddress: "1/2/3",
        addressType: AddressType.GROUP,
        isExtendedFrame: false,
        eff: 0,
        tpciByte: 0x00,
      });
      const wireAsduCopy = Buffer.from(authOnly.secureAsdu);
      const secInd = new CEMI.DataLinkLayerCEMI["L_Data.ind"](
        null,
        new ControlField(0xbc),
        new ExtendedControlField(0xe0),
        "1.1.10",
        "1/2/3",
        new TPDU(
          new TPCI(TPCIType.T_DATA_GROUP_PDU),
          new APDU(
            new TPCI(TPCIType.T_DATA_GROUP_PDU),
            new APCI(APCIEnum.A_DataSecure_Protocol_Data_Unit),
            authOnly.secureAsdu,
            false,
          ),
          authOnly.secureAsdu,
        ),
      );
      const receiver = new KnxDataSecure({ groupKeys: { "1/2/3": key } });
      const unwrapped = receiver.unwrapCemi(secInd);
      expect(unwrapped.plainCemi).not.toBeNull();
      expect(authOnly.secureAsdu).toEqual(wireAsduCopy);
    });

    test("KnxDataSecure sequence number sync persistence and same-process reload after wrap/unwrap", () => {
      const tmpFile = path.join(os.tmpdir(), `knx-ts-parity-seq-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
      try {
        // 1. Direct synchronous methods persist immediately
        const s1 = new KnxDataSecure({
          sourceAddress: "1.1.250",
          initialSequenceNumber: 50n,
          sequenceNumberFile: tmpFile,
          groupKeys: { "1/2/3": key },
        });
        expect(s1.consumeSequenceNumberSending()).toBe(50n);
        s1.setLastValidSequenceNumber("1.1.10", 280081012499n);
        expect(fs.existsSync(tmpFile)).toBe(true);

        // 2. wrapCemi + unwrapCemi sequence updates visible to same-process reload
        const plainReq = new CEMI.DataLinkLayerCEMI["L_Data.req"](
          null,
          new ControlField(0xbc),
          new ExtendedControlField(0xe0),
          "1.1.250",
          "1/2/3",
          new TPDU(
            new TPCI(TPCIType.T_DATA_GROUP_PDU),
            new APDU(
              new TPCI(TPCIType.T_DATA_GROUP_PDU),
              new APCI(APCIEnum.A_GroupValue_Write_Protocol_Data_Unit),
              Buffer.from([0x01]),
              true,
            ),
            Buffer.from([0x01]),
          ),
        );
        const wrappedReq = s1.wrapCemi(plainReq);
        expect(s1.sequenceNumberSending).toBe(52n);

        const peerSender = new KnxDataSecure({
          sourceAddress: "1.1.10",
          initialSequenceNumber: 280081012500n,
          groupKeys: { "1/2/3": key },
        });
        const peerReq = peerSender.wrapCemi(
          new CEMI.DataLinkLayerCEMI["L_Data.req"](
            null,
            new ControlField(0xbc),
            new ExtendedControlField(0xe0),
            "1.1.10",
            "1/2/3",
            plainReq.TPDU,
          ),
        );
        const peerInd = new CEMI.DataLinkLayerCEMI["L_Data.ind"](
          null,
          peerReq.controlField1,
          peerReq.controlField2,
          "1.1.10",
          "1/2/3",
          peerReq.TPDU,
        );
        const dec = s1.unwrapCemi(peerInd);
        expect(dec.plainCemi).not.toBeNull();
        expect(wrappedReq).toBeDefined();

        // Same-process reload must observe latest sequenceNumberSending (52n) and lastValidSeq (280081012500n)
        const s2 = new KnxDataSecure({
          sourceAddress: "1.1.250",
          initialSequenceNumber: 1n,
          sequenceNumberFile: tmpFile,
        });
        expect(s2.sequenceNumberSending).toBe(52n);
        expect(s2.getLastValidSequenceNumber("1.1.10")).toBe(280081012500n);
      } finally {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      }
    });

    test("SecureWrapper wrap/parseHeader/unwrap roundtrip and MAC failure rejection", () => {
      const innerFrame = Buffer.from("061004200015040100002900bce0110a0a03010081", "hex");
      const serial = Buffer.from("00fa12345678", "hex");
      const tag = Buffer.from("1234", "hex");
      const wrapped = SecureWrapper.wrap({
        sessionId: 0x0042,
        sequenceNumber: 0x010203040506n,
        serialNumber: serial,
        messageTag: tag,
        innerFrame,
        key,
      });

      const parsed = SecureWrapper.parseHeader(wrapped);
      expect(parsed.totalLength).toBe(wrapped.length);
      expect(parsed.sessionId).toBe(0x0042);
      expect(parsed.sequenceNumber).toBe(0x010203040506n);
      expect(parsed.serialNumber).toEqual(serial);
      expect(parsed.messageTag).toEqual(tag);

      const unwrapped = SecureWrapper.unwrap(wrapped, key);
      expect(unwrapped.sessionId).toBe(0x0042);
      expect(unwrapped.sequenceNumber).toBe(0x010203040506n);
      expect(unwrapped.serialNumber).toEqual(serial);
      expect(unwrapped.messageTag).toEqual(tag);
      expect(unwrapped.innerFrame).toEqual(innerFrame);

      // Tampered ciphertext, MAC, and wrong key must reject
      const badCipher = Buffer.from(wrapped);
      badCipher[24] ^= 0xff;
      expect(() => SecureWrapper.unwrap(badCipher, key)).toThrow(/MAC verification failed/);

      const badMac = Buffer.from(wrapped);
      badMac[badMac.length - 1] ^= 0x01;
      expect(() => SecureWrapper.unwrap(badMac, key)).toThrow(/MAC verification failed/);

      const wrongKey = Buffer.alloc(16, 0xaa);
      expect(() => SecureWrapper.unwrap(wrapped, wrongKey)).toThrow(/MAC verification failed/);

      // Nested SECURE_WRAPPER must be rejected
      expect(() =>
        SecureWrapper.wrap({
          sessionId: 1,
          sequenceNumber: 1n,
          serialNumber: serial,
          innerFrame: wrapped,
          key,
        }),
      ).toThrow(/nest/i);
    });
  });

  // ==========================================================================
  // 4. Transport (M4)
  // ==========================================================================
  describe("4. Transport (M4)", () => {
    test("TcpFrameReader handles single, coalesced, 1-byte, oversized chunk while partial buffered, and oversized frame skip", () => {
      const f1 = Buffer.from("061004200015040100002900bce0110a0a03010081", "hex"); // 21B
      const f2 = Buffer.from("0610020800080100", "hex"); // 8B
      const f3 = Buffer.from("06100207001001000802000000000000", "hex"); // 16B

      const reader = new TcpFrameReader({ maxFrameLength: 32 });

      // Single frame
      expect(reader.push(f1)).toEqual([f1]);
      expect(reader.hasPendingBytes).toBe(false);

      // Coalesced multi-frame
      expect(reader.push(Buffer.concat([f1, f2, f3]))).toEqual([f1, f2, f3]);
      expect(reader.hasPendingBytes).toBe(false);

      // 1-byte fragmentation
      const byteCollected: Buffer[] = [];
      for (const b of Buffer.concat([f2, f1])) {
        byteCollected.push(...reader.push(Buffer.from([b])));
      }
      expect(byteCollected).toEqual([f2, f1]);
      expect(reader.hasPendingBytes).toBe(false);

      // Oversized chunk (> maxFrameLength=32) arriving while a partial frame is already buffered
      expect(reader.push(f1.subarray(0, 5))).toEqual([]);
      expect(reader.hasPendingBytes).toBe(true);
      const largeTail = Buffer.concat([f1.subarray(5), f2, f3, f2, f3, f1.subarray(0, 4)]); // > 32B
      expect(largeTail.length).toBeGreaterThan(32);
      expect(reader.push(largeTail)).toEqual([f1, f2, f3, f2, f3]);
      expect(reader.hasPendingBytes).toBe(true);
      expect(reader.push(f1.subarray(4))).toEqual([f1]);
      expect(reader.hasPendingBytes).toBe(false);

      // Oversized frame skip
      const oversizedHeader = Buffer.from([0x06, 0x10, 0x04, 0x20, 0x00, 80]);
      const oversizedBody = Buffer.alloc(74, 0x55);
      expect(reader.push(Buffer.concat([oversizedHeader, oversizedBody, f2]))).toEqual([f2]);
      expect(reader.hasPendingBytes).toBe(false);

      // Invalid header throws
      expect(() => reader.push(Buffer.from("0510020800080100", "hex"))).toThrow(/invalid header length/);
      expect(() => reader.push(Buffer.from(new KNXnetIPHeader(KNXnetIPServiceType.CONNECT_REQUEST, 5).toBuffer()))).toThrow(
        /invalid total length/,
      );
    });

    test("TPUART Receiver handles fragmented frames, checksum validation, and raw_frame buffer immutability", () => {
      jest.useFakeTimers();
      try {
        const conn = new TPUARTConnection({ path: "/dev/mock-tpuart" });
        const port = MockSerialPort.lastInstance!;
        expect(port).not.toBeNull();

        const rawFrames: Buffer[] = [];
        conn.on("raw_frame", (frame: Buffer) => {
          rawFrames.push(frame);
        });

        // Standard frame: 1.1.10 -> 1/2/3, 1B payload (8 bytes total with FCS)
        const tp1A = makeTp1Frame([0xbc, 0x11, 0x0a, 0x0a, 0x03, 0xe1, 0x00, 0x81]);
        // Extended frame: 1.1.20 -> 2/3/4, 3B payload (12 bytes total with FCS)
        const tp1B = makeTp1Frame([0x3c, 0xe0, 0x11, 0x14, 0x13, 0x04, 0x03, 0x00, 0x80, 0x0c, 0x7e]);
        // Corrupted FCS frame (must be dropped)
        const badTp1 = Buffer.from(tp1A);
        badTp1[badTp1.length - 1] ^= 0xff;

        // Feed tp1A 1 byte at a time
        for (let i = 0; i < tp1A.length; i++) {
          port.emit("data", tp1A.subarray(i, i + 1));
        }
        expect(rawFrames).toHaveLength(1);
        const savedFrame0Snapshot = Buffer.from(rawFrames[0]);
        expect(savedFrame0Snapshot).toEqual(tp1A);

        // Feed corrupted frame then tp1B coalesced
        port.emit("data", Buffer.concat([badTp1, tp1B]));
        expect(rawFrames).toHaveLength(2);
        expect(rawFrames[1]).toEqual(tp1B);

        // Crucial regression check: rawFrames[0] must NOT be overwritten by consecutive frames
        expect(rawFrames[0]).toEqual(savedFrame0Snapshot);
      } finally {
        jest.clearAllTimers();
        jest.useRealTimers();
      }
    });
  });

  // ==========================================================================
  // 5. Zip/CRC, Compiler, Evaluator & Project (M5, M6)
  // ==========================================================================
  describe("5. Zip/CRC, Compiler, Evaluator & Project (M5, M6)", () => {
    test("computeCrc32 matches IEEE 802.3 test vectors and incremental chaining", () => {
      expect(computeCrc32(Buffer.alloc(0))).toBe(0x00000000);
      expect(computeCrc32(Buffer.from("123456789", "ascii"))).toBe(0xcbf43926);

      const full = Buffer.alloc(4096 + 13);
      for (let i = 0; i < full.length; i++) full[i] = (i * 17 + 3) & 0xff;
      const splitPoint = 137;
      const chained = computeCrc32(full.subarray(splitPoint), computeCrc32(full.subarray(0, splitPoint)));
      expect(chained).toBe(computeCrc32(full));
    });

    test.each([1, 15, 16, 17, 100, 4096 + 13])(
      "ZipWriter + ZipReader roundtrip for Stored, Deflate, ZipCrypto, and WinZip AES-256 (size=%i)",
      (size) => {
        const data = Buffer.alloc(size);
        for (let i = 0; i < size; i++) data[i] = (i * 29 + 11) & 0xff;

        const writer = new ZipWriter();
        writer.addBuffer("stored.bin", data, { compress: false });
        writer.addBuffer("deflate.bin", data, { compress: true });
        writer.addBuffer("zipcrypto_stored.bin", data, {
          compress: false,
          encryption: { method: "zipcrypto", password: "secret-zip-password" },
        });
        writer.addBuffer("aes256_stored.bin", data, {
          compress: false,
          encryption: { method: "aes-256", password: "secret-aes-password" },
        });
        writer.addBuffer("aes256_deflate.bin", data, {
          compress: true,
          encryption: { method: "aes-256", password: "secret-aes-password" },
        });

        const zipBuf = writer.toBuffer();
        const reader = ZipReader.fromBuffer(zipBuf);

        expect(reader.readEntryBuffer("stored.bin")).toEqual(data);
        expect(reader.readEntryBuffer("deflate.bin")).toEqual(data);
        expect(reader.readEntryBuffer("zipcrypto_stored.bin", "secret-zip-password")).toEqual(data);
        expect(reader.readEntryBuffer("aes256_stored.bin", "secret-aes-password")).toEqual(data);
        expect(reader.readEntryBuffer("aes256_deflate.bin", "secret-aes-password")).toEqual(data);
        expect(() => reader.readEntryBuffer("aes256_stored.bin", "wrong")).toThrow();
      },
    );

    test("DynamicEvaluator isolates ParameterCalculation variables/helpers across calculations", () => {
      const app: KnxApplicationProgram = {
        id: "M-0001_A-0001-01-0000",
        manufacturerRefId: "M-0001",
        manufacturerId: 1,
        applicationNumber: 1,
        applicationVersion: 1,
        programType: "ApplicationProgram",
        maskVersionId: "MV-07B0",
        maskVersion: 0x07b0,
        name: "IsolationTest",
        loadProcedureStyle: "MergedProcedure",
        peiType: 0,
        defaultLanguage: "en-US",
        dynamicTableManagement: false,
        linkable: false,
        isSecureEnabled: false,
        addressTableMaxEntries: 64,
        associationTableMaxEntries: 64,
        options: {
          parameterByteOrder: "BigEndian",
          textParameterEncoding: "utf-8",
          textParameterZeroTerminate: true,
        },
        codeSegments: new Map(),
        parameterTypes: new Map([
          ["PT-INT", { id: "PT-INT", name: "Int", detail: { kind: "Number", sizeInBit: 16, numberType: "signedInt" } }],
        ]),
        parameters: new Map([
          ["P-IN", { id: "P-IN", name: "In", text: "In", parameterTypeId: "PT-INT", defaultValue: "7" }],
          ["P-OUT1", { id: "P-OUT1", name: "Out1", text: "Out1", parameterTypeId: "PT-INT", defaultValue: "0" }],
          ["P-OUT2", { id: "P-OUT2", name: "Out2", text: "Out2", parameterTypeId: "PT-INT", defaultValue: "99" }],
        ]),
        parameterRefs: new Map([
          ["PR-IN", { id: "PR-IN", refId: "P-IN" }],
          ["PR-OUT1", { id: "PR-OUT1", refId: "P-OUT1" }],
          ["PR-OUT2", { id: "PR-OUT2", refId: "P-OUT2" }],
        ]),
        parameterCalculations: [
          {
            id: "PC-1",
            name: "Calc1",
            language: "JavaScript",
            lrTransformation: "var leakedVar = 123; function helperFn() { return 5; } out1 = inp + helperFn();",
            lParameters: [{ aliasName: "inp", refId: "PR-IN" }],
            rParameters: [{ aliasName: "out1", refId: "PR-OUT1" }],
          },
          {
            id: "PC-2",
            name: "Calc2",
            language: "JavaScript",
            // Must NOT see leakedVar or helperFn from PC-1
            lrTransformation: "out2 = (typeof leakedVar === 'undefined' && typeof helperFn === 'undefined') ? 1 : 0;",
            lParameters: [{ aliasName: "inp", refId: "PR-IN" }],
            rParameters: [{ aliasName: "out2", refId: "PR-OUT2" }],
          },
        ],
        comObjects: new Map(),
        comObjectRefs: new Map(),
        allocators: new Map(),
        moduleDefs: new Map(),
        dynamic: [
          { type: "ParameterRefRef", refId: "PR-IN" },
          { type: "ParameterRefRef", refId: "PR-OUT1" },
          { type: "ParameterRefRef", refId: "PR-OUT2" },
        ],
        loadProcedures: [],
        baggages: [],
        availableLanguages: ["en-US"],
      };

      const evaluated = DynamicEvaluator.evaluate(app);
      expect(evaluated.parameterValues.get("P-OUT1")).toBe("12");
      expect(evaluated.parameterValues.get("P-OUT2")).toBe("1");
    });

    test("DynamicEvaluator converges reverse-order ParameterCalculation chains and late-modified/activated LParameters", () => {
      const app: KnxApplicationProgram = {
        id: "M-0001_A-0001-02-0000",
        manufacturerRefId: "M-0001",
        manufacturerId: 1,
        applicationNumber: 1,
        applicationVersion: 2,
        programType: "ApplicationProgram",
        maskVersionId: "MV-07B0",
        maskVersion: 0x07b0,
        name: "ReverseCalcConvergenceTest",
        loadProcedureStyle: "MergedProcedure",
        peiType: 0,
        defaultLanguage: "en-US",
        dynamicTableManagement: false,
        linkable: false,
        isSecureEnabled: false,
        addressTableMaxEntries: 64,
        associationTableMaxEntries: 64,
        options: {
          parameterByteOrder: "BigEndian",
          textParameterEncoding: "utf-8",
          textParameterZeroTerminate: true,
        },
        codeSegments: new Map(),
        parameterTypes: new Map([
          ["PT-INT", { id: "PT-INT", name: "Int", detail: { kind: "Number", sizeInBit: 16, numberType: "signedInt" } }],
        ]),
        parameters: new Map([
          ["P-IN", { id: "P-IN", name: "In", text: "In", parameterTypeId: "PT-INT", defaultValue: "5" }],
          ["P-MID", { id: "P-MID", name: "Mid", text: "Mid", parameterTypeId: "PT-INT", defaultValue: "1" }],
          ["P-OUT", { id: "P-OUT", name: "Out", text: "Out", parameterTypeId: "PT-INT", defaultValue: "0" }],
          ["P-HIDDEN", { id: "P-HIDDEN", name: "Hidden", text: "Hidden", parameterTypeId: "PT-INT", defaultValue: "2" }],
          ["P-OUT2", { id: "P-OUT2", name: "Out2", text: "Out2", parameterTypeId: "PT-INT", defaultValue: "0" }],
          ["P-GATE", { id: "P-GATE", name: "Gate", text: "Gate", parameterTypeId: "PT-INT", defaultValue: "0" }],
          ["P-GATED", { id: "P-GATED", name: "Gated", text: "Gated", parameterTypeId: "PT-INT", defaultValue: "3" }],
          ["P-OUT3", { id: "P-OUT3", name: "Out3", text: "Out3", parameterTypeId: "PT-INT", defaultValue: "0" }],
        ]),
        parameterRefs: new Map([
          ["PR-IN", { id: "PR-IN", refId: "P-IN" }],
          ["PR-MID", { id: "PR-MID", refId: "P-MID" }],
          ["PR-OUT", { id: "PR-OUT", refId: "P-OUT" }],
          ["PR-HIDDEN", { id: "PR-HIDDEN", refId: "P-HIDDEN" }],
          ["PR-OUT2", { id: "PR-OUT2", refId: "P-OUT2" }],
          ["PR-GATE", { id: "PR-GATE", refId: "P-GATE" }],
          ["PR-GATED", { id: "PR-GATED", refId: "P-GATED" }],
          ["PR-OUT3", { id: "PR-OUT3", refId: "P-OUT3" }],
        ]),
        parameterCalculations: [
          // Declared BEFORE calcB, reads active PR-MID modified by calcB
          {
            id: "PC-A-ACTIVE",
            name: "CalcA_Active",
            language: "JavaScript",
            lrTransformation: "out = mid * 10;",
            lParameters: [{ aliasName: "mid", refId: "PR-MID" }],
            rParameters: [{ aliasName: "out", refId: "PR-OUT" }],
          },
          // Declared BEFORE calcB, reads inactive PR-HIDDEN modified by calcB
          {
            id: "PC-A-INACTIVE",
            name: "CalcA_Inactive",
            language: "JavaScript",
            lrTransformation: "out2 = hidden + 100;",
            lParameters: [{ aliasName: "hidden", refId: "PR-HIDDEN" }],
            rParameters: [{ aliasName: "out2", refId: "PR-OUT2" }],
          },
          // Declared BEFORE calcB, reads PR-GATED which is inactive on pass 0 and activated on pass 1
          {
            id: "PC-A-GATED",
            name: "CalcA_Gated",
            language: "JavaScript",
            lrTransformation: "out3 = gated * 4;",
            lParameters: [{ aliasName: "gated", refId: "PR-GATED" }],
            rParameters: [{ aliasName: "out3", refId: "PR-OUT3" }],
          },
          // Mutates active PR-MID, inactive PR-HIDDEN, and gate PR-GATE -> activates PR-GATED
          {
            id: "PC-B",
            name: "CalcB",
            language: "JavaScript",
            lrTransformation: "mid = inp * 2; hidden = inp + 5; gate = 1;",
            lParameters: [{ aliasName: "inp", refId: "PR-IN" }],
            rParameters: [
              { aliasName: "mid", refId: "PR-MID" },
              { aliasName: "hidden", refId: "PR-HIDDEN" },
              { aliasName: "gate", refId: "PR-GATE" },
            ],
          },
        ],
        comObjects: new Map(),
        comObjectRefs: new Map(),
        allocators: new Map(),
        moduleDefs: new Map(),
        dynamic: [
          { type: "ParameterRefRef", refId: "PR-IN" },
          { type: "ParameterRefRef", refId: "PR-MID" },
          { type: "ParameterRefRef", refId: "PR-OUT" },
          { type: "ParameterRefRef", refId: "PR-OUT2" },
          { type: "ParameterRefRef", refId: "PR-GATE" },
          { type: "ParameterRefRef", refId: "PR-OUT3" },
          {
            type: "Choose",
            paramRefId: "PR-GATE",
            whens: [
              {
                test: "1",
                isDefault: false,
                children: [{ type: "ParameterRefRef", refId: "PR-GATED" }],
              },
            ],
          },
        ],
        loadProcedures: [],
        baggages: [],
        availableLanguages: ["en-US"],
      };

      const evaluated = DynamicEvaluator.evaluate(app);
      // Reverse-order active chain: calcB sets mid=10 -> calcA must re-run on pass 1 and produce out=100
      expect(evaluated.parameterValues.get("P-MID")).toBe("10");
      expect(evaluated.parameterValues.get("P-OUT")).toBe("100");
      // Inactive LParameter modified by calcB: calcA must run on pass 1 and produce out2=110
      expect(evaluated.parameterValues.get("P-HIDDEN")).toBe("10");
      expect(evaluated.parameterValues.get("P-OUT2")).toBe("110");
      // Newly activated LParameter via Choose on pass 1: calcA_Gated must run and produce out3=12
      expect(evaluated.parameterValues.get("P-OUT3")).toBe("12");
    });

    test("SystemBCompiler encodes 32-bit integers, non-byte-aligned bit lengths, and Pass 1/2a/2b precedence", () => {
      const app: KnxApplicationProgram = {
        id: "M-0001_A-0002-01-0000",
        manufacturerRefId: "M-0001",
        manufacturerId: 1,
        applicationNumber: 2,
        applicationVersion: 1,
        programType: "ApplicationProgram",
        maskVersionId: "MV-07B0",
        maskVersion: 0x07b0,
        name: "CompilerParityTest",
        loadProcedureStyle: "MergedProcedure",
        peiType: 0,
        defaultLanguage: "en-US",
        dynamicTableManagement: false,
        linkable: false,
        isSecureEnabled: false,
        addressTableMaxEntries: 64,
        associationTableMaxEntries: 64,
        options: {
          parameterByteOrder: "BigEndian",
          textParameterEncoding: "utf-8",
          textParameterZeroTerminate: true,
        },
        codeSegments: new Map([
          [
            "RS-0",
            {
              id: "RS-0",
              kind: "RelativeSegment",
              size: 16,
              data: Buffer.alloc(16, 0x00),
              loadStateMachine: 4,
            },
          ],
        ]),
        parameterTypes: new Map([
          ["PT-U32", { id: "PT-U32", name: "U32", detail: { kind: "Number", sizeInBit: 32, numberType: "unsignedInt" } }],
          ["PT-S32", { id: "PT-S32", name: "S32", detail: { kind: "Number", sizeInBit: 32, numberType: "signedInt" } }],
          ["PT-U5", { id: "PT-U5", name: "U5", detail: { kind: "Number", sizeInBit: 5, numberType: "unsignedInt" } }],
          ["PT-U12", { id: "PT-U12", name: "U12", detail: { kind: "Number", sizeInBit: 12, numberType: "unsignedInt" } }],
          ["PT-U8", { id: "PT-U8", name: "U8", detail: { kind: "Number", sizeInBit: 8, numberType: "unsignedInt" } }],
        ]),
        parameters: new Map([
          // Byte 0..3: U32 0xffffffff
          ["P-U32", { id: "P-U32", name: "U32", text: "U32", parameterTypeId: "PT-U32", defaultValue: String(0xffffffff), memory: { codeSegment: "RS-0", offset: 0, bitOffset: 0 } }],
          // Byte 4..7: S32 -1
          ["P-S32-NEG1", { id: "P-S32-NEG1", name: "S32Neg1", text: "S32Neg1", parameterTypeId: "PT-S32", defaultValue: "-1", memory: { codeSegment: "RS-0", offset: 4, bitOffset: 0 } }],
          // Byte 8..11: S32 -2147483648 (0x80000000)
          ["P-S32-MIN", { id: "P-S32-MIN", name: "S32Min", text: "S32Min", parameterTypeId: "PT-S32", defaultValue: "-2147483648", memory: { codeSegment: "RS-0", offset: 8, bitOffset: 0 } }],
          // Byte 12 bitOffset 1 len 5 (0x15 = 10101b -> bits 6..2 = 0x54)
          ["P-U5", { id: "P-U5", name: "U5", text: "U5", parameterTypeId: "PT-U5", defaultValue: "21", memory: { codeSegment: "RS-0", offset: 12, bitOffset: 1 } }],
          // Byte 13 bitOffset 0 len 12 (0xabc -> byte 13 = 0xab, byte 14 high nibble = 0xc0)
          ["P-U12", { id: "P-U12", name: "U12", text: "U12", parameterTypeId: "PT-U12", defaultValue: String(0xabc), memory: { codeSegment: "RS-0", offset: 13, bitOffset: 0 } }],
          // Byte 15: Pass 1 (inactive=0x11) vs Pass 2a (modified non-active=0x22) vs Pass 2b (active=0x33)
          ["P-PASS-INACTIVE", { id: "P-PASS-INACTIVE", name: "PassInactive", text: "PassInactive", parameterTypeId: "PT-U8", defaultValue: "17", memory: { codeSegment: "RS-0", offset: 15, bitOffset: 0 } }],
          ["P-PASS-MOD", { id: "P-PASS-MOD", name: "PassMod", text: "PassMod", parameterTypeId: "PT-U8", defaultValue: "34", memory: { codeSegment: "RS-0", offset: 15, bitOffset: 0 } }],
          ["P-PASS-ACT", { id: "P-PASS-ACT", name: "PassAct", text: "PassAct", parameterTypeId: "PT-U8", defaultValue: "51", memory: { codeSegment: "RS-0", offset: 15, bitOffset: 0 } }],
        ]),
        parameterRefs: new Map([
          ["PR-U32", { id: "PR-U32", refId: "P-U32" }],
          ["PR-S32-NEG1", { id: "PR-S32-NEG1", refId: "P-S32-NEG1" }],
          ["PR-S32-MIN", { id: "PR-S32-MIN", refId: "P-S32-MIN" }],
          ["PR-U5", { id: "PR-U5", refId: "P-U5" }],
          ["PR-U12", { id: "PR-U12", refId: "P-U12" }],
          ["PR-PASS-MOD", { id: "PR-PASS-MOD", refId: "P-PASS-MOD" }],
          ["PR-PASS-ACT", { id: "PR-PASS-ACT", refId: "P-PASS-ACT" }],
        ]),
        parameterCalculations: [],
        comObjects: new Map(),
        comObjectRefs: new Map(),
        allocators: new Map(),
        moduleDefs: new Map(),
        dynamic: [
          { type: "ParameterRefRef", refId: "PR-U32" },
          { type: "ParameterRefRef", refId: "PR-S32-NEG1" },
          { type: "ParameterRefRef", refId: "PR-S32-MIN" },
          { type: "ParameterRefRef", refId: "PR-U5" },
          { type: "ParameterRefRef", refId: "PR-U12" },
          { type: "Assign", targetParamRefRef: "PR-PASS-MOD", value: "34" },
          { type: "ParameterRefRef", refId: "PR-PASS-ACT" },
        ],
        loadProcedures: [],
        baggages: [],
        availableLanguages: ["en-US"],
      };

      const config: DeviceApplicationConfig = { individualAddress: "1.1.1" };
      const compiled = SystemBCompiler.compile(app, config);
      const seg = compiled.segmentsById.get("RS-0")!;
      expect(seg.image.readUInt32BE(0)).toBe(0xffffffff);
      expect(seg.image.readInt32BE(4)).toBe(-1);
      expect(seg.image.readInt32BE(8)).toBe(-2147483648);
      expect(seg.image[12]).toBe(0x54);
      expect(seg.image[13]).toBe(0xab);
      expect(seg.image[14]).toBe(0xc0);
      // Pass 2b (active=0x33) must win over Pass 2a (0x22) and Pass 1 (0x11)
      expect(seg.image[15]).toBe(0x33);
    });

    test("KnxProject getSnapshot strips blobs without mutating project and CRUD/matrix stay consistent", () => {
      const project = KnxProject.create({ name: "SnapshotParity" });
      const ga1 = project.addGroupAddress({ address: "1/0/1", name: "Switch 1", datapointType: "1.001" });
      const ga2 = project.addGroupAddress({ address: "1/0/2", name: "Temp 1", datapointType: "9.001" });

      const dev1 = project.addDevice({ area: 1, line: 1 }, { address: 1, name: "Actuator 1" });
      const dev2 = project.addDevice({ area: 1, line: 1 }, { address: 2, name: "Sensor 1" });

      project.setDeviceComObject(dev1.id, "O-1_R-1", { links: [ga1.addressFormatted] });
      project.setDeviceComObject(dev2.id, "O-2_R-2", { links: [ga1.addressFormatted, ga2.addressFormatted] });

      // Inject loadedImage, checkSums, rawExtraChildren on internal model via JSON roundtrip
      const rawJson = project.getSnapshot({ includeBinaryBlobs: true, includeRawXml: true });
      const inst = rawJson.installations[0];
      const line = inst.topology.areas.find((a) => a.address === 1)!.lines.find((l) => l.address === 1)!;
      line.devices[0].loadedImage = "AQIDBA==";
      line.devices[0].checkSums = "AABBCCDD";
      line.devices[0].rawExtraChildren = ["<Extra/>"];

      const reloaded = KnxProject.fromJSON(rawJson);

      // Default getSnapshot omits loadedImage, checkSums, rawExtraChildren
      const stripped = reloaded.getSnapshot();
      const strippedDev = stripped.installations[0].topology.areas
        .find((a) => a.address === 1)!
        .lines.find((l) => l.address === 1)!.devices[0];
      expect(strippedDev.loadedImage).toBeUndefined();
      expect(strippedDev.checkSums).toBeUndefined();
      expect(strippedDev.rawExtraChildren).toBeUndefined();
      expect(strippedDev.binaryData).toEqual([]);

      // Original project state MUST still preserve them
      const fullAfter = reloaded.getSnapshot({ includeBinaryBlobs: true, includeRawXml: true });
      const fullDev = fullAfter.installations[0].topology.areas
        .find((a) => a.address === 1)!
        .lines.find((l) => l.address === 1)!.devices[0];
      expect(fullDev.loadedImage).toBe("AQIDBA==");
      expect(fullDev.checkSums).toBe("AABBCCDD");
      expect(fullDev.rawExtraChildren).toEqual(["<Extra/>"]);

      // Communication matrix reflects links consistently
      const matrix = reloaded.getCommunicationMatrix({ linkedOnly: true });
      expect(matrix).toHaveLength(2);
      const ga1Entry = matrix.find((m) => m.groupAddress.addressFormatted === "1/0/1")!;
      expect(ga1Entry.links).toHaveLength(2);
      expect(ga1Entry.links.map((l) => l.individualAddress).sort()).toEqual(["1.1.1", "1.1.2"]);

      // Unlinking updates matrix and stats consistently
      expect(reloaded.unlinkComObjectFromGroupAddress("1.1.2", "O-2_R-2", "1/0/2")).toBe(true);
      const matrixAfterUnlink = reloaded.getCommunicationMatrix({ linkedOnly: true });
      expect(matrixAfterUnlink).toHaveLength(1);
      expect(reloaded.getStats().linkedGroupAddresses).toBe(1);
    });
  });
});
