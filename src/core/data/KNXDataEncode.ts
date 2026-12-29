import {
  DPT1,
  DPT10001,
  DPT11001,
  DPT12001,
  DPT13001,
  DPT14,
  DPT15,
  DPT16,
  DPT16002,
  DPT17001,
  DPT18001,
  DPT19001,
  DPT2,
  DPT20,
  DPTEnumerated,
  DPT200,
  DPT201,
  DPT202,
  DPT206,
  DPT207100,
  DPT207101,
  DPT207102,
  DPT207104,
  DPT207105,
  DPT207600,
  DPT209100,
  DPT209101,
  DPT209102,
  DPT209103,
  DPT21001,
  DPT21002,
  DPT210100,
  DPT21100,
  DPT211000,
  DPT211001,
  DPT211002,
  DPT21101,
  DPT21102,
  DPT21103,
  DPT21104,
  DPT21105,
  DPT21106,
  DPT211100,
  DPT211200,
  DPT211201,
  DPT212,
  DPT213,
  DPT213101,
  DPT214100,
  DPT214101,
  DPT215100,
  DPT215101,
  DPT21601,
  DPT216100,
  DPT217001,
  DPT219001,
  DPT220100,
  DPT22100,
  DPT221000,
  DPT221001,
  DPT22101,
  DPT222,
  DPT223100,
  DPT224100,
  DPT225001,
  DPT225002,
  DPT225003,
  DPT229001,
  DPT2301000,
  DPT231001,
  DPT232600,
  DPT234001,
  DPT235001,
  DPT236001,
  DPT237600,
  DPT238001,
  DPT238600,
  DPT239001,
  DPT240800,
  DPT241800,
  DPT242600,
  DPT243600,
  DPT244600,
  DPT245600,
  DPT246600,
  DPT247600,
  DPT248600,
  DPT249600,
  DPT250600,
  DPT251000,
  DPT251600,
  DPT252600,
  DPT253600,
  DPT254600,
  DPT255001,
  DPT256001,
  DPT257,
  DPT26001,
  DPT265,
  DPT266,
  DPT267001,
  DPT268,
  DPT2691200,
  DPT270,
  DPT27001,
  DPT2711200,
  DPT272600,
  DPT273,
  DPT274001,
  DPT2761200,
  DPT277,
  DPT28001,
  DPT281,
  DPT29,
  DPT3,
  DPT4,
  DPT5,
  DPT5001,
  DPT5002,
  DPT6,
  DPT6020,
  DPT7,
  DPT8,
  DPT9,
  DPTChannelActivation,
} from "../../@types/interfaces/DPTs";
import { AllDpts } from "../../@types/types/AllDpts";
import { DPTNotFound, InvalidParametersForDpt } from "../../errors/DPTNotFound";
import { KNXData } from "./KNXData";
import {
  DPT_ENUMERATION_IDS,
  DPT_ENUMERATIONS,
  DPT_ENUMERATIONS_MAP,
  DptEnumeration,
  enumerationCodes,
  enumerationExpectedMessage,
  enumerationReverseMap,
  OWN_METHOD_ENUMERATIONS,
  VALUE_COMMAND,
} from "./KNXDataEnumerations";
import { EnumeratedInput } from "../../@types/types/Enumerations";
import {
  COMPILED_DPT_LAYOUT_MAP,
  COMPILED_STATUS_LAYOUT,
  CompiledEncodeField,
  CompiledLayout,
  DPT_LAYOUT_IDS,
  DPT_LAYOUTS,
  LayoutData,
} from "./KNXDataLayouts";

const VALUE_ONLY_MAINS: ReadonlySet<number> = new Set([
  1, 5, 6, 7, 8, 9, 12, 13, 14, 17, 20, 23, 24, 28, 29, 31, 234,
]);
const SHORT_MAINS: ReadonlySet<number> = new Set([1, 2, 3, 23, 31]);
const VALUE_COMMAND_CODES = enumerationCodes(VALUE_COMMAND);

const WITH_OWN_ENCODING = [
  1, 2, 3007, 3008, 4001, 4002, 5, 5001, 5002, 5003, 5004, 5006, 5010, 6, 6001, 6010, 6020, 7, 7001, 7002, 7003,
  7004, 7005, 7006, 7007, 7011, 7012, 7013, 7600, 8, 8001, 8002, 8003, 8004, 8005, 8006, 8007, 8010, 8011, 8012, 9,
  10001, 11001, 12, 12001, 12100, 12101, 12102, 121200, 121201, 13, 13001, 13002, 13010, 13011, 13012, 13013, 13014,
  13015, 13016, 13100, 131200, 131201, 14, 15, 16, 16001, 16002, 17001, 20, 20001, 20002, 20003, 20004, 20005,
  20006, 20007, 20008, 20011, 20012, 20013, 20014, 20017, 20020, 20021, 20022, 24001, 27001, 28001, 29, 29010,
  29011, 29012, 231001, 232600, 234001, 234002, 238600, 245600, 250600, 251600, 267001,
] as const;

const BINARY_ENUM = [0, 1] as const;

export class KnxDataEncoder extends KNXData {
  private constructor() {
    super();
    throw new Error("This class is static and cannot be instantiated.");
  }

  private static extractValue<T>(data: { value: T } | T): T {
    if (typeof data === "object" && data !== null && "value" in data) {
      return (data as { value: T }).value;
    }
    return data as T;
  }

  private static validatePropertyValue(
    dpt: number | string,
    prop: string,
    hasProp: boolean,
    val: any,
    type: "number" | "string" | "boolean" | "bigint",
    options?: {
      min?: number | bigint;
      max?: number | bigint;
      integer?: boolean;
      enum?: readonly (number | string)[] | (number | string)[];
      custom?: (val: any) => boolean | string;
    },
  ): void {
    if (!hasProp) {
      let expectedDesc: string = type;
      if (options?.min !== undefined && options?.max !== undefined) {
        expectedDesc = `${type} between ${options.min} and ${options.max}`;
      } else if (options?.enum) {
        expectedDesc = `one of [${options.enum.join(", ")}]`;
      }
      throw new InvalidParametersForDpt({
        dpt,
        property: prop,
        expected: expectedDesc,
        received: undefined,
        reason: `Missing required property "${prop}"`,
      });
    }

    if (typeof val !== type) {
      throw new InvalidParametersForDpt({
        dpt,
        property: prop,
        expected: type,
        received: val,
        reason: `Property "${prop}" must be of type ${type}, but received ${typeof val}`,
      });
    }

    if (type === "number") {
      if (isNaN(val) || !isFinite(val)) {
        throw new InvalidParametersForDpt({
          dpt,
          property: prop,
          expected: "valid finite number",
          received: val,
          reason: `Property "${prop}" cannot be NaN or Infinity`,
        });
      }
      if (options?.integer && !Number.isInteger(val)) {
        throw new InvalidParametersForDpt({
          dpt,
          property: prop,
          expected: "integer",
          received: val,
          reason: `Property "${prop}" must be an integer`,
        });
      }
    }

    if (options?.min !== undefined && val < options.min) {
      throw new InvalidParametersForDpt({
        dpt,
        property: prop,
        expected: `${type} >= ${options.min}`,
        received: val,
        reason: `Property "${prop}" is less than minimum ${options.min}`,
      });
    }

    if (options?.max !== undefined && val > options.max) {
      throw new InvalidParametersForDpt({
        dpt,
        property: prop,
        expected: `${type} <= ${options.max}`,
        received: val,
        reason: `Property "${prop}" exceeds maximum ${options.max}`,
      });
    }

    if (options?.enum && !options.enum.includes(val)) {
      throw new InvalidParametersForDpt({
        dpt,
        property: prop,
        expected: `one of [${options.enum.join(", ")}]`,
        received: val,
        reason: `Property "${prop}" must be one of [${options.enum.join(", ")}]`,
      });
    }

    if (options?.custom) {
      const res = options.custom(val);
      if (res !== true) {
        const desc = typeof res === "string" ? res : `Property "${prop}" failed custom validation`;
        throw new InvalidParametersForDpt({
          dpt,
          property: prop,
          expected: desc,
          received: val,
          reason: desc,
        });
      }
    }
  }

  private static validateProperty(
    dpt: number | string,
    obj: any,
    prop: string,
    type: "number" | "string" | "boolean" | "bigint",
    options?: {
      min?: number | bigint;
      max?: number | bigint;
      integer?: boolean;
      enum?: readonly (number | string)[] | (number | string)[];
      custom?: (val: any) => boolean | string;
    },
  ): void {
    if (typeof obj !== "object" || obj === null) {
      throw new InvalidParametersForDpt({
        dpt,
        property: prop,
        expected: `object containing property "${prop}"`,
        received: obj,
        reason: "The parameter is not an object",
      });
    }

    const hasProp = prop in obj;
    this.validatePropertyValue(dpt, prop, hasProp, hasProp ? obj[prop] : undefined, type, options);
  }

  private static isValueOnlyDpt(dptNum: number): boolean {
    if (dptNum === 6020) return false;
    const main = this.getMainDpt(dptNum);
    return main !== null && VALUE_ONLY_MAINS.has(main);
  }

  private static validateDptData(dptNum: number, rawData: any): any {
    if (rawData === undefined || rawData === null) {
      throw new InvalidParametersForDpt({
        dpt: dptNum,
        property: "value",
        expected: "valid data",
        received: rawData,
        reason: "Input data is null or undefined",
      });
    }

    let data = rawData;
    if (this.isValueOnlyDpt(dptNum)) {
      if (typeof rawData !== "object" || rawData === null) {
        data = { value: rawData };
      } else if (!("value" in rawData)) {
        throw new InvalidParametersForDpt({
          dpt: dptNum,
          property: "value",
          expected: "object containing property 'value' or primitive value",
          received: rawData,
          reason: "Missing required property 'value'",
        });
      }
    }

    switch (dptNum) {
      case 1:
        this.validateProperty(1, data, "value", "boolean");
        return data;

      case 2:
        this.validateProperty(2, data, "control", "number", { enum: [0, 1] });
        this.validateProperty(2, data, "value", "number", { enum: [0, 1] });
        return data;

      case 3007:
        this.validateProperty(3007, data, "control", "number", { enum: [0, 1] });
        this.validateProperty(3007, data, "stepCode", "number", { min: 0, max: 7, integer: true });
        return data;

      case 3008:
        this.validateProperty(3008, data, "control", "number", { enum: [0, 1] });
        this.validateProperty(3008, data, "stepCode", "number", { min: 0, max: 7, integer: true });
        return data;

      case 4:
      case 4001:
        this.validateProperty(dptNum, data, "char", "string", {
          custom: (val: string) => {
            if (val.length !== 1) return "String must contain exactly one character";
            if ((val.charCodeAt(0) & 0x80) !== 0) return "Character out of ASCII range (MSB must be 0)";
            return true;
          },
        });
        return data;

      case 4002:
        this.validateProperty(4002, data, "char", "string", {
          custom: (val: string) =>
            (val.length === 1 && this.isLatin1(val)) || "String must contain exactly one ISO-8859-1 character",
        });
        return data;

      case 5:
      case 5004:
      case 5010:
        this.validateProperty(dptNum, data, "value", "number", { min: 0, max: 255 });
        return data;

      case 5001:
        this.validateProperty(5001, data, "value", "number", { min: 0, max: 100 });
        return data;

      case 5002:
      case 5003:
        this.validateProperty(dptNum, data, "value", "number", { min: 0, max: 360 });
        return data;

      case 5006:
        this.validateProperty(5006, data, "value", "number", { min: 0, max: 254, integer: true });
        return data;

      case 6:
      case 6001:
      case 6010:
        this.validateProperty(dptNum, data, "value", "number", { min: -128, max: 127 });
        return data;

      case 6020:
        this.validateProperty(6020, data, "status", "number", { enum: [0, 1] });
        this.validateProperty(6020, data, "mode", "number", { min: 0, max: 7, integer: true });
        return data;

      case 7:
      case 7001:
      case 7002:
      case 7005:
      case 7006:
      case 7007:
      case 7011:
      case 7012:
      case 7013:
      case 7600:
        this.validateProperty(dptNum, data, "value", "number", { min: 0, max: 65535 });
        return data;

      case 7003:
        this.validateProperty(7003, data, "value", "number", {
          custom: (val: number) => {
            const scaled = Math.round(val * 100);
            return scaled >= 0 && scaled <= 65535 ? true : "Scaled value (value * 100) must be between 0 and 65535";
          },
        });
        return data;

      case 7004:
        this.validateProperty(7004, data, "value", "number", {
          custom: (val: number) => {
            const scaled = Math.round(val * 10);
            return scaled >= 0 && scaled <= 65535 ? true : "Scaled value (value * 10) must be between 0 and 65535";
          },
        });
        return data;

      case 8:
      case 8001:
      case 8002:
      case 8005:
      case 8006:
      case 8007:
      case 8011:
      case 8012:
        this.validateProperty(dptNum, data, "value", "number", { min: -32768, max: 32767 });
        return data;

      case 8003:
        this.validateProperty(8003, data, "value", "number", { min: -327.68, max: 327.67 });
        return data;

      case 8004:
        this.validateProperty(8004, data, "value", "number", { min: -3276.8, max: 3276.7 });
        return data;

      case 8010:
        // 327.67 se codificaría como 7FFFh, que es el valor no válido
        this.validateProperty(8010, data, "value", "number", { min: -327.68, max: 327.66 });
        return data;

      case 9:
        // 670760.96 sería 7FFFh, el valor no válido: el máximo que se puede enviar es 670433.28
        this.validateProperty(9, data, "value", "number", { min: -671088.64, max: 670433.28 });
        return data;

      case 10001:
        this.validateProperty(10001, data, "day", "number", { min: 0, max: 7, integer: true });
        this.validateProperty(10001, data, "hour", "number", { min: 0, max: 23, integer: true });
        this.validateProperty(10001, data, "minutes", "number", { min: 0, max: 59, integer: true });
        this.validateProperty(10001, data, "seconds", "number", { min: 0, max: 59, integer: true });
        return data;

      case 11001:
        this.validateProperty(11001, data, "day", "number", { min: 1, max: 31, integer: true });
        this.validateProperty(11001, data, "month", "number", { min: 1, max: 12, integer: true });
        this.validateProperty(11001, data, "year", "number", { min: 1990, max: 2089, integer: true });
        return data;

      case 12:
      case 12001:
      case 12100:
      case 12101:
      case 12102:
      case 121200:
      case 121201:
        this.validateProperty(dptNum, data, "value", "number", { min: 0, max: 0xffffffff });
        return data;

      case 13:
      case 13001:
      case 13010:
      case 13011:
      case 13012:
      case 13013:
      case 13014:
      case 13015:
      case 13016:
      case 13100:
      case 131200:
      case 131201:
        this.validateProperty(dptNum, data, "value", "number", { min: -2147483648, max: 2147483647 });
        return data;

      case 13002:
        this.validateProperty(13002, data, "value", "number", {
          custom: (val: number) => {
            const raw = Math.round(val * 10000);
            return raw >= -2147483648 && raw <= 2147483647
              ? true
              : "Scaled value (value * 10000) must be between -2147483648 and 2147483647";
          },
        });
        return data;

      case 14:
        this.validateProperty(14, data, "value", "number");
        return data;

      case 15:
        this.validateProperty(15, data, "D6", "number", { min: 0, max: 9, integer: true });
        this.validateProperty(15, data, "D5", "number", { min: 0, max: 9, integer: true });
        this.validateProperty(15, data, "D4", "number", { min: 0, max: 9, integer: true });
        this.validateProperty(15, data, "D3", "number", { min: 0, max: 9, integer: true });
        this.validateProperty(15, data, "D2", "number", { min: 0, max: 9, integer: true });
        this.validateProperty(15, data, "D1", "number", { min: 0, max: 9, integer: true });
        this.validateProperty(15, data, "E", "number", { enum: [0, 1] });
        this.validateProperty(15, data, "P", "number", { enum: [0, 1] });
        this.validateProperty(15, data, "D", "number", { enum: [0, 1] });
        this.validateProperty(15, data, "C", "number", { enum: [0, 1] });
        this.validateProperty(15, data, "index", "number", { min: 0, max: 15, integer: true });
        return data;

      case 16:
        this.validateProperty(16, data, "text", "string", {
          custom: (val: string) => {
            for (let i = 0; i < Math.min(val.length, 14); i++) {
              if (val.charCodeAt(i) > 127) return `Character "${val[i]}" is not in ASCII range`;
            }
            return true;
          },
        });
        return data;

      case 16001:
        this.validateProperty(16001, data, "text", "string", {
          custom: (val: string) => this.isLatin1(val.slice(0, 14)) || "Text must only contain ISO-8859-1 characters",
        });
        return data;

      case 16002:
        this.validateProperty(16002, data, "hex", "string", {
          custom: (val: string) => {
            const cleaned = val.replace(/\s+/g, "");
            if (cleaned.length % 2 !== 0) return "Hex string must have an even number of digits";
            if (cleaned.length / 2 > 14) return "Hex string is too long; maximum 14 bytes (28 digits)";
            if (!/^[0-9a-fA-F]*$/.test(cleaned)) return "Hex string must contain valid hexadecimal characters";
            return true;
          },
        });
        return data;

      case 17001:
        this.validateProperty(17001, data, "value", "number", { min: 0, max: 63, integer: true });
        return data;

      case 20:
        this.validateProperty(20, data, "value", "number", { min: 0, max: 255 });
        return data;
      case 20001:
      case 20002:
      case 20003:
      case 20004:
      case 20005:
      case 20006:
      case 20007:
      case 20008:
      case 20011:
      case 20012:
      case 20013:
      case 20014:
      case 20017:
      case 20020:
      case 20021:
      case 20022:
        // Solo los códigos con texto propio: el resto están reservados
        this.validateProperty(dptNum, data, "value", "number", {
          enum: this.codesOf(OWN_METHOD_ENUMERATIONS[dptNum as keyof typeof OWN_METHOD_ENUMERATIONS]),
        });
        return data;

      case 24001:
        this.validateProperty(24001, data, "value", "string", {
          custom: (val: string) =>
            (this.isLatin1(val) && !val.includes("\0")) || "Text must only contain ISO-8859-1 characters, without NUL",
        });
        return data;

      case 27001:
        this.validateProperty(27001, data, "mask", "number", { min: 0, max: 0xffff, integer: true });
        this.validateProperty(27001, data, "status", "number", { min: 0, max: 0xffff, integer: true });
        return data;

      case 28:
      case 28001:
        // El NUL marca el final del texto
        this.validateProperty(dptNum, data, "value", "string", {
          custom: (val: string) => !val.includes("\0") || "Text must not contain NUL characters",
        });
        return data;

      case 29:
      case 29010:
      case 29011:
      case 29012:
        this.validateProperty(dptNum, data, "value", "bigint", {
          min: -9223372036854775808n,
          max: 9223372036854775807n,
        });
        return data;

      case 231001:
        this.validateProperty(231001, data, "language", "string", { custom: this.isAlpha2 });
        this.validateProperty(231001, data, "region", "string", { custom: this.isAlpha2 });
        return data;

      case 232600:
        this.validateProperty(232600, data, "R", "number", { min: 0, max: 255, integer: true });
        this.validateProperty(232600, data, "G", "number", { min: 0, max: 255, integer: true });
        this.validateProperty(232600, data, "B", "number", { min: 0, max: 255, integer: true });
        return data;

      case 234001:
      case 234002:
        this.validateProperty(dptNum, data, "value", "string", { custom: this.isAlpha2 });
        return data;

      case 238600:
        this.validateProperty(238600, data, "BF", "number", { enum: [0, 1] });
        this.validateProperty(238600, data, "LF", "number", { enum: [0, 1] });
        this.validateProperty(238600, data, "Addr", "number", { min: 0, max: 63, integer: true });
        return data;

      case 245600:
        this.validateProperty(245600, data, "LTRF", "number", { min: 0, max: 15, integer: true });
        this.validateProperty(245600, data, "LTRD", "number", { min: 0, max: 15, integer: true });
        this.validateProperty(245600, data, "LTRP", "number", { min: 0, max: 15, integer: true });
        this.validateProperty(245600, data, "SF", "number", { min: 0, max: 3, integer: true });
        this.validateProperty(245600, data, "SD", "number", { min: 0, max: 3, integer: true });
        this.validateProperty(245600, data, "SP", "number", { min: 0, max: 3, integer: true });
        // Minutos de descarga de la batería: 510 significa 510 o más
        this.validateProperty(245600, data, "LDTR", "number", { min: 0, max: 510, integer: true });
        this.validateProperty(245600, data, "LPDTR", "number", { min: 0, max: 255, integer: true });
        return data;

      case 250600:
        this.validateProperty(250600, data, "cCT", "number", { enum: [0, 1] });
        this.validateProperty(250600, data, "stepCodeCT", "number", { min: 0, max: 7, integer: true });
        this.validateProperty(250600, data, "cB", "number", { enum: [0, 1] });
        this.validateProperty(250600, data, "stepCodeB", "number", { min: 0, max: 7, integer: true });
        this.validateProperty(250600, data, "validCT", "number", { enum: [0, 1] });
        this.validateProperty(250600, data, "validB", "number", { enum: [0, 1] });
        return data;

      case 251600:
        this.validateProperty(251600, data, "R", "number", { min: 0, max: 255, integer: true });
        this.validateProperty(251600, data, "G", "number", { min: 0, max: 255, integer: true });
        this.validateProperty(251600, data, "B", "number", { min: 0, max: 255, integer: true });
        this.validateProperty(251600, data, "W", "number", { min: 0, max: 255, integer: true });
        this.validateProperty(251600, data, "mR", "number", { enum: [0, 1] });
        this.validateProperty(251600, data, "mG", "number", { enum: [0, 1] });
        this.validateProperty(251600, data, "mB", "number", { enum: [0, 1] });
        this.validateProperty(251600, data, "mW", "number", { enum: [0, 1] });
        return data;

      case 267001:
        this.validateProperty(267001, data, "text", "string", {
          custom: (val: string) => !val.includes("\0") || "Text must not contain NUL characters",
        });
        this.encodeFieldsCompiled(
          267001,
          COMPILED_DPT_LAYOUT_MAP.get(19001)!,
          data.dateTime,
          Buffer.alloc(8),
          0,
          "dateTime.",
        );
        return data;

      default:
        // Los DPT de las tablas se validan campo a campo mientras se codifican
        this.encodeFromTables(dptNum, data);
        return data;
    }
  }

