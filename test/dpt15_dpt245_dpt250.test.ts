import { KnxDataDecode } from "../src/core/data/KNXDataDecode";
import { KnxDataEncoder } from "../src/core/data/KNXDataEncode";

// Los bytes esperados salen de las tablas de "KNX Standard - Datapoint Types" v02.02.01, no de la librería:
// así un reparto de bits equivocado no puede pasar por ser el mismo al codificar y al decodificar.

const hex = (buffer: Buffer) => buffer.toString("hex");

describe("DPT 15.000 DPT_Access_Data", () => {
  const access = (code: string, status: { E?: 0 | 1; P?: 0 | 1; D?: 0 | 1; C?: 0 | 1; index?: number } = {}) => {
    const [D6, D5, D4, D3, D2, D1] = code.split("").map(Number);
    return { D6, D5, D4, D3, D2, D1, E: 0 as const, P: 0 as const, D: 0 as const, C: 0 as const, index: 0, ...status };
  };

  test("example 6 of the standard: 123456, accepted, index 13", () => {
    expect(hex(KnxDataEncoder.encodeThis(15, access("123456", { P: 1, index: 13 })))).toBe("1234564d");
    expect(KnxDataDecode.decodeThis(15000, Buffer.from("1234564d", "hex"))).toEqual({
      accessCode: "123456",
      error: false,
      permission: true,
      readDirection: false,
      encryption: false,
      index: 13,
    });
  });

  test("example 7 of the standard: 6789, not accepted, index 14", () => {
    expect(hex(KnxDataEncoder.encodeThis(15, access("006789", { index: 14 })))).toBe("0067890e");
    expect(KnxDataDecode.decodeThis(15000, Buffer.from("0067890e", "hex"))).toEqual({
      accessCode: "006789",
      error: false,
      permission: false,
      readDirection: false,
      encryption: false,
      index: 14,
    });
  });

  test.each(["812345", "912345", "999999"])("encodes %s, whose first digit sets the sign bit", (code) => {
    const buffer = KnxDataEncoder.encodeThis(15, access(code));
    expect(hex(buffer)).toBe(`${code}00`);
    expect(KnxDataDecode.asDpt15000(buffer).accessCode).toBe(code);
  });

  test.each([
    ["E", "error", 0x80],
    ["P", "permission", 0x40],
    ["D", "readDirection", 0x20],
    ["C", "encryption", 0x10],
  ] as const)("flag %s only affects %s", (field, property, bit) => {
    const buffer = KnxDataEncoder.encodeThis(15, access("123456", { [field]: 1 }));
    expect(buffer[3]).toBe(bit);
    expect(KnxDataDecode.asDpt15000(buffer)).toEqual({
      accessCode: "123456",
      error: false,
      permission: false,
      readDirection: false,
      encryption: false,
      index: 0,
      [property]: true,
    });
  });

  test("decodes with every identifier that the encoder accepts", () => {
    const buffer = Buffer.from("1234564d", "hex");
    const expected = KnxDataDecode.asDpt15000(buffer);
    expect(KnxDataDecode.decodeThis(15, buffer)).toEqual(expected);
    expect(KnxDataDecode.decodeThis("15", buffer)).toEqual(expected);
    expect(KnxDataDecode.decodeThis("15.000", buffer)).toEqual(expected);
  });
});

describe("DPT 245.600 DPT_Converter_Test_Result", () => {
  test.each([
    // LTRF LTRD | LTRP 0000 | SF SD SP 00 | LDTR (2 octetos) | LPDTR
    ["12306c01fefe", { LTRF: 1, LTRD: 2, LTRP: 3, SF: 1, SD: 2, SP: 3, LDTR: 510, LPDTR: 254 }],
    ["5040800078ff", { LTRF: 5, LTRD: 0, LTRP: 4, SF: 2, SD: 0, SP: 0, LDTR: 120, LPDTR: 255 }],
    ["000000000000", { LTRF: 0, LTRD: 0, LTRP: 0, SF: 0, SD: 0, SP: 0, LDTR: 0, LPDTR: 0 }],
  ])("%s", (bytes, value) => {
    expect(hex(KnxDataEncoder.encodeThis(245600, value))).toBe(bytes);
    expect(KnxDataDecode.decodeThis(245600, Buffer.from(bytes, "hex"))).toEqual(value);
  });
});

describe("DPT 250.600 DPT_Brightness_Colour_Temperature_Control", () => {
  test.each([
    // 0000 cCT paso | 0000 cB paso | 000000 validez CT, validez B
    ["0b0502", { cCT: 1, stepCodeCT: 3, cB: 0, stepCodeB: 5, validCT: 1, validB: 0 }],
    ["020f01", { cCT: 0, stepCodeCT: 2, cB: 1, stepCodeB: 7, validCT: 0, validB: 1 }],
  ] as const)("%s", (bytes, value) => {
    expect(hex(KnxDataEncoder.encodeThis(250600, value))).toBe(bytes);
    expect(KnxDataDecode.decodeThis(250600, Buffer.from(bytes, "hex"))).toMatchObject({
      C: value.cCT,
      StepCodeColourTemp: value.stepCodeCT,
      B: value.cB,
      StepCodeBrightness: value.stepCodeB,
      reserved: 0,
      validityColourTemp: value.validCT,
      validityBrightness: value.validB,
    });
  });
});