  private static isAlpha2(this: void, val: string) {
    if (val.length !== 2) return "Code must have exactly two letters";
    const c0 = val.charCodeAt(0);
    const c1 = val.charCodeAt(1);
    const ok0 = (c0 >= 65 && c0 <= 90) || (c0 >= 97 && c0 <= 122);
    const ok1 = (c1 >= 65 && c1 <= 90) || (c1 >= 97 && c1 <= 122);
    return (ok0 && ok1) || "Code must have exactly two letters";
  }

  private static isLatin1(val: string) {
    for (let i = 0; i < val.length; i++) {
      if (val.charCodeAt(i) > 0xff) return false;
    }
    return true;
  }

  /**
   * Encodes a DPT defined in DPT_ENUMERATIONS or DPT_LAYOUTS
   */
  private static encodeFromTables(dptNum: number, data: any): Buffer {
    const enumValues = DPT_ENUMERATIONS_MAP.get(dptNum);
    if (enumValues !== undefined) return this.encodeEnumerationFromValues(dptNum, enumValues, data);
    const compiled = COMPILED_DPT_LAYOUT_MAP.get(dptNum);
    if (compiled !== undefined) return this.encodeCompiledLayout(dptNum, compiled, data);
    throw new DPTNotFound();
  }

  /**
   * Encodes a DPT that is an enumeration (DPT_ENUMERATIONS). The reserved values are rejected.
   */
  private static encodeEnumeration(dpt: keyof typeof DPT_ENUMERATIONS, data: DPTEnumerated): Buffer {
    const value = this.extractValue(this.enumerationCode(dpt, data));
    return this.encodeEnumerationValidated(dpt, DPT_ENUMERATIONS[dpt], value);
  }

  private static encodeEnumerationFromValues(dpt: number, values: DptEnumeration, data: DPTEnumerated): Buffer {
    const value = this.extractValue(this.enumerationCode(dpt, data));
    return this.encodeEnumerationValidated(dpt, values, value);
  }

  private static encodeEnumerationValidated(dpt: number, values: DptEnumeration, value: unknown): Buffer {
    this.validatePropertyValue(dpt, "value", true, value, "number", { enum: enumerationCodes(values) });
    return Buffer.from([value as number]);
  }

  /**
   * Replaces the text of an enumeration with its code ("Comfort" -> 1 in 20.102). Any other data is returned as it is,
   * to be validated afterwards.
   */
  private static enumerationCode(dptNum: number, data: unknown): DPT20 {
    const text = typeof data === "object" && data !== null && "value" in data ? data.value : data;
    if (typeof text !== "string") return data as DPT20;
    const reverse = enumerationReverseMap(dptNum);
    if (reverse === undefined) return data as DPT20;

    const code = reverse.get(text);
    if (code === undefined) {
      throw new InvalidParametersForDpt({
        dpt: dptNum,
        property: "value",
        expected: enumerationExpectedMessage(dptNum)!,
        received: text,
      });
    }
    return code;
  }

  private static codesOf(values: DptEnumeration) {
    return enumerationCodes(values);
  }

  /**
   * Encodes a DPT made up of several fields (DPT_LAYOUTS)
   */
  private static encodeLayout<Dpt extends keyof typeof DPT_LAYOUTS>(dpt: Dpt, data: LayoutData<Dpt>): Buffer {
    return this.encodeCompiledLayout(dpt, COMPILED_DPT_LAYOUT_MAP.get(dpt)!, data);
  }

  private static encodeCompiledLayout(dpt: number, compiled: CompiledLayout, data: any): Buffer {
    const buffer = Buffer.alloc(compiled.byteLength);
    this.encodeFieldsCompiled(dpt, compiled, data, buffer, 0, "");
    return buffer;
  }

  /**
   * @param position First bit of the structure, counting from the most significant bit of the buffer.
   * @param path Prefix of the property names in the errors (for example "registers[2].").
   */
  private static encodeFieldsCompiled(
    dpt: number,
    compiled: CompiledLayout,
    data: any,
    buffer: Buffer,
    position: number,
    path: string,
  ): void {
    if (typeof data !== "object" || data === null) {
      throw new InvalidParametersForDpt({
        dpt,
        property: path.slice(0, -1) || undefined,
        expected: "object",
        received: data,
      });
    }
    const fields = compiled.encodeFields;
    for (let i = 0; i < fields.length; i++) {
      this.encodeFieldCompiled(dpt, fields[i], data, buffer, position, path);
    }
    if (compiled.check !== undefined) {
      const violation = compiled.check(data);
      if (violation) {
        throw new InvalidParametersForDpt({
          dpt,
          property: path + violation.property,
          expected: violation.expected,
          received: data[violation.property],
        });
      }
    }
  }

  private static encodeFieldCompiled(
    dpt: number,
    field: CompiledEncodeField,
    data: any,
    buffer: Buffer,
    basePosition: number,
    path: string,
  ): void {
    switch (field.kind) {
      case "bitset": {
        const entries = field.entries;
        if ((basePosition & 7) === 0) {
          const baseByte = basePosition >> 3;
          for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            const val = data[e.name];
            if (typeof val !== "boolean") {
              this.validatePropertyValue(dpt, path + e.name, e.name in data, val, "boolean");
            }
            if (val) buffer[baseByte + e.relByte] |= e.bitMask;
          }
        } else {
          for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            const val = data[e.name];
            if (typeof val !== "boolean") {
              this.validatePropertyValue(dpt, path + e.name, e.name in data, val, "boolean");
            }
            if (val) {
              const pos = basePosition + e.bitPos;
              buffer[pos >> 3] |= 1 << (7 - (pos & 7));
            }
          }
        }
        return;
      }

      case "channels": {
        const list = data[field.name];
        const bits = field.bits;
        if (!Array.isArray(list) || list.length !== bits) {
          throw new InvalidParametersForDpt({
            dpt,
            property: path + field.name,
            expected: `array of ${bits} elements`,
            received: list,
          });
        }
        const endBit = basePosition + field.bitOffset + bits - 1;
        for (let n = 0; n < bits; n++) {
          const value = list[n];
          if (typeof value !== "boolean") {
            this.validatePropertyValue(dpt, `${path}${field.name}[${n}]`, true, value, "boolean");
          }
          if (value) {
            const pos = endBit - n;
            buffer[pos >> 3] |= 1 << (7 - (pos & 7));
          }
        }
        return;
      }

      case "number": {
        const val = data[field.name];
        if (
          typeof val !== "number" ||
          !Number.isFinite(val) ||
          (field.integer && !Number.isInteger(val)) ||
          val < field.min ||
          val > field.max
        ) {
          this.validatePropertyValue(dpt, path + field.name, field.name in data, val, "number", {
            min: field.min,
            max: field.max,
            integer: field.integer,
          });
        }
        this.writeBits(
          buffer,
          basePosition + field.bitOffset,
          field.bits,
          Math.round(((val - field.offset) / field.span) * field.per),
        );
        return;
      }

      case "enumeration": {
        const val = data[field.name];
        if (typeof val !== "number" || !Number.isFinite(val) || !field.codes.includes(val)) {
          this.validatePropertyValue(dpt, path + field.name, field.name in data, val, "number", {
            enum: field.codes,
          });
        }
        this.writeBits(buffer, basePosition + field.bitOffset, field.bits, val);
        return;
      }

      case "float": {
        const val = data[field.name];
        const byteOffset = (basePosition >> 3) + field.byteOffset;
        if (field.bits === 16) {
          if (val === null) {
            buffer.writeUInt16BE(0x7fff, byteOffset);
            return;
          }
          if (typeof val !== "number" || !Number.isFinite(val) || val < field.min || val > field.max) {
            this.validatePropertyValue(dpt, path + field.name, field.name in data, val, "number", {
              min: field.min,
              max: field.max,
            });
          }
          buffer.writeUInt16BE(this.encodeDpt9Uint16(val), byteOffset);
        } else {
          if (typeof val !== "number" || !Number.isFinite(val) || val < field.min || val > field.max) {
            this.validatePropertyValue(dpt, path + field.name, field.name in data, val, "number", {
              min: field.min,
              max: field.max,
            });
          }
          buffer.writeFloatBE(val, byteOffset);
        }
        return;
      }

      case "text": {
        const text = data[field.name];
        if (typeof text !== "string" || text.includes("\0") || Buffer.byteLength(text) > field.maxBytes) {
          this.validatePropertyValue(dpt, path + field.name, field.name in data, text, "string", {
            custom: (val: string) =>
              (Buffer.byteLength(val) <= field.maxBytes && !val.includes("\0")) ||
              `Text must not contain NUL characters nor exceed ${field.maxBytes} bytes in UTF-8`,
          });
        }
        buffer.write(text, (basePosition >> 3) + field.byteOffset);
        return;
      }

      case "statusCommand": {
        const { status, command } = data;
        if (status === undefined && command === undefined) {
          throw new InvalidParametersForDpt({
            dpt,
            property: `${path}status`,
            expected: 'either "status", to inform, or "command", to write',
            received: undefined,
          });
        }
        const byteOffset = (basePosition >> 3) + field.byteOffset;
        if (status === undefined) {
          if (typeof command !== "number" || !Number.isFinite(command) || !VALUE_COMMAND_CODES.includes(command)) {
            this.validatePropertyValue(dpt, `${path}command`, "command" in data, command, "number", {
              enum: VALUE_COMMAND_CODES,
            });
          }
          buffer[byteOffset] = command;
          return;
        }
        this.encodeFieldsCompiled(
          dpt,
          COMPILED_STATUS_LAYOUT,
          status,
          buffer,
          basePosition + field.bitOffset,
          `${path}status.`,
        );
        const octet = buffer[byteOffset];
        if (command !== undefined && command !== octet) {
          throw new InvalidParametersForDpt({
            dpt,
            property: `${path}command`,
            expected: `${octet}, as it shares its octet with "status", or only one of the two`,
            received: command,
          });
        }
        return;
      }

      case "group": {
        const { name, compiled, bits, count } = field;
        const pos = basePosition + field.bitOffset;
        if (count === undefined) {
          this.encodeFieldsCompiled(dpt, compiled, data[name], buffer, pos, `${path}${name}.`);
          return;
        }
        const list = data[name];
        if (!Array.isArray(list) || list.length !== count) {
          throw new InvalidParametersForDpt({
            dpt,
            property: path + name,
            expected: `array of ${count} elements`,
            received: list,
          });
        }
        for (let index = 0; index < count; index++) {
          this.encodeFieldsCompiled(dpt, compiled, list[index], buffer, pos + index * bits, `${path}${name}[${index}].`);
        }
        return;
      }
    }
  }

  /**
   * Writes an integer, most significant bit first. Negative numbers are written in two's complement.
   */
  private static writeBits(buffer: Buffer, position: number, bits: number, value: number): void {
    if (bits === 1) {
      if (value & 1) buffer[position >> 3] |= 1 << (7 - (position & 7));
      return;
    }
    if ((position & 7) === 0) {
      const bytePos = position >> 3;
      if (bits === 8) {
        buffer[bytePos] = value & 0xff;
        return;
      }
      if (bits === 16) {
        buffer.writeUInt16BE(value & 0xffff, bytePos);
        return;
      }
      if (bits === 24) {
        buffer[bytePos] = (value >> 16) & 0xff;
        buffer[bytePos + 1] = (value >> 8) & 0xff;
        buffer[bytePos + 2] = value & 0xff;
        return;
      }
      if (bits === 32) {
        buffer.writeUInt32BE(value >>> 0, bytePos);
        return;
      }
    }
    for (let i = position + bits - 1; i >= position; i--) {
      if (value & 1) buffer[i >> 3] |= 1 << (7 - (i & 7));
      value = Math.floor(value / 2);
    }
  }

  /**
   * Determines if a DPT is packed into the APCI (<= 6 bits)
   */
  public static isShortDpt(dpt: any): boolean {
    // DPT 1 (1 bit), 2 (2 bits), 3 (4 bits), 23 (2 bits) y 31 (3 bits) son "short"
    const main = this.getMainDpt(dpt);
    return main !== null && SHORT_MAINS.has(main);
  }

  // #region Method for encoding dpts
  static encodeThis<T extends (typeof KnxDataEncoder.dptEnum)[number] | string | null>(
    dpt: T,
    data: AllDpts<T>,
  ): Buffer {
    // Si el DPT específico no tiene tratamiento propio, se usa el principal (ej: 9.001 -> 9)
    const dptNum = this.resolveDpt(dpt);
    if (dptNum === null) throw new DPTNotFound();

    if (data === undefined || data === null) {
      throw new InvalidParametersForDpt({
        dpt: dptNum,
        property: "value",
        expected: "valid data",
        received: data,
        reason: "Input data is null or undefined",
      });
    }

    const rawData: unknown = this.enumerationCode(dptNum, data);
    let val: any = rawData;
    if (this.isValueOnlyDpt(dptNum)) {
      if (typeof rawData === "object" && rawData !== null) {
        if (!("value" in rawData)) {
          throw new InvalidParametersForDpt({
            dpt: dptNum,
            property: "value",
            expected: "object containing property 'value' or primitive value",
            received: rawData,
            reason: "Missing required property 'value'",
          });
        }
        val = (rawData as { value: any }).value;
      }
    }

    switch (dptNum) {
      case 1:
        this.validatePropertyValue(1, "value", true, val, "boolean");
        return Buffer.from([val ? 0x01 : 0x00]);
      case 2:
        this.validateProperty(2, rawData, "control", "number", { enum: BINARY_ENUM });
        this.validateProperty(2, rawData, "value", "number", { enum: BINARY_ENUM });
        return this.encodeDpt2(rawData as DPT2);
      case 3007:
        this.validateProperty(3007, rawData, "control", "number", { enum: BINARY_ENUM });
        this.validateProperty(3007, rawData, "stepCode", "number", { min: 0, max: 7, integer: true });
        return this.encodeDpt3007(rawData as DPT3);
      case 3008:
        this.validateProperty(3008, rawData, "control", "number", { enum: BINARY_ENUM });
        this.validateProperty(3008, rawData, "stepCode", "number", { min: 0, max: 7, integer: true });
        return this.encodeDpt3008(rawData as DPT3);
      case 4:
      case 4001:
        this.validateProperty(dptNum, rawData, "char", "string", {
          custom: (s: string) => {
            if (s.length !== 1) return "String must contain exactly one character";
            if ((s.charCodeAt(0) & 0x80) !== 0) return "Character out of ASCII range (MSB must be 0)";
            return true;
          },
        });
        return this.encodeDpt4001(rawData as DPT4);
      case 4002:
        this.validateProperty(4002, rawData, "char", "string", {
          custom: (s: string) =>
            (s.length === 1 && this.isLatin1(s)) || "String must contain exactly one ISO-8859-1 character",
        });
        return Buffer.from((rawData as DPT4).char, "latin1");
      case 5:
      case 5004:
      case 5010:
        this.validatePropertyValue(dptNum, "value", true, val, "number", { min: 0, max: 255 });
        return Buffer.from([Math.round(val)]);
      case 5001:
        this.validatePropertyValue(5001, "value", true, val, "number", { min: 0, max: 100 });
        return Buffer.from([Math.round((val / 100) * 255)]);
      case 5002:
      case 5003:
        this.validatePropertyValue(dptNum, "value", true, val, "number", { min: 0, max: 360 });
        return Buffer.from([Math.round((val / 360) * 255)]);
      case 5006:
        this.validatePropertyValue(5006, "value", true, val, "number", { min: 0, max: 254, integer: true });
        return Buffer.from([val]);
      case 6:
      case 6001:
      case 6010: {
        this.validatePropertyValue(dptNum, "value", true, val, "number", { min: -128, max: 127 });
        const buf = Buffer.alloc(1);
        buf.writeInt8(val, 0);
        return buf;
      }
      case 6020:
        this.validateProperty(6020, rawData, "status", "number", { enum: BINARY_ENUM });
        this.validateProperty(6020, rawData, "mode", "number", { min: 0, max: 7, integer: true });
        return this.encodeDpt6020(rawData as DPT6020);
      case 7:
      case 7001:
      case 7002:
      case 7005:
      case 7006:
      case 7007:
      case 7011:
      case 7012:
      case 7013:
      case 7600: {
        this.validatePropertyValue(dptNum, "value", true, val, "number", { min: 0, max: 65535 });
        const buf = Buffer.alloc(2);
        buf.writeUInt16BE(Math.round(val), 0);
        return buf;
      }
      case 7003: {
        this.validatePropertyValue(7003, "value", true, val, "number", {
          custom: (n: number) => {
            const scaled = Math.round(n * 100);
            return scaled >= 0 && scaled <= 65535 ? true : "Scaled value (value * 100) must be between 0 and 65535";
          },
        });
        const buf = Buffer.alloc(2);
        buf.writeUInt16BE(Math.round(val * 100), 0);
        return buf;
      }
      case 7004: {
        this.validatePropertyValue(7004, "value", true, val, "number", {
          custom: (n: number) => {
            const scaled = Math.round(n * 10);
            return scaled >= 0 && scaled <= 65535 ? true : "Scaled value (value * 10) must be between 0 and 65535";
          },
        });
        const buf = Buffer.alloc(2);
        buf.writeUInt16BE(Math.round(val * 10), 0);
        return buf;
      }
      case 8:
      case 8001:
      case 8002:
      case 8005:
      case 8006:
      case 8007:
      case 8011:
      case 8012: {
        this.validatePropertyValue(dptNum, "value", true, val, "number", { min: -32768, max: 32767 });
        const buf = Buffer.alloc(2);
        buf.writeInt16BE(Math.round(val), 0);
        return buf;
      }
      case 8003: {
        this.validatePropertyValue(8003, "value", true, val, "number", { min: -327.68, max: 327.67 });
        const buf = Buffer.alloc(2);
        buf.writeInt16BE(Math.round(val * 100), 0);
        return buf;
      }
      case 8004: {
        this.validatePropertyValue(8004, "value", true, val, "number", { min: -3276.8, max: 3276.7 });
        const buf = Buffer.alloc(2);
        buf.writeInt16BE(Math.round(val * 10), 0);
        return buf;
      }
      case 8010: {
        this.validatePropertyValue(8010, "value", true, val, "number", { min: -327.68, max: 327.66 });
        const buf = Buffer.alloc(2);
        buf.writeInt16BE(Math.round(val * 100), 0);
        return buf;
      }
      case 9: {
        this.validatePropertyValue(9, "value", true, val, "number", { min: -671088.64, max: 670433.28 });
        const buf = Buffer.alloc(2);
        buf.writeUInt16BE(this.encodeDpt9Uint16(val), 0);
        return buf;
      }
      case 10001:
        this.validateProperty(10001, rawData, "day", "number", { min: 0, max: 7, integer: true });
        this.validateProperty(10001, rawData, "hour", "number", { min: 0, max: 23, integer: true });
        this.validateProperty(10001, rawData, "minutes", "number", { min: 0, max: 59, integer: true });
        this.validateProperty(10001, rawData, "seconds", "number", { min: 0, max: 59, integer: true });
        return this.encodeDpt10001(rawData as DPT10001);
      case 11001:
        this.validateProperty(11001, rawData, "day", "number", { min: 1, max: 31, integer: true });
        this.validateProperty(11001, rawData, "month", "number", { min: 1, max: 12, integer: true });
        this.validateProperty(11001, rawData, "year", "number", { min: 1990, max: 2089, integer: true });
        return this.encodeDpt11001(rawData as DPT11001);
      case 12:
      case 12001:
      case 12100:
      case 12101:
      case 12102:
      case 121200:
      case 121201: {
        this.validatePropertyValue(dptNum, "value", true, val, "number", { min: 0, max: 0xffffffff });
        const buf = Buffer.alloc(4);
        buf.writeUInt32BE(Math.round(val), 0);
        return buf;
      }
      case 13:
      case 13001:
      case 13010:
      case 13011:
      case 13012:
      case 13013:
      case 13014:
      case 13015:
      case 13016:
      case 13100:
      case 131200:
      case 131201: {
        this.validatePropertyValue(dptNum, "value", true, val, "number", { min: -2147483648, max: 2147483647 });
        const buf = Buffer.alloc(4);
        buf.writeInt32BE(Math.round(val), 0);
        return buf;
      }
      case 13002: {
        this.validatePropertyValue(13002, "value", true, val, "number", {
          custom: (n: number) => {
            const raw = Math.round(n * 10000);
            return raw >= -2147483648 && raw <= 2147483647
              ? true
              : "Scaled value (value * 10000) must be between -2147483648 and 2147483647";
          },
        });
        const buf = Buffer.alloc(4);
        buf.writeInt32BE(Math.round(val * 10000), 0);
        return buf;
      }
      case 14: {
        this.validatePropertyValue(14, "value", true, val, "number");
        const buf = Buffer.alloc(4);
        buf.writeFloatBE(val, 0);
        return buf;
      }
      case 15:
        this.validateProperty(15, rawData, "D6", "number", { min: 0, max: 9, integer: true });
        this.validateProperty(15, rawData, "D5", "number", { min: 0, max: 9, integer: true });
        this.validateProperty(15, rawData, "D4", "number", { min: 0, max: 9, integer: true });
        this.validateProperty(15, rawData, "D3", "number", { min: 0, max: 9, integer: true });
        this.validateProperty(15, rawData, "D2", "number", { min: 0, max: 9, integer: true });
        this.validateProperty(15, rawData, "D1", "number", { min: 0, max: 9, integer: true });
        this.validateProperty(15, rawData, "E", "number", { enum: BINARY_ENUM });
        this.validateProperty(15, rawData, "P", "number", { enum: BINARY_ENUM });
        this.validateProperty(15, rawData, "D", "number", { enum: BINARY_ENUM });
        this.validateProperty(15, rawData, "C", "number", { enum: BINARY_ENUM });
        this.validateProperty(15, rawData, "index", "number", { min: 0, max: 15, integer: true });
        return this.encodeDpt15(rawData as DPT15);
      case 16:
        this.validateProperty(16, rawData, "text", "string", {
          custom: (s: string) => {
            for (let i = 0; i < Math.min(s.length, 14); i++) {
              if (s.charCodeAt(i) > 127) return `Character "${s[i]}" is not in ASCII range`;
            }
            return true;
          },
        });
        return this.encodeDpt16(rawData as DPT16);
      case 16001: {
        this.validateProperty(16001, rawData, "text", "string", {
          custom: (s: string) => this.isLatin1(s.slice(0, 14)) || "Text must only contain ISO-8859-1 characters",
        });
        const buf = Buffer.alloc(14);
        buf.write((rawData as DPT16).text, "latin1");
        return buf;
      }
      case 16002: {
        let cleanedHex = "";
        this.validateProperty(16002, rawData, "hex", "string", {
          custom: (s: string) => {
            cleanedHex = s.replace(/\s+/g, "");
            if (cleanedHex.length % 2 !== 0) return "Hex string must have an even number of digits";
            if (cleanedHex.length / 2 > 14) return "Hex string is too long; maximum 14 bytes (28 digits)";
            if (!/^[0-9a-fA-F]*$/.test(cleanedHex)) return "Hex string must contain valid hexadecimal characters";
            return true;
          },
        });
        const buf = Buffer.alloc(14);
        if (cleanedHex.length > 0) buf.write(cleanedHex, 0, "hex");
        return buf;
      }
      case 17001:
        this.validatePropertyValue(17001, "value", true, val, "number", { min: 0, max: 63, integer: true });
        return Buffer.from([val]);
      case 20:
        this.validatePropertyValue(20, "value", true, val, "number", { min: 0, max: 255 });
        return this.encodeDpt20(val as DPT20);
      case 20001:
      case 20002:
      case 20003:
      case 20004:
      case 20005:
      case 20006:
      case 20007:
      case 20008:
      case 20011:
      case 20012:
      case 20013:
      case 20014:
      case 20017:
      case 20020:
      case 20021:
      case 20022:
        this.validatePropertyValue(dptNum, "value", true, val, "number", {
          enum: enumerationCodes(OWN_METHOD_ENUMERATIONS[dptNum as keyof typeof OWN_METHOD_ENUMERATIONS]),
        });
        return Buffer.from([val]);
      case 24001: {
        this.validatePropertyValue(24001, "value", true, val, "string", {
          custom: (s: string) =>
            (this.isLatin1(s) && !s.includes("\0")) || "Text must only contain ISO-8859-1 characters, without NUL",
        });
        const buf = Buffer.alloc(val.length + 1);
        buf.write(val, 0, "latin1");
        buf[val.length] = 0;
        return buf;
      }
      case 27001:
        this.validateProperty(27001, rawData, "mask", "number", { min: 0, max: 0xffff, integer: true });
        this.validateProperty(27001, rawData, "status", "number", { min: 0, max: 0xffff, integer: true });
        return this.encodeDpt27001(rawData as DPT27001);
      case 28:
      case 28001: {
        this.validatePropertyValue(dptNum, "value", true, val, "string", {
          custom: (s: string) => !s.includes("\0") || "Text must not contain NUL characters",
        });
        const byteLen = Buffer.byteLength(val, "utf8");
        const buf = Buffer.alloc(byteLen + 1);
        buf.write(val, 0, byteLen, "utf8");
        buf[byteLen] = 0;
        return buf;
      }
      case 29:
      case 29010:
      case 29011:
      case 29012: {
        this.validatePropertyValue(dptNum, "value", true, val, "bigint", {
          min: -9223372036854775808n,
          max: 9223372036854775807n,
        });
        const buf = Buffer.alloc(8);
        buf.writeBigInt64BE(val, 0);
        return buf;
      }
      case 231001: {
        this.validateProperty(231001, rawData, "language", "string", { custom: this.isAlpha2 });
        this.validateProperty(231001, rawData, "region", "string", { custom: this.isAlpha2 });
        const d = rawData as DPT231001;
        return Buffer.from(`${d.language.toLowerCase()}${d.region.toUpperCase()}`, "latin1");
      }
      case 232600: {
        this.validateProperty(232600, rawData, "R", "number", { min: 0, max: 255, integer: true });
        this.validateProperty(232600, rawData, "G", "number", { min: 0, max: 255, integer: true });
        this.validateProperty(232600, rawData, "B", "number", { min: 0, max: 255, integer: true });
        const d = rawData as DPT232600;
        return Buffer.from([d.R, d.G, d.B]);
      }
      case 234001:
        this.validatePropertyValue(234001, "value", true, val, "string", { custom: this.isAlpha2 });
        return Buffer.from((val as string).toLowerCase(), "latin1");
      case 234002:
        this.validatePropertyValue(234002, "value", true, val, "string", { custom: this.isAlpha2 });
        return Buffer.from((val as string).toUpperCase(), "latin1");
      case 238600:
        this.validateProperty(238600, rawData, "BF", "number", { enum: BINARY_ENUM });
        this.validateProperty(238600, rawData, "LF", "number", { enum: BINARY_ENUM });
        this.validateProperty(238600, rawData, "Addr", "number", { min: 0, max: 63, integer: true });
        return this.encodeDpt238600(rawData as DPT238600);
      case 245600:
        this.validateProperty(245600, rawData, "LTRF", "number", { min: 0, max: 15, integer: true });
        this.validateProperty(245600, rawData, "LTRD", "number", { min: 0, max: 15, integer: true });
        this.validateProperty(245600, rawData, "LTRP", "number", { min: 0, max: 15, integer: true });
        this.validateProperty(245600, rawData, "SF", "number", { min: 0, max: 3, integer: true });
        this.validateProperty(245600, rawData, "SD", "number", { min: 0, max: 3, integer: true });
        this.validateProperty(245600, rawData, "SP", "number", { min: 0, max: 3, integer: true });
        this.validateProperty(245600, rawData, "LDTR", "number", { min: 0, max: 510, integer: true });
        this.validateProperty(245600, rawData, "LPDTR", "number", { min: 0, max: 255, integer: true });
        return this.encodeDpt245600(rawData as DPT245600);
      case 250600:
        this.validateProperty(250600, rawData, "cCT", "number", { enum: BINARY_ENUM });
        this.validateProperty(250600, rawData, "stepCodeCT", "number", { min: 0, max: 7, integer: true });
        this.validateProperty(250600, rawData, "cB", "number", { enum: BINARY_ENUM });
        this.validateProperty(250600, rawData, "stepCodeB", "number", { min: 0, max: 7, integer: true });
        this.validateProperty(250600, rawData, "validCT", "number", { enum: BINARY_ENUM });
        this.validateProperty(250600, rawData, "validB", "number", { enum: BINARY_ENUM });
        return this.encodeDpt250600(rawData as DPT250600);
      case 251600:
        this.validateProperty(251600, rawData, "R", "number", { min: 0, max: 255, integer: true });
        this.validateProperty(251600, rawData, "G", "number", { min: 0, max: 255, integer: true });
        this.validateProperty(251600, rawData, "B", "number", { min: 0, max: 255, integer: true });
        this.validateProperty(251600, rawData, "W", "number", { min: 0, max: 255, integer: true });
        this.validateProperty(251600, rawData, "mR", "number", { enum: BINARY_ENUM });
        this.validateProperty(251600, rawData, "mG", "number", { enum: BINARY_ENUM });
        this.validateProperty(251600, rawData, "mB", "number", { enum: BINARY_ENUM });
        this.validateProperty(251600, rawData, "mW", "number", { enum: BINARY_ENUM });
        return this.encodeDpt251600(rawData as DPT251600);
      case 267001: {
        this.validateProperty(267001, rawData, "text", "string", {
          custom: (s: string) => !s.includes("\0") || "Text must not contain NUL characters",
        });
        const d = rawData as DPT267001;
        const textBytes = Buffer.byteLength(d.text, "utf8");
        const buf = Buffer.alloc(8 + textBytes + 1);
        this.encodeFieldsCompiled(267001, COMPILED_DPT_LAYOUT_MAP.get(19001)!, d.dateTime, buf, 0, "dateTime.");
        buf.write(d.text, 8, textBytes, "utf8");
        return buf;
      }
      default: {
        const enumValues = DPT_ENUMERATIONS_MAP.get(dptNum);
        if (enumValues !== undefined) {
          return this.encodeEnumerationValidated(dptNum, enumValues, val);
        }
        const compiled = COMPILED_DPT_LAYOUT_MAP.get(dptNum);
        if (compiled !== undefined) {
          return this.encodeCompiledLayout(dptNum, compiled, rawData);
        }
        throw new DPTNotFound();
      }
    }
  }

  // #endregion

  static encodeThisOnlyVerify<T extends (typeof KnxDataEncoder.dptEnum)[number] | string | null>(
    dpt: T,
    data: AllDpts<T>,
  ): typeof data {
    const dptNum = this.resolveDpt(dpt);
    if (dptNum === null) throw new DPTNotFound();

    this.validateDptData(dptNum, this.enumerationCode(dptNum, data));
    return data;
  }

  // #region DPTEnum

  private static readonly _dptEnum = Object.freeze([
    ...WITH_OWN_ENCODING,
    ...DPT_ENUMERATION_IDS,
    ...DPT_LAYOUT_IDS,
  ] as const);
  protected static readonly _dptSet: ReadonlySet<number> = new Set(KnxDataEncoder._dptEnum);
  protected static readonly _resolveCache = new Map<string | number, number>();

  /**
   * List of all available DPTs
   */
  static get dptEnum() {
    return this._dptEnum;
  }

  /**
   * Returns a DPT as a number, given a string
   * @param value DPT in "1.001" format for example
   * @returns Returns a DPT as a number, given a string
   */
  static dptEnumStr(value: string) {
    return this.getDptNumber(value);
  }
  // #endregion

  /**
   * Encodes a boolean value into DPT1.
   * Returns a 1-byte Buffer.
   */
  static encodeDpt1(data: DPT1) {
    const value = this.extractValue(data);
    const buffer = Buffer.alloc(1);
    buffer.writeUint8(value ? 0x01 : 0x00, 0);
    return buffer;
  }

  /**
   * Encodes DPT2, which uses 2 bits: a control bit and a value bit.
   * Parameters must be 0 or 1.
   * Returns a 1-byte Buffer.
   */
  static encodeDpt2({ control, value }: DPT2) {
    const buffer = Buffer.alloc(1);
    buffer.writeUint8((control << 1) | value, 0);
    return buffer;
  }

  /**
   * Encodes DPT3007: B1U3 format (4 bits).
   * - control: 0 (Decrease) or 1 (Increase)
   * - stepCode: 0 to 7 (0 = Break; 1..7 = number of intervals according to 2^(stepCode-1))
   *
   * Returns a 1-byte Buffer, using the lower nibble.
   */
  static encodeDpt3007({ control, stepCode }: DPT3) {
    const buffer = Buffer.alloc(1);
    buffer.writeUint8((control << 3) | (stepCode & 0x07), 0);
    return buffer;
  }

  /**
   * Encodes DPT3008: B1U3 format for blind/shutter control.
   * - control: 0 (Up) or 1 (Down)
   * - stepCode: 0 to 7 (0 = Break; 1..7 = number of intervals)
   *
   * Returns a 1-byte Buffer.
   */
  static encodeDpt3008({ control, stepCode }: DPT3) {
    const buffer = Buffer.alloc(1);
    buffer.writeUint8((control << 3) | (stepCode & 0x07), 0);
    return buffer;
  }

  /**
   * Encodes DPT4001: DPT_Char_ASCII.
   * A single character is expected (with MSB = 0, value between 0 and 127).
   * Returns a 1-byte Buffer.
   */
  static encodeDpt4001({ char }: DPT4) {
    if (char.length !== 1) {
      throw new Error("Only one character allowed");
    }
    const code = char.charCodeAt(0);
    if (code & 0x80) {
      throw new Error("Character out of ASCII range (MSB must be 0)");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUint8(code, 0);
    return buffer;
  }

  /**
   * DPT 4.002: DPT_Char_8859_1
   */
  static encodeDpt4002(data: DPT4): Buffer {
    const { char } = this.validateDptData(4002, data);
    return Buffer.from(char, "latin1");
  }

  /**
   * DPT5: 1 byte unsigned (0…255)
   */
  static encodeDpt5(data: DPT5): Buffer {
    const value = this.extractValue(data);
    if (value < 0 || value > 255) throw new Error("DPT5 value must be between 0 and 255");
    const buffer = Buffer.alloc(1);
    // Se redondea: escribir un decimal lo truncaría
    buffer.writeUInt8(Math.round(value), 0);
    return buffer;
  }

  /**
   * DPT5001: Percentage (0–100) encoded in 0–255 scale
   */
  static encodeDpt5001(data: DPT5001): Buffer {
    const value = this.extractValue(data);
    const encodedValue = Math.round((value / 100) * 255);
    return this.encodeDpt5(encodedValue);
  }

  /**
   * DPT5002: Angle (0–360°) encoded in 0–255 scale
   */
  static encodeDpt5002(data: DPT5002): Buffer {
    const value = this.extractValue(data);
    const encodedValue = Math.round((value / 360) * 255);
    return this.encodeDpt5(encodedValue);
  }

  /** DPT 5.003: DPT_Angle */
  static encodeDpt5003(data: DPT5002): Buffer {
    return this.encodeDpt5002(data);
  }

  /**
   * DPT 5.004: DPT_Percent_U8
   * Percentage with a resolution of 1 %: from 0 to 255 %.
   */
  static encodeDpt5004(data: DPT5): Buffer {
    return this.encodeDpt5(data);
  }

  /**
   * DPT 5.006: DPT_Tariff
   * From 0 (no tariff available) to 254, as 255 is reserved.
   */
  static encodeDpt5006(data: DPT5): Buffer {
    return this.encodeDpt5(this.validateDptData(5006, data));
  }

  /** DPT 5.010: DPT_Value_1_Ucount */
  static encodeDpt5010(data: DPT5): Buffer {
    return this.encodeDpt5(data);
  }

  /**
   * DPT6: 1 byte signed (-128…127)
   */
  static encodeDpt6(data: DPT6): Buffer {
    const value = this.extractValue(data);
    if (value < -128 || value > 127) throw new Error("DPT6 value must be between -128 and 127");
    const buffer = Buffer.alloc(1);
    buffer.writeInt8(value, 0);
    return buffer;
  }

  /**
   * DPT6001: Encoded same as DPT6 (for example, percentage expressed as numeric value)
   */
  static encodeDpt6001(data: DPT6): Buffer {
    return this.encodeDpt6(data);
  }

  /**
   * DPT6010: Counter pulses, encoded same as DPT6
   */
  static encodeDpt6010(data: DPT6): Buffer {
    return this.encodeDpt6(data);
  }

  /**
   * DPT6020: Status and mode in 1 byte:
   * Upper 5 bits (status) and lower 3 bits (mode)
   */
  static encodeDpt6020({ status, mode }: DPT6020): Buffer {
    const byte = (status << 3) | (mode & 0b111);
    const data = Buffer.alloc(1);
    data[0] = byte;
    return data;
  }

  /**
   * DPT7: 2-byte unsigned (0…65535)
   */
  static encodeDpt7(data: DPT7): Buffer {
    const value = this.extractValue(data);
    if (value < 0 || value > 65535) throw new Error("DPT7 value must be between 0 and 65535");
    const buffer = Buffer.alloc(2);
    // Se redondea: escribir un decimal lo truncaría
    buffer.writeUInt16BE(Math.round(value), 0);
    return buffer;
  }

  /**
   * DPT7001: Pulses (same as DPT7)
   */
  static encodeDpt7001(data: DPT7): Buffer {
    return this.encodeDpt7(data);
  }

  /**
   * DPT7002: Time in ms (same as DPT7)
   */
  static encodeDpt7002(data: DPT7): Buffer {
    return this.encodeDpt7(data);
  }

  /**
   * DPT7003: Time in seconds (value in seconds scaled by multiplying by 100)
   */
  static encodeDpt7003(data: DPT7): Buffer {
    const value = this.extractValue(data);
    const scaled = Math.round(value * 100);
    return this.encodeDpt7(scaled);
  }

  /**
   * DPT7004: Time in seconds (value in seconds scaled by multiplying by 10)
   */
  static encodeDpt7004(data: DPT7): Buffer {
    const value = this.extractValue(data);
    const scaled = Math.round(value * 10);
    return this.encodeDpt7(scaled);
  }

  /**
   * DPT7005: Time in seconds (same as DPT7)
   */
  static encodeDpt7005(data: DPT7): Buffer {
    return this.encodeDpt7(data);
  }

  /**
   * DPT7006: Time in minutes (same as DPT7)
   */
  static encodeDpt7006(data: DPT7): Buffer {
    return this.encodeDpt7(data);
  }

  /**
   * DPT7007: Time in hours (same as DPT7)
   */
  static encodeDpt7007(data: DPT7): Buffer {
    return this.encodeDpt7(data);
  }

  /**
   * DPT7011: Distance in mm (same as DPT7)
   */
  static encodeDpt7011(data: DPT7): Buffer {
    return this.encodeDpt7(data);
  }

  /**
   * DPT7012: Bus power supply current in mA (same as DPT7)
   */
  static encodeDpt7012(data: DPT7): Buffer {
    return this.encodeDpt7(data);
  }

  /**
   * DPT7013: Light intensity in lux (same as DPT7)
   */
  static encodeDpt7013(data: DPT7): Buffer {
    return this.encodeDpt7(data);
  }

  /** DPT 7.600: DPT_Absolute_Colour_Temperature */
  static encodeDpt7600(data: DPT7): Buffer {
    return this.encodeDpt7(data);
  }

  /**
   * Encodes a 2-octet value (DPT8) in two's complement notation.
   * Range: [-32768 … 32767]
   *
   * @param data Object with value property to encode or direct numeric value.
   * @returns Buffer with encoded 2-octet value (big-endian).
   */
  static encodeDpt8(data: DPT8): Buffer {
    const value = this.extractValue(data);
    if (value < -32768 || value > 32767) {
      throw new Error("DPT8 value must be between -32768 and 32767");
    }
    const buffer = Buffer.alloc(2);
    // Se redondea: escribir un decimal lo truncaría. Un -32768.4 redondea a -32768
    buffer.writeInt16BE(Math.round(value), 0);
    return buffer;
  }

  /** DPT 8.001: DPT_Value_2_Count */
  static encodeDpt8001(data: DPT8): Buffer {
    return this.encodeDpt8(data);
  }

  /** DPT 8.002: DPT_DeltaTimeMsec */
  static encodeDpt8002(data: DPT8): Buffer {
    return this.encodeDpt8(data);
  }

  /**
   * DPT 8.003: DPT_DeltaTime10MSec
   * Value in seconds, with a resolution of 10 ms.
   */
  static encodeDpt8003(data: DPT8): Buffer {
    return this.encodeDpt8(Math.round(this.extractValue(data) * 100));
  }

  /**
   * DPT 8.004: DPT_DeltaTime100MSec
   * Value in seconds, with a resolution of 100 ms.
   */
  static encodeDpt8004(data: DPT8): Buffer {
    return this.encodeDpt8(Math.round(this.extractValue(data) * 10));
  }

  /** DPT 8.005: DPT_DeltaTimeSec */
  static encodeDpt8005(data: DPT8): Buffer {
    return this.encodeDpt8(data);
  }

  /** DPT 8.006: DPT_DeltaTimeMin */
  static encodeDpt8006(data: DPT8): Buffer {
    return this.encodeDpt8(data);
  }

  /** DPT 8.007: DPT_DeltaTimeHrs */
  static encodeDpt8007(data: DPT8): Buffer {
    return this.encodeDpt8(data);
  }

  /**
   * DPT 8.010: DPT_Percent_V16
   * From -327.68 to 327.66 %, as 0x7FFF (327.67 %) denotes invalid data.
   */
  static encodeDpt8010(data: DPT8): Buffer {
    const { value } = this.validateDptData(8010, data);
    return this.encodeDpt8(Math.round(value * 100));
  }

  /** DPT 8.011: DPT_Rotation_Angle */
  static encodeDpt8011(data: DPT8): Buffer {
    return this.encodeDpt8(data);
  }

  /** DPT 8.012: DPT_Length_m */
  static encodeDpt8012(data: DPT8): Buffer {
    return this.encodeDpt8(data);
  }

  private static encodeDpt9Uint16(value: number): number {
    // 1. Manejo de seguridad para valores no numéricos
    if (isNaN(value) || !isFinite(value)) {
      return 0x7fff;
    }
    // Fuera de este rango la mantisa no cabe en 11 bits y el valor se desbordaría
    if (value < -671088.64 || value > 670433.28) {
      throw new Error("DPT9 value must be between -671088.64 and 670433.28");
    }

    // 2. Cálculo inicial de la mantisa según la fórmula: Float = (0.01 * M) * 2^E
    // Despejamos M inicial (con E=0): M = Value / 0.01
    let m = value / 0.01;
    let e = 0;

    // 3. Normalización: M debe estar en el rango [-2048, 2047]
    // Si se sale, aumentamos el exponente (E) y dividimos M por 2
    while ((m > 2047 || m < -2048) && e < 15) {
      m /= 2;
      e++;
    }

    // Redondeo final para evitar errores de precisión de punto flotante
    let mInt = Math.round(m);

    // 4. Protección contra el valor "Invalid Data" (0x7FFF)
    // El máximo valor positivo permitido es M=2046 si E=15
    if (e === 15 && mInt > 2046) {
      mInt = 2046;
    }

    // 5. Empaquetado de bits
    // El bit de signo (S) es el bit 11 de la mantisa.
    // mInt & 0x7FF extrae los 11 bits en formato complemento a dos automáticamente.
    const mEncoded = mInt & 0x7ff;
    const sign = mInt < 0 ? 1 : 0;

    // Ensamblaje según: S | EEEE | MMMMMMMMMM (11 bits de M)
    return (sign << 15) | (e << 11) | (mEncoded & 0x7ff);
  }

  static encodeDpt9(data: DPT9): Buffer {
    const encoded = this.encodeDpt9Uint16(this.extractValue(data));
    const buffer = Buffer.alloc(2);
    buffer.writeUInt16BE(encoded, 0);
    return buffer;
  }

  /**
   * Encodes DPT10001 (Time of Day) into 3 octets.
   *
   * Structure:
   *  - Octet 1: bits 7-5 = Day (3 bits), bits 4-0 = Hour (5 bits)
   *  - Octet 2: bits 7-6 = reserved (0), bits 5-0 = Minutes (6 bits)
   *  - Octet 3: bits 7-6 = reserved (0), bits 5-0 = Seconds (6 bits)
   *
   * Range:
   *  - Day: 0 to 7
   *  - Hour: 0 to 23
   *  - Minutes: 0 to 59
   *  - Seconds: 0 to 59
   *
   * @param param0 Object with day, hour, minutes, and seconds.
   * @returns Buffer with the 3 encoded octets.
   */
  static encodeDpt10001({ day, hour, minutes, seconds }: DPT10001): Buffer {
    // Validar rangos:
    if (day < 0 || day > 7) {
      throw new Error("Day must be between 0 and 7");
    }
    if (hour < 0 || hour > 23) {
      throw new Error("Hour must be between 0 and 23");
    }
    if (minutes < 0 || minutes > 59) {
      throw new Error("Minutes must be between 0 and 59");
    }
    if (seconds < 0 || seconds > 59) {
      throw new Error("Seconds must be between 0 and 59");
    }

    const buffer = Buffer.alloc(3);

    // Octeto 1: Day en bits 7-5 y Hour en bits 4-0.
    buffer[0] = ((day & 0x07) << 5) | (hour & 0x1f);

    // Octeto 2: Bits 7-6 reservados (0), Bits 5-0: Minutes
    buffer[1] = minutes & 0x3f; // 0x3F = 0b00111111

    // Octeto 3: Bits 7-6 reservados (0), Bits 5-0: Seconds
    buffer[2] = seconds & 0x3f;

    return buffer;
  }

  /**
   * Encodes DPT11001 (Date) into 3 octets.
   *
   * @param param0 Object with { day, month, year }.
   * @returns 3-octet Buffer with data encoded from MSB to LSB.
   */
  static encodeDpt11001({ day, month, year }: DPT11001): Buffer {
    // Validación de rangos
    if (day < 1 || day > 31) {
      throw new Error("Day must be between 1 and 31");
    }
    if (month < 1 || month > 12) {
      throw new Error("Month must be between 1 and 12");
    }
    if (year < 1990 || year > 2089) {
      throw new Error("Year must be between 1990 and 2089");
    }

    let encodedYear: number;
    if (year < 2000) {
      encodedYear = year - 1900; // Ejemplo: 1999 → 99
    } else {
      encodedYear = year - 2000; // Ejemplo: 2004 → 4
    }

    // Octeto 3 (MSB): r3 (reservado 0) + U5 (día)
    const octet3 = day & 0x1f;
    // Octeto 2: r4 (reservado 0) + U4 (mes)
    const octet2 = month & 0x0f;
    // Octeto 1 (LSB): r1 (reservado 0) + U7 (año)
    const octet1 = encodedYear & 0x7f;

    return Buffer.from([octet3, octet2, octet1]);
  }

  /**
   * Encodes DPT 12.001: DPT_Value_4_Ucount
   * @param data Object with { value } or direct numeric value.
   * @returns 4-octet Buffer with encoded value.
   */
  static encodeDpt12001(data: DPT12001): Buffer {
    const value = this.extractValue(data);
    if (value < 0 || value > 0xffffffff) {
      throw new Error("DPT 12.001 value must be between 0 and 4294967295");
    }
    const buffer = Buffer.alloc(4);
    // Se redondea: escribir un decimal lo truncaría
    buffer.writeUInt32BE(Math.round(value), 0);
    return buffer;
  }

  /**
   * Encodes DPT 12.100: DPT_LongTimePeriod_Sec
   */
  static encodeDpt12100(data: DPT12001): Buffer {
    return this.encodeDpt12001(data);
  }

  /**
   * Encodes DPT 12.101: DPT_LongTimePeriod_Min
   */
  static encodeDpt12101(data: DPT12001): Buffer {
    return this.encodeDpt12001(data);
  }

  /**
   * Encodes DPT 12.102: DPT_LongTimePeriod_Hrs
   */
  static encodeDpt12102(data: DPT12001): Buffer {
    return this.encodeDpt12001(data);
  }

  /**
   * DPT 12.1200: DPT_VolumeLiquid_Litre
   * Value in litres.
   */
  static encodeDpt121200(data: DPT12001): Buffer {
    return this.encodeDpt12001(data);
  }

  /**
   * DPT 12.1201: DPT_Volume_m3
   * Value in cubic metres.
   */
  static encodeDpt121201(data: DPT12001): Buffer {
    return this.encodeDpt12001(data);
  }

  /**
   * Encodes DPT 13.001: DPT_Value_4_Count
   * @param data Object with { value } property or direct numeric value.
   * @returns 4-octet Buffer with encoded value in big-endian format.
   */
  static encodeDpt13001(data: DPT13001): Buffer {
    const value = this.extractValue(data);
    if (value < -2147483648 || value > 2147483647) {
      throw new Error("DPT 13.001 value must be between -2147483648 and 2147483647");
    }
    const buffer = Buffer.alloc(4);
    // Se redondea: escribir un decimal lo truncaría
    buffer.writeInt32BE(Math.round(value), 0);
    return buffer;
  }

  /**
   * Encodes DPT 13.002: DPT_FlowRate_m3/h
   */
  static encodeDpt13002(data: DPT13001): Buffer {
    const value = this.extractValue(data);
    const rawValue = Math.round(value * 10000);
    if (rawValue < -2147483648 || rawValue > 2147483647) {
      throw new Error("DPT 13.002 value, after scaling, must be between -2147483648 and 2147483647");
    }
    const buffer = Buffer.alloc(4);
    buffer.writeInt32BE(rawValue, 0);
    return buffer;
  }

  /**
   * DPT 13.010: DPT_ActiveEnergy
   */
  static encodeDpt13010(data: DPT13001): Buffer {
    return this.encodeDpt13001(data);
  }

  /**
   * DPT 13.011: DPT_ApparantEnergy
   */
  static encodeDpt13011(data: DPT13001): Buffer {
    return this.encodeDpt13001(data);
  }

  /**
   * DPT 13.012: DPT_ReactiveEnergy
   */
  static encodeDpt13012(data: DPT13001): Buffer {
    return this.encodeDpt13001(data);
  }

  /**
   * DPT 13.013: DPT_ActiveEnergy_kWh
   */
  static encodeDpt13013(data: DPT13001): Buffer {
    return this.encodeDpt13001(data);
  }

  /**
   * DPT 13.014: DPT_ApparantEnergy_kVAh
   */
  static encodeDpt13014(data: DPT13001): Buffer {
    return this.encodeDpt13001(data);
  }

  /**
   * DPT 13.015: DPT_ReactiveEnergy_kVARh
   */
  static encodeDpt13015(data: DPT13001): Buffer {
    return this.encodeDpt13001(data);
  }

  /**
   * DPT 13.016: DPT_ActiveEnergy_MWh
   */
  static encodeDpt13016(data: DPT13001): Buffer {
    return this.encodeDpt13001(data);
  }

  /**
   * DPT 13.100: DPT_LongDeltaTimeSec
   */
  static encodeDpt13100(data: DPT13001): Buffer {
    return this.encodeDpt13001(data);
  }

  /**
   * DPT 13.1200: DPT_DeltaVolumeLiquid_Litre
   * Value in litres.
   */
  static encodeDpt131200(data: DPT13001): Buffer {
    return this.encodeDpt13001(data);
  }

  /**
   * DPT 13.1201: DPT_DeltaVolume_m3
   * Value in cubic metres.
   */
  static encodeDpt131201(data: DPT13001): Buffer {
    return this.encodeDpt13001(data);
  }

  /**
   * Encodes DPT14: 4-Octet Float Value (IEEE 754 single precision).
   */
  static encodeDpt14(data: DPT14): Buffer {
    const value = this.extractValue(data);
    const buffer = Buffer.alloc(4);
    buffer.writeFloatBE(value, 0);
    return buffer;
  }

  /**
   * Encodes DPT15 (DPT_Access_Data) into 4 octets.
   */
  static encodeDpt15({ D6, D5, D4, D3, D2, D1, E, P, D, C, index }: DPT15): Buffer {
    if (D6 < 0 || D6 > 9) throw new Error("D6 must be between 0 and 9");
    if (D5 < 0 || D5 > 9) throw new Error("D5 must be between 0 and 9");
    if (D4 < 0 || D4 > 9) throw new Error("D4 must be between 0 and 9");
    if (D3 < 0 || D3 > 9) throw new Error("D3 must be between 0 and 9");
    if (D2 < 0 || D2 > 9) throw new Error("D2 must be between 0 and 9");
    if (D1 < 0 || D1 > 9) throw new Error("D1 must be between 0 and 9");
    if (index < 0 || index > 15) throw new Error("Index must be between 0 and 15");

    // Octeto a octeto: un desplazamiento de 28 bits daría un número negativo con D6 = 8 o 9
    return Buffer.from([
      (D6 << 4) | D5,
      (D4 << 4) | D3,
      (D2 << 4) | D1,
      ((E & 1) << 7) | ((P & 1) << 6) | ((D & 1) << 5) | ((C & 1) << 4) | index,
    ]);
  }

  /**
   * Encodes DPT16: DPT_String_ASCII
   */
  static encodeDpt16({ text }: DPT16): Buffer {
    const maxLength = 14;
    const truncated = text.slice(0, maxLength);
    const buffer = Buffer.alloc(maxLength, 0x00);

    for (let i = 0; i < truncated.length; i++) {
      const charCode = truncated.charCodeAt(i);
      if (charCode > 127) {
        throw new Error(`Character "${truncated[i]}" is not in the ASCII range`);
      }
      buffer[i] = charCode;
    }
    return buffer;
  }

  /**
   * DPT 16.001: DPT_String_8859_1
   * As DPT 16.000, it is cut to 14 characters.
   */
  static encodeDpt16001(data: DPT16): Buffer {
    const { text } = this.validateDptData(16001, data);
    const buffer = Buffer.alloc(14);
    buffer.write(text, "latin1");
    return buffer;
  }

  /**
   * Encodes DPT 16.002 (unofficial) into 14 octets.
   */
  static encodeDpt16002({ hex }: DPT16002): Buffer {
    const cleanedHex = hex.replace(/\s+/g, "");
    if (cleanedHex.length % 2 !== 0) {
      throw new Error("Hex string must have an even number of digits");
    }

    const numBytes = cleanedHex.length / 2;
    if (numBytes > 14) {
      throw new Error("Hex string is too long; maximum 14 bytes (28 digits)");
    }

    const buffer = Buffer.alloc(14);
    if (cleanedHex.length > 0) buffer.write(cleanedHex, 0, "hex");
    return buffer;
  }

  /**
   * DPT 17.001: DPT_SceneNumber
   * Scene from 0 to 63 (ETS and the push buttons show it as 1 to 64).
   */
  static encodeDpt17001(data: DPT17001): Buffer {
    const { value } = this.validateDptData(17001, data);
    return Buffer.from([value]);
  }

  /** DPT 18.001: DPT_SceneControl */
  static encodeDpt18001(data: DPT18001): Buffer {
    return this.encodeLayout(18001, data);
  }

  /** DPT 19.001: DPT_DateTime */
  static encodeDpt19001(data: DPT19001): Buffer {
    return this.encodeLayout(19001, data);
  }

  /**
   * Encodes DPT20: Datapoint Type N8
   */
  static encodeDpt20(data: DPT20): Buffer {
    const value = this.extractValue(data);
    if (value < 0 || value > 255) {
      throw new Error("DPT20 value must be between 0 and 255");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.001: DPT_SCLOMode
   */
  static encodeDpt20001(data: EnumeratedInput<20001>): Buffer {
    const value = this.extractValue(this.enumerationCode(20001, data));
    // 3 está reservado
    if (value < 0 || value > 2) {
      throw new Error("DPT 20.001 value must be between 0 and 2");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.002: DPT_BuildingMode
   */
  static encodeDpt20002(data: EnumeratedInput<20002>): Buffer {
    const value = this.extractValue(this.enumerationCode(20002, data));
    if (value < 0 || value > 2) {
      throw new Error("DPT 20.002 value must be between 0 and 2");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.003: DPT_OccMode
   */
  static encodeDpt20003(data: EnumeratedInput<20003>): Buffer {
    const value = this.extractValue(this.enumerationCode(20003, data));
    if (value < 0 || value > 2) {
      throw new Error("DPT 20.003 value must be between 0 and 2");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.004: DPT_Priority
   */
  static encodeDpt20004(data: EnumeratedInput<20004>): Buffer {
    const value = this.extractValue(this.enumerationCode(20004, data));
    if (value < 0 || value > 3) {
      throw new Error("DPT 20.004 value must be between 0 and 3");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.005: DPT_LightApplicationMode
   */
  static encodeDpt20005(data: EnumeratedInput<20005>): Buffer {
    const value = this.extractValue(this.enumerationCode(20005, data));
    if (value < 0 || value > 2) {
      throw new Error("DPT 20.005 value must be between 0 and 2");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.006: DPT_ApplicationArea
   */
  static encodeDpt20006(data: EnumeratedInput<20006>): Buffer {
    const value = this.extractValue(this.enumerationCode(20006, data));
    const validValues = [0, 1, 10, 11, 12, 13, 14, 20, 30, 40, 50];
    if (!validValues.includes(value)) {
      throw new Error("DPT 20.006 value must be one of: " + validValues.join(", "));
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.007: DPT_AlarmClassType
   */
  static encodeDpt20007(data: EnumeratedInput<20007>): Buffer {
    const value = this.extractValue(this.enumerationCode(20007, data));
    // 0 está reservado
    if (value < 1 || value > 3) {
      throw new Error("DPT 20.007 value must be between 1 and 3");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.008: DPT_PSUMode
   */
  static encodeDpt20008(data: EnumeratedInput<20008>): Buffer {
    const value = this.extractValue(this.enumerationCode(20008, data));
    if (value < 0 || value > 2) {
      throw new Error("DPT 20.008 value must be between 0 and 2");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.011: DPT_ErrorClass_System
   */
  static encodeDpt20011(data: EnumeratedInput<20011>): Buffer {
    const value = this.extractValue(this.enumerationCode(20011, data));
    if (value < 0 || value > 18) {
      throw new Error("DPT 20.011 value must be between 0 and 18");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.012: DPT_ErrorClass_HVAC
   */
  static encodeDpt20012(data: EnumeratedInput<20012>): Buffer {
    const value = this.extractValue(this.enumerationCode(20012, data));
    if (value < 0 || value > 4) {
      throw new Error("DPT 20.012 value must be between 0 and 4");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.013: DPT_Time_Delay
   */
  static encodeDpt20013(data: EnumeratedInput<20013>): Buffer {
    const value = this.extractValue(this.enumerationCode(20013, data));
    if (value < 0 || value > 25) {
      throw new Error("DPT 20.013 value must be between 0 and 25");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.014: DPT_Beaufort_Wind_Force_Scale
   */
  static encodeDpt20014(data: EnumeratedInput<20014>): Buffer {
    const value = this.extractValue(this.enumerationCode(20014, data));
    if (value < 0 || value > 12) {
      throw new Error("DPT 20.014 value must be between 0 and 12");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.017: DPT_SensorSelect
   */
  static encodeDpt20017(data: EnumeratedInput<20017>): Buffer {
    const value = this.extractValue(this.enumerationCode(20017, data));
    if (value < 0 || value > 4) {
      throw new Error("DPT 20.017 value must be between 0 and 4");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.020: DPT_ActuatorConnectType
   */
  static encodeDpt20020(data: EnumeratedInput<20020>): Buffer {
    const value = this.extractValue(this.enumerationCode(20020, data));
    if (value !== 1 && value !== 2) {
      throw new Error("DPT 20.020 value must be either 1 (SensorConnection) or 2 (ControllerConnection)");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.021: DPT_Cloud_Cover
   */
  static encodeDpt20021(data: EnumeratedInput<20021>): Buffer {
    const value = this.extractValue(this.enumerationCode(20021, data));
    if (value < 0 || value > 9) {
      throw new Error("DPT 20.021 value must be between 0 and 9");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /**
   * DPT 20.022: DPT_PowerReturnMode
   */
  static encodeDpt20022(data: EnumeratedInput<20022>): Buffer {
    const value = this.extractValue(this.enumerationCode(20022, data));
    if (value < 0 || value > 2) {
      throw new Error("DPT 20.022 value must be between 0 and 2");
    }
    const buffer = Buffer.alloc(1);
    buffer.writeUInt8(value, 0);
    return buffer;
  }

  /** DPT 20.100: DPT_FuelType */
  static encodeDpt20100(data: EnumeratedInput<20100>): Buffer {
    return this.encodeEnumeration(20100, data);
  }

  /** DPT 20.101: DPT_BurnerType */
  static encodeDpt20101(data: EnumeratedInput<20101>): Buffer {
    return this.encodeEnumeration(20101, data);
  }

  /** DPT 20.102: DPT_HVACMode */
  static encodeDpt20102(data: EnumeratedInput<20102>): Buffer {
    return this.encodeEnumeration(20102, data);
  }

  /** DPT 20.103: DPT_DHWMode */
  static encodeDpt20103(data: EnumeratedInput<20103>): Buffer {
    return this.encodeEnumeration(20103, data);
  }

  /** DPT 20.104: DPT_LoadPriority */
  static encodeDpt20104(data: EnumeratedInput<20104>): Buffer {
    return this.encodeEnumeration(20104, data);
  }

  /** DPT 20.105: DPT_HVACContrMode */
  static encodeDpt20105(data: EnumeratedInput<20105>): Buffer {
    return this.encodeEnumeration(20105, data);
  }

  /** DPT 20.106: DPT_HVACEmergMode */
  static encodeDpt20106(data: EnumeratedInput<20106>): Buffer {
    return this.encodeEnumeration(20106, data);
  }

  /** DPT 20.107: DPT_ChangeoverMode */
  static encodeDpt20107(data: EnumeratedInput<20107>): Buffer {
    return this.encodeEnumeration(20107, data);
  }

  /** DPT 20.108: DPT_ValveMode */
  static encodeDpt20108(data: EnumeratedInput<20108>): Buffer {
    return this.encodeEnumeration(20108, data);
  }

  /** DPT 20.109: DPT_DamperMode */
  static encodeDpt20109(data: EnumeratedInput<20109>): Buffer {
    return this.encodeEnumeration(20109, data);
  }

  /** DPT 20.110: DPT_HeaterMode */
  static encodeDpt20110(data: EnumeratedInput<20110>): Buffer {
    return this.encodeEnumeration(20110, data);
  }

  /** DPT 20.111: DPT_FanMode */
  static encodeDpt20111(data: EnumeratedInput<20111>): Buffer {
    return this.encodeEnumeration(20111, data);
  }

  /** DPT 20.112: DPT_MasterSlaveMode */
  static encodeDpt20112(data: EnumeratedInput<20112>): Buffer {
    return this.encodeEnumeration(20112, data);
  }

  /** DPT 20.113: DPT_StatusRoomSetp */
  static encodeDpt20113(data: EnumeratedInput<20113>): Buffer {
    return this.encodeEnumeration(20113, data);
  }

  /** DPT 20.114: DPT_Metering_DeviceType */
  static encodeDpt20114(data: EnumeratedInput<20114>): Buffer {
    return this.encodeEnumeration(20114, data);
  }

  /** DPT 20.115: DPT_HumDehumMode */
  static encodeDpt20115(data: EnumeratedInput<20115>): Buffer {
    return this.encodeEnumeration(20115, data);
  }

  /** DPT 20.120: DPT_ADAType */
  static encodeDpt20120(data: EnumeratedInput<20120>): Buffer {
    return this.encodeEnumeration(20120, data);
  }

  /** DPT 20.121: DPT_BackupMode */
  static encodeDpt20121(data: EnumeratedInput<20121>): Buffer {
    return this.encodeEnumeration(20121, data);
  }

  /** DPT 20.122: DPT_StartSynchronization */
  static encodeDpt20122(data: EnumeratedInput<20122>): Buffer {
    return this.encodeEnumeration(20122, data);
  }

  /** DPT 20.600: DPT_Behaviour_Lock_Unlock */
  static encodeDpt20600(data: EnumeratedInput<20600>): Buffer {
    return this.encodeEnumeration(20600, data);
  }

  /** DPT 20.601: DPT_Behaviour_Bus_Power_Up_Down */
  static encodeDpt20601(data: EnumeratedInput<20601>): Buffer {
    return this.encodeEnumeration(20601, data);
  }

  /** DPT 20.602: DPT_DALI_Fade_Time */
  static encodeDpt20602(data: EnumeratedInput<20602>): Buffer {
    return this.encodeEnumeration(20602, data);
  }

  /** DPT 20.603: DPT_BlinkingMode */
  static encodeDpt20603(data: EnumeratedInput<20603>): Buffer {
    return this.encodeEnumeration(20603, data);
  }

  /** DPT 20.604: DPT_LightControlMode */
  static encodeDpt20604(data: EnumeratedInput<20604>): Buffer {
    return this.encodeEnumeration(20604, data);
  }

  /** DPT 20.605: DPT_SwitchPBModel */
  static encodeDpt20605(data: EnumeratedInput<20605>): Buffer {
    return this.encodeEnumeration(20605, data);
  }

  /** DPT 20.606: DPT_PBAction */
  static encodeDpt20606(data: EnumeratedInput<20606>): Buffer {
    return this.encodeEnumeration(20606, data);
  }

  /** DPT 20.607: DPT_DimmPBModel */
  static encodeDpt20607(data: EnumeratedInput<20607>): Buffer {
    return this.encodeEnumeration(20607, data);
  }

  /** DPT 20.608: DPT_SwitchOnMode */
  static encodeDpt20608(data: EnumeratedInput<20608>): Buffer {
    return this.encodeEnumeration(20608, data);
  }

  /** DPT 20.609: DPT_LoadTypeSet */
  static encodeDpt20609(data: EnumeratedInput<20609>): Buffer {
    return this.encodeEnumeration(20609, data);
  }

  /** DPT 20.610: DPT_LoadTypeDetected */
  static encodeDpt20610(data: EnumeratedInput<20610>): Buffer {
    return this.encodeEnumeration(20610, data);
  }

  /** DPT 20.611: DPT_Converter_Test_Control */
  static encodeDpt20611(data: EnumeratedInput<20611>): Buffer {
    return this.encodeEnumeration(20611, data);
  }

  /** DPT 20.612: DPT_Converter_Control */
  static encodeDpt20612(data: EnumeratedInput<20612>): Buffer {
    return this.encodeEnumeration(20612, data);
  }

  /** DPT 20.613: DPT_Converter_Data_Request */
  static encodeDpt20613(data: EnumeratedInput<20613>): Buffer {
    return this.encodeEnumeration(20613, data);
  }

  /** DPT 20.801: DPT_SABExceptBehaviour */
  static encodeDpt20801(data: EnumeratedInput<20801>): Buffer {
    return this.encodeEnumeration(20801, data);
  }

  /** DPT 20.802: DPT_SABBehaviour_Lock_Unlock */
  static encodeDpt20802(data: EnumeratedInput<20802>): Buffer {
    return this.encodeEnumeration(20802, data);
  }

  /** DPT 20.803: DPT_SSSBMode */
  static encodeDpt20803(data: EnumeratedInput<20803>): Buffer {
    return this.encodeEnumeration(20803, data);
  }

  /** DPT 20.804: DPT_BlindsControlMode */
  static encodeDpt20804(data: EnumeratedInput<20804>): Buffer {
    return this.encodeEnumeration(20804, data);
  }

  /** DPT 20.1000: DPT_CommMode */
  static encodeDpt201000(data: EnumeratedInput<201000>): Buffer {
    return this.encodeEnumeration(201000, data);
  }

  /** DPT 20.1001: DPT_AddInfoTypes */
  static encodeDpt201001(data: EnumeratedInput<201001>): Buffer {
    return this.encodeEnumeration(201001, data);
  }

  /** DPT 20.1002: DPT_RF_ModeSelect */
  static encodeDpt201002(data: EnumeratedInput<201002>): Buffer {
    return this.encodeEnumeration(201002, data);
  }

  /** DPT 20.1003: DPT_RF_FilterSelect */
  static encodeDpt201003(data: EnumeratedInput<201003>): Buffer {
    return this.encodeEnumeration(201003, data);
  }

  /** DPT 20.1004: DPT_Medium */
  static encodeDpt201004(data: EnumeratedInput<201004>): Buffer {
    return this.encodeEnumeration(201004, data);
  }

  /** DPT 20.1005: DPT_PB_Function */
  static encodeDpt201005(data: EnumeratedInput<201005>): Buffer {
    return this.encodeEnumeration(201005, data);
  }

  /** DPT 20.1200: DPT_MBus_BreakerValve_State */
  static encodeDpt201200(data: EnumeratedInput<201200>): Buffer {
    return this.encodeEnumeration(201200, data);
  }

  /** DPT 20.1202: DPT_Gas_Measurement_Condition */
  static encodeDpt201202(data: EnumeratedInput<201202>): Buffer {
    return this.encodeEnumeration(201202, data);
  }

  /** DPT 20.1203: DPT_Breaker_Status */
  static encodeDpt201203(data: EnumeratedInput<201203>): Buffer {
    return this.encodeEnumeration(201203, data);
  }

  /** DPT 20.1204: DPT_Euridis_Communication_Interface_Status */
  static encodeDpt201204(data: EnumeratedInput<201204>): Buffer {
    return this.encodeEnumeration(201204, data);
  }

  /** DPT 20.1205: DPT_PLC_Status */
  static encodeDpt201205(data: EnumeratedInput<201205>): Buffer {
    return this.encodeEnumeration(201205, data);
  }

  /** DPT 20.1206: DPT_Peak_Event_Notice */
  static encodeDpt201206(data: EnumeratedInput<201206>): Buffer {
    return this.encodeEnumeration(201206, data);
  }

  /** DPT 20.1207: DPT_Peak_Event */
  static encodeDpt201207(data: EnumeratedInput<201207>): Buffer {
    return this.encodeEnumeration(201207, data);
  }

  /** DPT 20.1208: DPT_TIC_Type */
  static encodeDpt201208(data: EnumeratedInput<201208>): Buffer {
    return this.encodeEnumeration(201208, data);
  }

  /** DPT 20.1209: DPT_Type_TIC_Channel */
  static encodeDpt201209(data: EnumeratedInput<201209>): Buffer {
    return this.encodeEnumeration(201209, data);
  }

  /** DPT 21.001: DPT_StatusGen */
  static encodeDpt21001(data: DPT21001): Buffer {
    return this.encodeLayout(21001, data);
  }

  /** DPT 21.002: DPT_Device_Control */
  static encodeDpt21002(data: DPT21002): Buffer {
    return this.encodeLayout(21002, data);
  }

  /** DPT 21.100: DPT_ForceSign */
  static encodeDpt21100(data: DPT21100): Buffer {
    return this.encodeLayout(21100, data);
  }

  /** DPT 21.101: DPT_ForceSignCool */
  static encodeDpt21101(data: DPT21101): Buffer {
    return this.encodeLayout(21101, data);
  }

  /** DPT 21.102: DPT_StatusRHC */
  static encodeDpt21102(data: DPT21102): Buffer {
    return this.encodeLayout(21102, data);
  }

  /** DPT 21.103: DPT_StatusSDHWC */
  static encodeDpt21103(data: DPT21103): Buffer {
    return this.encodeLayout(21103, data);
  }

  /** DPT 21.104: DPT_FuelTypeSet */
  static encodeDpt21104(data: DPT21104): Buffer {
    return this.encodeLayout(21104, data);
  }

  /** DPT 21.105: DPT_StatusRCC */
  static encodeDpt21105(data: DPT21105): Buffer {
    return this.encodeLayout(21105, data);
  }

  /** DPT 21.106: DPT_StatusAHU */
  static encodeDpt21106(data: DPT21106): Buffer {
    return this.encodeLayout(21106, data);
  }

  /** DPT 21.601: DPT_LightActuatorErrorInfo */
  static encodeDpt21601(data: DPT21601): Buffer {
    return this.encodeLayout(21601, data);
  }

  /** DPT 21.1000: DPT_RF_ModeInfo */
  static encodeDpt211000(data: DPT211000): Buffer {
    return this.encodeLayout(211000, data);
  }

  /** DPT 21.1001: DPT_RF_FilterInfo */
  static encodeDpt211001(data: DPT211001): Buffer {
    return this.encodeLayout(211001, data);
  }

  /** DPT 21.1002: DPT_Security_Report */
  static encodeDpt211002(data: DPT211002): Buffer {
    return this.encodeLayout(211002, data);
  }

  /** DPT 21.1010: DPT_Channel_Activation_8 */
  static encodeDpt211010(data: DPTChannelActivation): Buffer {
    return this.encodeLayout(211010, data);
  }

  /** DPT 21.1200: DPT_VirtualDryContact */
  static encodeDpt211200(data: DPT211200): Buffer {
    return this.encodeLayout(211200, data);
  }

  /** DPT 21.1201: DPT_Phases_Status */
  static encodeDpt211201(data: DPT211201): Buffer {
    return this.encodeLayout(211201, data);
  }

  /** DPT 22.100: DPT_StatusDHWC */
  static encodeDpt22100(data: DPT22100): Buffer {
    return this.encodeLayout(22100, data);
  }

  /** DPT 22.101: DPT_StatusRHCC */
  static encodeDpt22101(data: DPT22101): Buffer {
    return this.encodeLayout(22101, data);
  }

  /** DPT 22.1000: DPT_Media */
  static encodeDpt221000(data: DPT221000): Buffer {
    return this.encodeLayout(221000, data);
  }

  /** DPT 22.1010: DPT_Channel_Activation_16 */
  static encodeDpt221010(data: DPTChannelActivation): Buffer {
    return this.encodeLayout(221010, data);
  }

  /** DPT 23.001: DPT_OnOff_Action */
  static encodeDpt23001(data: EnumeratedInput<23001>): Buffer {
    return this.encodeEnumeration(23001, data);
  }

  /** DPT 23.002: DPT_Alarm_Reaction */
  static encodeDpt23002(data: EnumeratedInput<23002>): Buffer {
    return this.encodeEnumeration(23002, data);
  }

  /** DPT 23.003: DPT_UpDown_Action */
  static encodeDpt23003(data: EnumeratedInput<23003>): Buffer {
    return this.encodeEnumeration(23003, data);
  }

  /** DPT 23.102: DPT_HVAC_PB_Action */
  static encodeDpt23102(data: EnumeratedInput<23102>): Buffer {
    return this.encodeEnumeration(23102, data);
  }

  /**
   * DPT 24.001: DPT_VarString_8859_1
   * String of any length in ISO-8859-1. The terminating NUL character is added.
   */
  static encodeDpt24001(data: DPT28001): Buffer {
    const { value } = this.validateDptData(24001, data);
    return Buffer.from(`${value}\0`, "latin1");
  }

  /** DPT 25.1000: DPT_DoubleNibble */
  static encodeDpt251000(data: DPT251000): Buffer {
    return this.encodeLayout(251000, data);
  }

  /** DPT 26.001: DPT_SceneInfo */
  static encodeDpt26001(data: DPT26001): Buffer {
    return this.encodeLayout(26001, data);
  }

  /**
   * Encodes DPT 27.001: DPT_CombinedInfoOnOff into 4 octets.
   */
  static encodeDpt27001({ mask, status }: DPT27001): Buffer {
    if (mask < 0 || mask > 0xffff) throw new Error("mask must be between 0 and 65535");
    if (status < 0 || status > 0xffff) throw new Error("status must be between 0 and 65535");
    // Con multiplicación: mask << 16 da un número negativo si mask >= 0x8000
    const encoded = mask * 0x10000 + (status & 0xffff);
    const buffer = Buffer.alloc(4);
    buffer.writeUInt32BE(encoded, 0);
    return buffer;
  }

  /**
   * Encodes DPT 28.001: DPT_UTF-8.
   */
  static encodeDpt28001(data: DPT28001): Buffer {
    const value = this.extractValue(data);
    const byteLen = Buffer.byteLength(value, "utf8");
    const buffer = Buffer.alloc(byteLen + 1);
    buffer.write(value, 0, byteLen, "utf8");
    buffer[byteLen] = 0;
    return buffer;
  }

  /**
   * Encodes DPT29: 4-Octet Signed Value (V64) into 8 octets.
   */
  static encodeDpt29(data: DPT29): Buffer {
    const value = this.extractValue(data);
    const min = -9223372036854775808n;
    const max = 9223372036854775807n;
    if (value < min || value > max) {
      throw new Error("DPT29 value must be between -9223372036854775808 and 9223372036854775807");
    }
    const buffer = Buffer.alloc(8);
    buffer.writeBigInt64BE(value, 0);
    return buffer;
  }

  /** DPT 29.010: DPT_ActiveEnergy_V64 */
  static encodeDpt29010(data: DPT29): Buffer {
    return this.encodeDpt29(data);
  }

  /** DPT 29.011: DPT_ApparantEnergy_V64 */
  static encodeDpt29011(data: DPT29): Buffer {
    return this.encodeDpt29(data);
  }

  /** DPT 29.012: DPT_ReactiveEnergy_V64 */
  static encodeDpt29012(data: DPT29): Buffer {
    return this.encodeDpt29(data);
  }

  /** DPT 30.1010: DPT_Channel_Activation_24 */
  static encodeDpt301010(data: DPTChannelActivation): Buffer {
    return this.encodeLayout(301010, data);
  }

  /** DPT 31.101: DPT_PB_Action_HVAC_Extended */
  static encodeDpt31101(data: EnumeratedInput<31101>): Buffer {
    return this.encodeEnumeration(31101, data);
  }

  /** DPT 200.100: DPT_Heat/Cool_Z */
  static encodeDpt200100(data: DPT200): Buffer {
    return this.encodeLayout(200100, data);
  }

  /** DPT 200.101: DPT_BinaryValue_Z */
  static encodeDpt200101(data: DPT200): Buffer {
    return this.encodeLayout(200101, data);
  }

  /** DPT 201.100: DPT_HVACMode_Z */
  static encodeDpt201100(data: DPT201): Buffer {
    return this.encodeLayout(201100, data);
  }

  /** DPT 201.102: DPT_DHWMode_Z */
  static encodeDpt201102(data: DPT201): Buffer {
    return this.encodeLayout(201102, data);
  }

  /** DPT 201.104: DPT_HVACContrMode_Z */
  static encodeDpt201104(data: DPT201): Buffer {
    return this.encodeLayout(201104, data);
  }

  /** DPT 201.105: DPT_EnableH/Cstage_Z */
  static encodeDpt201105(data: DPT201): Buffer {
    return this.encodeLayout(201105, data);
  }

  /** DPT 201.107: DPT_BuildingMode_Z */
  static encodeDpt201107(data: DPT201): Buffer {
    return this.encodeLayout(201107, data);
  }

  /** DPT 201.108: DPT_OccMode_Z */
  static encodeDpt201108(data: DPT201): Buffer {
    return this.encodeLayout(201108, data);
  }

  /** DPT 201.109: DPT_HVACEmergMode_Z */
  static encodeDpt201109(data: DPT201): Buffer {
    return this.encodeLayout(201109, data);
  }

  /** DPT 202.001: DPT_RelValue_Z */
  static encodeDpt202001(data: DPT202): Buffer {
    return this.encodeLayout(202001, data);
  }

  /** DPT 202.002: DPT_UCountValue8_Z */
  static encodeDpt202002(data: DPT202): Buffer {
    return this.encodeLayout(202002, data);
  }

  /** DPT 203.002: DPT_TimePeriodMsec_Z */
  static encodeDpt203002(data: DPT202): Buffer {
    return this.encodeLayout(203002, data);
  }

  /** DPT 203.003: DPT_TimePeriod10Msec_Z */
  static encodeDpt203003(data: DPT202): Buffer {
    return this.encodeLayout(203003, data);
  }

  /** DPT 203.004: DPT_TimePeriod100Msec_Z */
  static encodeDpt203004(data: DPT202): Buffer {
    return this.encodeLayout(203004, data);
  }

  /** DPT 203.005: DPT_TimePeriodSec_Z */
  static encodeDpt203005(data: DPT202): Buffer {
    return this.encodeLayout(203005, data);
  }

  /** DPT 203.006: DPT_TimePeriodMin_Z */
  static encodeDpt203006(data: DPT202): Buffer {
    return this.encodeLayout(203006, data);
  }

  /** DPT 203.007: DPT_TimePeriodHrs_Z */
  static encodeDpt203007(data: DPT202): Buffer {
    return this.encodeLayout(203007, data);
  }

  /** DPT 203.011: DPT_UFlowRateLiter/h_Z */
  static encodeDpt203011(data: DPT202): Buffer {
    return this.encodeLayout(203011, data);
  }

  /** DPT 203.012: DPT_UCountValue16_Z */
  static encodeDpt203012(data: DPT202): Buffer {
    return this.encodeLayout(203012, data);
  }

  /** DPT 203.013: DPT_UElCurrentµA_Z */
  static encodeDpt203013(data: DPT202): Buffer {
    return this.encodeLayout(203013, data);
  }

  /** DPT 203.014: DPT_PowerKW_Z */
  static encodeDpt203014(data: DPT202): Buffer {
    return this.encodeLayout(203014, data);
  }

  /** DPT 203.015: DPT_AtmPressureAbs_Z */
  static encodeDpt203015(data: DPT202): Buffer {
    return this.encodeLayout(203015, data);
  }

  /** DPT 203.017: DPT_PercentU16_Z */
  static encodeDpt203017(data: DPT202): Buffer {
    return this.encodeLayout(203017, data);
  }

  /** DPT 203.100: DPT_HVACAirQual_Z */
  static encodeDpt203100(data: DPT202): Buffer {
    return this.encodeLayout(203100, data);
  }

  /** DPT 203.101: DPT_WindSpeed_Z */
  static encodeDpt203101(data: DPT202): Buffer {
    return this.encodeLayout(203101, data);
  }

  /** DPT 203.102: DPT_SunIntensity_Z */
  static encodeDpt203102(data: DPT202): Buffer {
    return this.encodeLayout(203102, data);
  }

  /** DPT 203.104: DPT_HVACAirFlowAbs_Z */
  static encodeDpt203104(data: DPT202): Buffer {
    return this.encodeLayout(203104, data);
  }

  /** DPT 204.001: DPT_RelSignedValue_Z */
  static encodeDpt204001(data: DPT202): Buffer {
    return this.encodeLayout(204001, data);
  }

  /** DPT 205.002: DPT_DeltaTimeMsec_Z */
  static encodeDpt205002(data: DPT202): Buffer {
    return this.encodeLayout(205002, data);
  }

  /** DPT 205.003: DPT_DeltaTime10Msec_Z */
  static encodeDpt205003(data: DPT202): Buffer {
    return this.encodeLayout(205003, data);
  }

  /** DPT 205.004: DPT_DeltaTime100Msec_Z */
  static encodeDpt205004(data: DPT202): Buffer {
    return this.encodeLayout(205004, data);
  }

  /** DPT 205.005: DPT_DeltaTimeSec_Z */
  static encodeDpt205005(data: DPT202): Buffer {
    return this.encodeLayout(205005, data);
  }

  /** DPT 205.006: DPT_DeltaTimeMin_Z */
  static encodeDpt205006(data: DPT202): Buffer {
    return this.encodeLayout(205006, data);
  }

  /** DPT 205.007: DPT_DeltaTimeHrs_Z */
  static encodeDpt205007(data: DPT202): Buffer {
    return this.encodeLayout(205007, data);
  }

  /** DPT 205.017: DPT_Percent_V16_Z */
  static encodeDpt205017(data: DPT202): Buffer {
    return this.encodeLayout(205017, data);
  }

  /** DPT 205.100: DPT_TempHVACAbs_Z */
  static encodeDpt205100(data: DPT202): Buffer {
    return this.encodeLayout(205100, data);
  }

  /** DPT 205.101: DPT_TempHVACRel_Z */
  static encodeDpt205101(data: DPT202): Buffer {
    return this.encodeLayout(205101, data);
  }

  /** DPT 205.102: DPT_HVACAirFlowRel_Z */
  static encodeDpt205102(data: DPT202): Buffer {
    return this.encodeLayout(205102, data);
  }

  /** DPT 205.103: DPT_HVACAirQualRel_Z */
  static encodeDpt205103(data: DPT202): Buffer {
    return this.encodeLayout(205103, data);
  }

  /** DPT 206.100: DPT_HVACModeNext */
  static encodeDpt206100(data: DPT206): Buffer {
    return this.encodeLayout(206100, data);
  }

  /** DPT 206.102: DPT_DHWModeNext */
  static encodeDpt206102(data: DPT206): Buffer {
    return this.encodeLayout(206102, data);
  }

  /** DPT 206.104: DPT_OccModeNext */
  static encodeDpt206104(data: DPT206): Buffer {
    return this.encodeLayout(206104, data);
  }

  /** DPT 206.105: DPT_BuildingModeNext */
  static encodeDpt206105(data: DPT206): Buffer {
    return this.encodeLayout(206105, data);
  }

  /** DPT 207.100: DPT_StatusBUC */
  static encodeDpt207100(data: DPT207100): Buffer {
    return this.encodeLayout(207100, data);
  }

  /** DPT 207.101: DPT_LockSign */
  static encodeDpt207101(data: DPT207101): Buffer {
    return this.encodeLayout(207101, data);
  }

  /** DPT 207.102: DPT_ValueDemBOC */
  static encodeDpt207102(data: DPT207102): Buffer {
    return this.encodeLayout(207102, data);
  }

  /** DPT 207.104: DPT_ActPosDemAbs */
  static encodeDpt207104(data: DPT207104): Buffer {
    return this.encodeLayout(207104, data);
  }

  /** DPT 207.105: DPT_StatusAct */
  static encodeDpt207105(data: DPT207105): Buffer {
    return this.encodeLayout(207105, data);
  }

  /** DPT 207.600: DPT_StatusLightingActuator */
  static encodeDpt207600(data: DPT207600): Buffer {
    return this.encodeLayout(207600, data);
  }

  /** DPT 209.100: DPT_StatusHPM */
  static encodeDpt209100(data: DPT209100): Buffer {
    return this.encodeLayout(209100, data);
  }

  /** DPT 209.101: DPT_TempRoomDemAbs */
  static encodeDpt209101(data: DPT209101): Buffer {
    return this.encodeLayout(209101, data);
  }

  /** DPT 209.102: DPT_StatusCPM */
  static encodeDpt209102(data: DPT209102): Buffer {
    return this.encodeLayout(209102, data);
  }

  /** DPT 209.103: DPT_StatusWTC */
  static encodeDpt209103(data: DPT209103): Buffer {
    return this.encodeLayout(209103, data);
  }

  /** DPT 210.100: DPT_TempFlowWaterDemAbs */
  static encodeDpt210100(data: DPT210100): Buffer {
    return this.encodeLayout(210100, data);
  }

  /** DPT 211.100: DPT_EnergyDemWater */
  static encodeDpt211100(data: DPT211100): Buffer {
    return this.encodeLayout(211100, data);
  }

  /** DPT 212.100: DPT_TempRoomSetpSetShift[3] */
  static encodeDpt212100(data: DPT212): Buffer {
    return this.encodeLayout(212100, data);
  }

  /** DPT 212.101: DPT_TempRoomSetpSet[3] */
  static encodeDpt212101(data: DPT212): Buffer {
    return this.encodeLayout(212101, data);
  }

  /** DPT 213.100: DPT_TempRoomSetpSet[4] */
  static encodeDpt213100(data: DPT213): Buffer {
    return this.encodeLayout(213100, data);
  }

  /** DPT 213.101: DPT_TempDHWSetpSet[4] */
  static encodeDpt213101(data: DPT213101): Buffer {
    return this.encodeLayout(213101, data);
  }

  /** DPT 213.102: DPT_TempRoomSetpSetShift[4] */
  static encodeDpt213102(data: DPT213): Buffer {
    return this.encodeLayout(213102, data);
  }

  /** DPT 214.100: DPT_PowerFlowWaterDemHPM */
  static encodeDpt214100(data: DPT214100): Buffer {
    return this.encodeLayout(214100, data);
  }

  /** DPT 214.101: DPT_PowerFlowWaterDemCPM */
  static encodeDpt214101(data: DPT214101): Buffer {
    return this.encodeLayout(214101, data);
  }

  /** DPT 215.100: DPT_StatusBOC */
  static encodeDpt215100(data: DPT215100): Buffer {
    return this.encodeLayout(215100, data);
  }

  /** DPT 215.101: DPT_StatusCC */
  static encodeDpt215101(data: DPT215101): Buffer {
    return this.encodeLayout(215101, data);
  }

  /** DPT 216.100: DPT_SpecHeatProd */
  static encodeDpt216100(data: DPT216100): Buffer {
    return this.encodeLayout(216100, data);
  }

  /** DPT 217.001: DPT_Version */
  static encodeDpt217001(data: DPT217001): Buffer {
    return this.encodeLayout(217001, data);
  }

  /** DPT 218.001: DPT_VolumeLiter_Z */
  static encodeDpt218001(data: DPT202): Buffer {
    return this.encodeLayout(218001, data);
  }

  /** DPT 218.002: DPT_FlowRate_m3/h_Z */
  static encodeDpt218002(data: DPT202): Buffer {
    return this.encodeLayout(218002, data);
  }

  /** DPT 219.001: DPT_AlarmInfo */
  static encodeDpt219001(data: DPT219001): Buffer {
    return this.encodeLayout(219001, data);
  }

  /** DPT 220.100: DPT_TempHVACAbsNext */
  static encodeDpt220100(data: DPT220100): Buffer {
    return this.encodeLayout(220100, data);
  }

  /** DPT 221.001: DPT_SerNum */
  static encodeDpt221001(data: DPT221001): Buffer {
    return this.encodeLayout(221001, data);
  }

  /** DPT 222.100: DPT_TempRoomSetpSetF16[3] */
  static encodeDpt222100(data: DPT222): Buffer {
    return this.encodeLayout(222100, data);
  }

  /** DPT 222.101: DPT_TempRoomSetpSetShiftF16[3] */
  static encodeDpt222101(data: DPT222): Buffer {
    return this.encodeLayout(222101, data);
  }

  /** DPT 223.100: DPT_EnergyDemAir */
  static encodeDpt223100(data: DPT223100): Buffer {
    return this.encodeLayout(223100, data);
  }

  /** DPT 224.100: DPT_TempSupplyAirSetpSet */
  static encodeDpt224100(data: DPT224100): Buffer {
    return this.encodeLayout(224100, data);
  }

  /** DPT 225.001: DPT_ScalingSpeed */
  static encodeDpt225001(data: DPT225001): Buffer {
    return this.encodeLayout(225001, data);
  }

  /** DPT 225.002: DPT_Scaling_Step_Time */
  static encodeDpt225002(data: DPT225002): Buffer {
    return this.encodeLayout(225002, data);
  }

  /** DPT 225.003: DPT_TariffNext */
  static encodeDpt225003(data: DPT225003): Buffer {
    return this.encodeLayout(225003, data);
  }

  /** DPT 229.001: DPT_MeteringValue */
  static encodeDpt229001(data: DPT229001): Buffer {
    return this.encodeLayout(229001, data);
  }

  /** DPT 230.1000: DPT_MBus_Address */
  static encodeDpt2301000(data: DPT2301000): Buffer {
    return this.encodeLayout(2301000, data);
  }

  /**
   * DPT 231.001: DPT_Locale_ASCII
   * Language (see DPT 234.001) and region (see DPT 234.002).
   */
  static encodeDpt231001(data: DPT231001): Buffer {
    const { language, region } = this.validateDptData(231001, data);
    return Buffer.concat([this.encodeDpt234001(language), this.encodeDpt234002(region)]);
  }

  /**
   * DPT 232.600: DPT_Colour_RGB
   */
  static encodeDpt232600(data: DPT232600): Buffer {
    const { R, G, B } = this.validateDptData(232600, data);
    return Buffer.from([R, G, B]);
  }

  /**
   * DPT 234.001: DPT_LanguageCodeAlpha2_ASCII
   * ISO 639-1 language code. It is always sent in lower case.
   */
  static encodeDpt234001(data: DPT234001): Buffer {
    const { value } = this.validateDptData(234001, data);
    return Buffer.from(value.toLowerCase(), "latin1");
  }

  /**
   * DPT 234.002: DPT_RegionCodeAlpha2_ASCII
   * ISO 3166-1 region code, or "ZZ" if there is no region. It is always sent in upper case.
   */
  static encodeDpt234002(data: DPT234001): Buffer {
    const { value } = this.validateDptData(234002, data);
    return Buffer.from(value.toUpperCase(), "latin1");
  }

  /** DPT 235.001: DPT_Tariff_ActiveEnergy */
  static encodeDpt235001(data: DPT235001): Buffer {
    return this.encodeLayout(235001, data);
  }

  /** DPT 236.001: DPT_Prioritised_Mode_Control */
  static encodeDpt236001(data: DPT236001): Buffer {
    return this.encodeLayout(236001, data);
  }

  /** DPT 237.600: DPT_DALI_Control_Gear_Diagnostic */
  static encodeDpt237600(data: DPT237600): Buffer {
    return this.encodeLayout(237600, data);
  }

  /** DPT 238.001: DPT_SceneConfig */
  static encodeDpt238001(data: DPT238001): Buffer {
    return this.encodeLayout(238001, data);
  }

  static encodeDpt238600({ BF, LF, Addr }: DPT238600): Buffer {
    if (BF !== 0 && BF !== 1) throw new Error("BF must be 0 or 1");
    if (LF !== 0 && LF !== 1) throw new Error("LF must be 0 or 1");
    if (Addr < 0 || Addr > 63) throw new Error("Addr must be between 0 and 63");
    const byte = (BF << 7) | (LF << 6) | (Addr & 0x3f);
    return Buffer.from([byte]);
  }

  /** DPT 239.001: DPT_FlaggedScaling */
  static encodeDpt239001(data: DPT239001): Buffer {
    return this.encodeLayout(239001, data);
  }

  /** DPT 240.800: DPT_CombinedPosition */
  static encodeDpt240800(data: DPT240800): Buffer {
    return this.encodeLayout(240800, data);
  }

  /** DPT 241.800: DPT_StatusSAB */
  static encodeDpt241800(data: DPT241800): Buffer {
    return this.encodeLayout(241800, data);
  }

  /** DPT 242.600: DPT_Colour_xyY */
  static encodeDpt242600(data: DPT242600): Buffer {
    return this.encodeLayout(242600, data);
  }

  /** DPT 243.600: DPT_Colour_Transition_xyY */
  static encodeDpt243600(data: DPT243600): Buffer {
    return this.encodeLayout(243600, data);
  }

  /** DPT 244.600: DPT_Converter_Status */
  static encodeDpt244600(data: DPT244600): Buffer {
    return this.encodeLayout(244600, data);
  }

  /**
   * Encodes DPT 245.600: DPT_Converter_Test_Result into 6 octets.
   */
  static encodeDpt245600({ LTRF, LTRD, LTRP, SF, SD, SP, LDTR, LPDTR }: DPT245600): Buffer {
    if (LTRF < 0 || LTRF > 15) throw new Error("LTRF must be between 0 and 15");
    if (LTRD < 0 || LTRD > 15) throw new Error("LTRD must be between 0 and 15");
    if (LTRP < 0 || LTRP > 15) throw new Error("LTRP must be between 0 and 15");
    if (SF < 0 || SF > 3) throw new Error("SF must be between 0 and 3");
    if (SD < 0 || SD > 3) throw new Error("SD must be between 0 and 3");
    if (SP < 0 || SP > 3) throw new Error("SP must be between 0 and 3");
    if (LDTR < 0 || LDTR > 510) throw new Error("LDTR must be between 0 and 510");
    if (LPDTR < 0 || LPDTR > 255) throw new Error("LPDTR must be between 0 and 255");

    const buffer = Buffer.alloc(6);
    buffer[0] = ((LTRF & 0x0f) << 4) | (LTRD & 0x0f);
    buffer[1] = (LTRP & 0x0f) << 4;
    buffer[2] = ((SF & 0x03) << 6) | ((SD & 0x03) << 4) | ((SP & 0x03) << 2);
    buffer.writeUInt16BE(LDTR, 3);
    buffer[5] = LPDTR & 0xff;
    return buffer;
  }

  /** DPT 246.600: DPT_Battery_Info */
  static encodeDpt246600(data: DPT246600): Buffer {
    return this.encodeLayout(246600, data);
  }

  /** DPT 247.600: DPT_Converter_Test_Info */
  static encodeDpt247600(data: DPT247600): Buffer {
    return this.encodeLayout(247600, data);
  }

  /** DPT 248.600: DPT_Converter_Info_Fix */
  static encodeDpt248600(data: DPT248600): Buffer {
    return this.encodeLayout(248600, data);
  }

  /** DPT 249.600: DPT_Brightness_Colour_Temperature_Transition */
  static encodeDpt249600(data: DPT249600): Buffer {
    return this.encodeLayout(249600, data);
  }

  /**
   * Encodes DPT 250600: DPT_Brightness_Colour_Temperature_Control into 3 octets.
   */
  static encodeDpt250600({ cCT, stepCodeCT, cB, stepCodeB, validCT, validB }: DPT250600): Buffer {
    if (stepCodeCT < 0 || stepCodeCT > 7) throw new Error("stepCodeCT must be between 0 and 7");
    if (stepCodeB < 0 || stepCodeB > 7) throw new Error("stepCodeB must be between 0 and 7");
    const octet3 = ((cCT & 0x01) << 3) | (stepCodeCT & 0x07);
    const octet2 = ((cB & 0x01) << 3) | (stepCodeB & 0x07);
    const octet1 = ((validCT & 0x01) << 1) | (validB & 0x01);
    return Buffer.from([octet3, octet2, octet1]);
  }

  /**
   * Encodes DPT 251.600: DPT_Colour_RGBW into 6 octets.
   */
  static encodeDpt251600({ R, G, B, W, mR, mG, mB, mW }: DPT251600): Buffer {
    if (R < 0 || R > 255) throw new Error("R must be between 0 and 255");
    if (G < 0 || G > 255) throw new Error("G must be between 0 and 255");
    if (B < 0 || B > 255) throw new Error("B must be between 0 and 255");
    if (W < 0 || W > 255) throw new Error("W must be between 0 and 255");

    const buffer = Buffer.alloc(6);
    buffer[0] = R;
    buffer[1] = G;
    buffer[2] = B;
    buffer[3] = W;
    buffer[4] = 0x00;
    buffer[5] = ((mR & 1) << 3) | ((mG & 1) << 2) | ((mB & 1) << 1) | (mW & 1);
    return buffer;
  }

  /** DPT 252.600: DPT_Relative_Control_RGBW */
  static encodeDpt252600(data: DPT252600): Buffer {
    return this.encodeLayout(252600, data);
  }

  /** DPT 253.600: DPT_Relative_Control_xyY */
  static encodeDpt253600(data: DPT253600): Buffer {
    return this.encodeLayout(253600, data);
  }

  /** DPT 254.600: DPT_Relative_Control_RGB */
  static encodeDpt254600(data: DPT254600): Buffer {
    return this.encodeLayout(254600, data);
  }

  /** DPT 255.001: DPT_GeographicalLocation */
  static encodeDpt255001(data: DPT255001): Buffer {
    return this.encodeLayout(255001, data);
  }

  /** DPT 256.001: DPT_DateTime_Period */
  static encodeDpt256001(data: DPT256001): Buffer {
    return this.encodeLayout(256001, data);
  }

  /** DPT 257.1200: DPT_Value_Electric_Current_3 */
  static encodeDpt2571200(data: DPT257): Buffer {
    return this.encodeLayout(2571200, data);
  }

  /** DPT 257.1201: DPT_Value_Electric_Potential_3 */
  static encodeDpt2571201(data: DPT257): Buffer {
    return this.encodeLayout(2571201, data);
  }

  /** DPT 257.1202: DPT_Value_ApparentPower_3 */
  static encodeDpt2571202(data: DPT257): Buffer {
    return this.encodeLayout(2571202, data);
  }

  /** DPT 265.001: DPT_DateTime_Switch */
  static encodeDpt265001(data: DPT265): Buffer {
    return this.encodeLayout(265001, data);
  }

  /** DPT 265.005: DPT_DateTime_Alarm */
  static encodeDpt265005(data: DPT265): Buffer {
    return this.encodeLayout(265005, data);
  }

  /** DPT 265.009: DPT_DateTime_OpenClose */
  static encodeDpt265009(data: DPT265): Buffer {
    return this.encodeLayout(265009, data);
  }

  /** DPT 265.011: DPT_DateTime_State */
  static encodeDpt265011(data: DPT265): Buffer {
    return this.encodeLayout(265011, data);
  }

  /** DPT 265.012: DPT_DateTime_Invert */
  static encodeDpt265012(data: DPT265): Buffer {
    return this.encodeLayout(265012, data);
  }

  /** DPT 265.1200: DPT_DateTime_ConsumerProducer */
  static encodeDpt2651200(data: DPT265): Buffer {
    return this.encodeLayout(2651200, data);
  }

  /** DPT 265.1201: DPT_DateTime_EnergyDirection */
  static encodeDpt2651201(data: DPT265): Buffer {
    return this.encodeLayout(2651201, data);
  }

  /** DPT 266.027: DPT_DateTime_Value_Electric_Potential */
  static encodeDpt266027(data: DPT266): Buffer {
    return this.encodeLayout(266027, data);
  }

  /** DPT 266.056: DPT_DateTime_Value_Power */
  static encodeDpt266056(data: DPT266): Buffer {
    return this.encodeLayout(266056, data);
  }

  /** DPT 266.080: DPT_DateTime_Value_ApparentPower */
  static encodeDpt266080(data: DPT266): Buffer {
    return this.encodeLayout(266080, data);
  }

  /**
   * DPT 267.001: DPT_DateTime_UTF-8
   * Date and time followed by a text in UTF-8. The terminating NUL character is added.
   */
  static encodeDpt267001(data: DPT267001): Buffer {
    const { dateTime, text } = this.validateDptData(267001, data);
    return Buffer.concat([this.encodeDpt19001(dateTime), this.encodeDpt28001(text)]);
  }

  /** DPT 268.1203: DPT_DateTime_Breaker_Status */
  static encodeDpt2681203(data: DPT268): Buffer {
    return this.encodeLayout(2681203, data);
  }

  /** DPT 268.1204: DPT_DateTime_Euridis_Communication_Interface_Status */
  static encodeDpt2681204(data: DPT268): Buffer {
    return this.encodeLayout(2681204, data);
  }

  /** DPT 268.1205: DPT_DateTime_PLC_Status */
  static encodeDpt2681205(data: DPT268): Buffer {
    return this.encodeLayout(2681205, data);
  }

  /** DPT 268.1206: DPT_DateTime_Peak_Notice */
  static encodeDpt2681206(data: DPT268): Buffer {
    return this.encodeLayout(2681206, data);
  }

  /** DPT 269.1200: DPT_DateTime_Tariff_ActiveEnergy */
  static encodeDpt2691200(data: DPT2691200): Buffer {
    return this.encodeLayout(2691200, data);
  }

  /** DPT 270.1200: DPT_DateTime_Value_Electric_Current_3 */
  static encodeDpt2701200(data: DPT270): Buffer {
    return this.encodeLayout(2701200, data);
  }

  /** DPT 270.1201: DPT_DateTime_Value_Electric_Potential_3 */
  static encodeDpt2701201(data: DPT270): Buffer {
    return this.encodeLayout(2701201, data);
  }

  /** DPT 270.1202: DPT_DateTime_Value_ApparentPower_3 */
  static encodeDpt2701202(data: DPT270): Buffer {
    return this.encodeLayout(2701202, data);
  }

  /** DPT 271.1200: DPT_TariffDayProfile */
  static encodeDpt2711200(data: DPT2711200): Buffer {
    return this.encodeLayout(2711200, data);
  }

  /** DPT 272.600: DPT_Converter_Info */
  static encodeDpt272600(data: DPT272600): Buffer {
    return this.encodeLayout(272600, data);
  }

  /** DPT 273.001: DPT_Forecast_Temperature */
  static encodeDpt273001(data: DPT273): Buffer {
    return this.encodeLayout(273001, data);
  }

  /** DPT 273.002: DPT_Forecast_WindSpeed */
  static encodeDpt273002(data: DPT273): Buffer {
    return this.encodeLayout(273002, data);
  }

  /** DPT 273.003: DPT_Forecast_RelativeHumidity */
  static encodeDpt273003(data: DPT273): Buffer {
    return this.encodeLayout(273003, data);
  }

  /** DPT 273.004: DPT_Forecast_AbsoluteHumidity */
  static encodeDpt273004(data: DPT273): Buffer {
    return this.encodeLayout(273004, data);
  }

  /** DPT 273.005: DPT_Forecast_CO2 */
  static encodeDpt273005(data: DPT273): Buffer {
    return this.encodeLayout(273005, data);
  }

  /** DPT 273.006: DPT_Forecast_AirPollutants */
  static encodeDpt273006(data: DPT273): Buffer {
    return this.encodeLayout(273006, data);
  }

  /** DPT 273.007: DPT_Forecast_SunIntensity */
  static encodeDpt273007(data: DPT273): Buffer {
    return this.encodeLayout(273007, data);
  }

  /** DPT 274.001: DPT_Forecast_Wind_Direction */
  static encodeDpt274001(data: DPT274001): Buffer {
    return this.encodeLayout(274001, data);
  }

  /** DPT 276.1200: DPT_ERL_Status */
  static encodeDpt2761200(data: DPT2761200): Buffer {
    return this.encodeLayout(2761200, data);
  }

  /** DPT 277.1200: DPT_4_EnergyRegisters */
  static encodeDpt2771200(data: DPT277): Buffer {
    return this.encodeLayout(2771200, data);
  }

  /** DPT 278.1200: DPT_5_EnergyRegisters */
  static encodeDpt2781200(data: DPT277): Buffer {
    return this.encodeLayout(2781200, data);
  }

  /** DPT 279.1200: DPT_6_EnergyRegisters */
  static encodeDpt2791200(data: DPT277): Buffer {
    return this.encodeLayout(2791200, data);
  }

  /** DPT 280.1200: DPT_11_EnergyRegisters */
  static encodeDpt2801200(data: DPT277): Buffer {
    return this.encodeLayout(2801200, data);
  }

  /** DPT 281.1200: DPT_DateTime_4_EnergyRegisters */
  static encodeDpt2811200(data: DPT281): Buffer {
    return this.encodeLayout(2811200, data);
  }

  /** DPT 282.1200: DPT_DateTime_5_EnergyRegisters */
  static encodeDpt2821200(data: DPT281): Buffer {
    return this.encodeLayout(2821200, data);
  }

  /** DPT 283.1200: DPT_DateTime_6_EnergyRegisters */
  static encodeDpt2831200(data: DPT281): Buffer {
    return this.encodeLayout(2831200, data);
  }

  /** DPT 284.1200: DPT_DateTime_11_EnergyRegisters */
  static encodeDpt2841200(data: DPT281): Buffer {
    return this.encodeLayout(2841200, data);
  }
}
