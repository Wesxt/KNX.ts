import { DPTNotFound } from "../../errors/DPTNotFound";
import { DecodedDPTType } from "../../@types/types/DecodedDPTType";
import {
  DecodedDpt,
  DPT18001,
  DPT19001,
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
  DPT235001,
  DPT236001,
  DPT237600,
  DPT238001,
  DPT239001,
  DPT240800,
  DPT241800,
  DPT242600,
  DPT243600,
  DPT244600,
  DPT246600,
  DPT247600,
  DPT248600,
  DPT249600,
  DPT251000,
  DPT252600,
  DPT253600,
  DPT254600,
  DPT255001,
  DPT256001,
  DPT257,
  DPT26001,
  DPT265,
  DPT266,
  DPT268,
  DPT2691200,
  DPT270,
  DPT2711200,
  DPT272600,
  DPT273,
  DPT274001,
  DPT2761200,
  DPT277,
  DPT281,
  DPTChannelActivation,
} from "../../@types/interfaces/DPTs";
import { KNXData } from "./KNXData";
import {
  DPT_ENUMERATION_IDS,
  DPT_ENUMERATIONS,
  DPT_ENUMERATIONS_MAP,
  DptEnumeration,
  OWN_METHOD_ENUMERATIONS,
  VALUE_COMMAND,
} from "./KNXDataEnumerations";
import { DecodedEnumeration } from "../../@types/types/Enumerations";
import {
  COMPILED_DPT_LAYOUT_MAP,
  COMPILED_STATUS_LAYOUT,
  CompiledBitsetEntry,
  CompiledDecodeField,
  CompiledLayout,
  DPT_LAYOUT_IDS,
  DPT_LAYOUTS,
  LayoutData,
} from "./KNXDataLayouts";

const DAY_NAMES = ["No day", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

const WITH_OWN_DECODING = [
  1, 2, 3007, 3008, 4001, 4002, 5, 5001, 5002, 5003, 5004, 5006, 5010, 6, 6001, 6010, 6020, 7, 7001, 7002, 7003,
  7004, 7005, 7006, 7007, 7011, 7012, 7013, 7600, 8, 8001, 8002, 8003, 8004, 8005, 8006, 8007, 8010, 8011, 8012, 9,
  10001, 11001, 12, 12001, 12002, 12100, 12101, 12102, 121200, 121201, 13, 13001, 13002, 13010, 13011, 13012, 13013,
  13014, 13015, 13016, 13100, 131200, 131201, 14, 15, 15000, 16, 16001, 16002, 17001, 20, 20001, 20002, 20003,
  20004, 20005, 20006, 20007, 20008, 20011, 20012, 20013, 20014, 20017, 20020, 20021, 20022, 24001, 27001, 28001,
  29, 29010, 29011, 29012, 231001, 232600, 234001, 234002, 238600, 245600, 250600, 251600, 267001,
] as const;

const STATUS_BITSET_ENTRIES: readonly CompiledBitsetEntry[] = (
  COMPILED_STATUS_LAYOUT.decodeFields[0] as { kind: "bitset"; entries: readonly CompiledBitsetEntry[] }
).entries;

/**
 * Represents KNX DPTs (Data Point Types), decodes them according to their specification
 */
export class KnxDataDecode extends KNXData {
  private constructor() {
    super();
    throw new Error("This class is static and cannot be instantiated.");
  }
  static decodeThis<T extends (typeof KnxDataDecode.dptEnum)[number] | string>(
    dpt: T,
    buffer: Buffer,
  ): DecodedDPTType<T>;
  static decodeThis<T extends (typeof KnxDataDecode.dptEnum)[number] | string>(dpt: T, buffer: Buffer): any {
    const dptNum = this.resolveDpt(dpt);
    if (dptNum === null) throw new DPTNotFound();
    switch (dptNum) {
      case 1:
        return this.asDpt1(buffer);
        break;
      case 2:
        return this.asDpt2(buffer);
        break;
      case 3007:
        return this.asDpt3007(buffer);
        break;
      case 3008:
        return this.asDpt3008(buffer);
        break;
      case 4001:
        return this.asDpt4001(buffer);
        break;
      case 4002:
        return this.asDpt4002(buffer);
        break;
      case 5:
        return this.asDpt5(buffer);
        break;
      case 5001:
        return this.asDpt5001(buffer);
        break;
      case 5002:
        return this.asDpt5002(buffer);
      case 5003:
        return this.asDpt5003(buffer);
      case 5004:
        return this.asDpt5004(buffer);
      case 5006:
        return this.asDpt5006(buffer);
      case 5010:
        return this.asDpt5010(buffer);
      case 6:
        return this.asDpt6(buffer);
        break;
      case 6001:
        return this.asDpt6001(buffer);
        break;
      case 6010:
        return this.asDpt6010(buffer);
        break;
      case 6020:
        return this.asDpt6020(buffer);
        break;
      case 7:
        return this.asDpt7(buffer);
        break;
      case 7001:
        return this.asDpt7001(buffer);
        break;
      case 7002:
        return this.asDpt7002(buffer);
        break;
      case 7003:
        return this.asDpt7003(buffer);
        break;
      case 7004:
        return this.asDpt7004(buffer);
        break;
      case 7005:
        return this.asDpt7005(buffer);
        break;
      case 7006:
        return this.asDpt7006(buffer);
        break;
      case 7007:
        return this.asDpt7007(buffer);
        break;
      case 7011:
        return this.asDpt7011(buffer);
        break;
      case 7012:
        return this.asDpt7012(buffer);
        break;
      case 7013:
        return this.asDpt7013(buffer);
        break;
      case 7600:
        return this.asDpt7600(buffer);
      case 8:
        return this.asDpt8(buffer);
        break;
      case 8001:
        return this.asDpt8001(buffer);
      case 8002:
        return this.asDpt8002(buffer);
      case 8003:
        return this.asDpt8003(buffer);
      case 8004:
        return this.asDpt8004(buffer);
      case 8005:
        return this.asDpt8005(buffer);
      case 8006:
        return this.asDpt8006(buffer);
      case 8007:
        return this.asDpt8007(buffer);
      case 8010:
        return this.asDpt8010(buffer);
      case 8011:
        return this.asDpt8011(buffer);
      case 8012:
        return this.asDpt8012(buffer);
      case 9:
        return this.asDpt9(buffer);
        break;
      case 10001:
        return this.asDpt10001(buffer);
        break;
      case 11001:
        return this.asDpt11001(buffer);
        break;
      case 12:
        return this.asDpt12(buffer);
      case 12001:
        return this.asDpt12001(buffer);
        break;
      case 12002:
        return this.asDpt12002(buffer);
        break;
      case 12100:
        return this.asDpt12100(buffer);
      case 12101:
        return this.asDpt12101(buffer);
      case 12102:
        return this.asDpt12102(buffer);
      case 121200:
        return this.asDpt121200(buffer);
      case 121201:
        return this.asDpt121201(buffer);
      case 13:
        return this.asDpt13(buffer);
        break;
      case 13001:
        return this.asDpt13001(buffer);
        break;
      case 13002:
        return this.asDpt13002(buffer);
        break;
      case 13010:
        return this.asDpt13010(buffer);
        break;
      case 13011:
        return this.asDpt13011(buffer);
        break;
      case 13012:
        return this.asDpt13012(buffer);
        break;
      case 13013:
        return this.asDpt13013(buffer);
        break;
      case 13014:
        return this.asDpt13014(buffer);
        break;
      case 13015:
        return this.asDpt13015(buffer);
        break;
      case 13016:
        return this.asDpt13016(buffer);
        break;
      case 13100:
        return this.asDpt13100(buffer);
      case 131200:
        return this.asDpt131200(buffer);
      case 131201:
        return this.asDpt131201(buffer);
      case 14:
        return this.asDpt14(buffer);
        break;
      case 15:
      case 15000:
        return this.asDpt15000(buffer);
        break;
      case 16:
      case 16001:
        return this.asDpt16(buffer);
        break;
      case 16002:
        return this.asDpt16002(buffer);
        break;
      case 17001:
        return this.asDpt17001(buffer);
      case 20:
        return this.asDpt20(buffer);
        break;
      case 20001:
        return this.asDpt20001(buffer);
        break;
      case 20002:
        return this.asDpt20002(buffer);
        break;
      case 20003:
        return this.asDpt20003(buffer);
        break;
      case 20004:
        return this.asDpt20004(buffer);
        break;
      case 20005:
        return this.asDpt20005(buffer);
        break;
      case 20006:
        return this.asDpt20006(buffer);
        break;
      case 20007:
        return this.asDpt20007(buffer);
        break;
      case 20008:
        return this.asDpt20008(buffer);
        break;
      case 20011:
        return this.asDpt20011(buffer);
        break;
      case 20012:
        return this.asDpt20012(buffer);
        break;
      case 20013:
        return this.asDpt20013(buffer);
        break;
      case 20014:
        return this.asDpt20014(buffer);
        break;
      case 20017:
        return this.asDpt20017(buffer);
        break;
      case 20020:
        return this.asDpt20020(buffer);
        break;
      case 20021:
        return this.asDpt20021(buffer);
        break;
      case 20022:
        return this.asDpt20022(buffer);
        break;
      case 24001:
        return this.asDpt24001(buffer);
      case 27001:
        return this.asDpt27001(buffer);
        break;
      case 28001:
        return this.asDpt28001(buffer);
        break;
      // 29.xxx en bigint: en number se pierde precisión por encima de Number.MAX_SAFE_INTEGER
      case 29:
        return this.asDpt29BigInt(buffer);
      case 29010:
        return this.asDpt29010BigInt(buffer);
      case 29011:
        return this.asDpt29011BigInt(buffer);
      case 29012:
        return this.asDpt29012BigInt(buffer);
      case 231001:
        return this.asDpt231001(buffer);
      case 232600:
        return this.asDpt232600(buffer);
        break;
      case 234001:
        return this.asDpt234001(buffer);
      case 234002:
        return this.asDpt234002(buffer);
      case 238600:
        return this.asDpt238600(buffer);
        break;
      case 245600:
        return this.asDpt245600(buffer);
        break;
      case 250600:
        return this.asDpt250600(buffer);
        break;
      case 251600:
        return this.asDpt251600(buffer);
        break;
      case 267001:
        return this.asDpt267001(buffer);
      default: {
        const enumValues = DPT_ENUMERATIONS_MAP.get(dptNum);
        if (enumValues !== undefined) return this.decodeEnumerationFromValues(dptNum, enumValues, buffer);
        const compiled = COMPILED_DPT_LAYOUT_MAP.get(dptNum);
        if (compiled !== undefined) return this.decodeCompiledLayout(dptNum, compiled, buffer);
        throw new DPTNotFound();
      }
    }
  }
  private static readonly _dptEnum = Object.freeze([
    ...WITH_OWN_DECODING,
    ...DPT_ENUMERATION_IDS,
    ...DPT_LAYOUT_IDS,
  ] as const);
  protected static readonly _dptSet: ReadonlySet<number> = new Set(KnxDataDecode._dptEnum);
  protected static readonly _resolveCache = new Map<string | number, number>();

  static get dptEnum() {
    return this._dptEnum;
  }

  private static toPercentage(value: number) {
    return {
      value: (value / 255) * 100,
      unit: "%",
    };
  }
  private static toAngle(value: number) {
    return {
      value: (value / 255) * 360,
      unit: "°",
    };
  }

  /**
   * Decodes a DPT that is an enumeration (DPT_ENUMERATIONS) into the text of its value
   */
  private static decodeEnumeration<N extends keyof typeof DPT_ENUMERATIONS>(
    dpt: N,
    buffer: Buffer,
  ): DecodedEnumeration<N> {
    return this.decodeEnumerationFromValues(dpt, DPT_ENUMERATIONS[dpt], buffer) as DecodedEnumeration<N>;
  }

  private static decodeEnumerationFromValues(dpt: number, values: DptEnumeration, buffer: Buffer): string {
    // 23.xxx (N2) y 31.xxx (N3) viajan en los bits bajos del octeto; 20.xxx (N8) lo ocupa entero
    const mask = dpt >= 23000 && dpt < 24000 ? 0x03 : dpt >= 31000 && dpt < 32000 ? 0x07 : 0xff;
    return values[buffer.readUInt8(0) & mask] ?? "reserved";
  }

  /**
   * Decodes the 20.0xx with their own method (OWN_METHOD_ENUMERATIONS)
   */
  private static decodeOwnEnumeration<N extends keyof typeof OWN_METHOD_ENUMERATIONS>(
    dpt: N,
    buffer: Buffer,
  ): DecodedEnumeration<N> {
    const values: DptEnumeration = OWN_METHOD_ENUMERATIONS[dpt];
    const fallback = dpt === 20005 ? "manufacturer specific" : "reserved";
    return (values[buffer.readUInt8(0)] ?? fallback) as DecodedEnumeration<N>;
  }

  /**
   * Decodes a DPT made up of several fields (DPT_LAYOUTS) into an object
   */
  private static decodeLayout<Dpt extends keyof typeof DPT_LAYOUTS>(dpt: Dpt, buffer: Buffer) {
    const compiled = COMPILED_DPT_LAYOUT_MAP.get(dpt)!;
    return this.decodeCompiledLayout(dpt, compiled, buffer) as DecodedDpt<LayoutData<Dpt>>;
  }

  private static decodeCompiledLayout(dpt: number, compiled: CompiledLayout, buffer: Buffer): Record<string, unknown> {
    if (buffer.length * 8 < compiled.bits) throw new Error(`Not enough data for DPT ${dpt}`);
    return this.decodeFieldsCompiled(compiled, buffer, 0);
  }

  /**
   * @param position First bit of the structure, counting from the most significant bit of the buffer.
   */
  private static decodeFieldsCompiled(
    compiled: CompiledLayout,
    buffer: Buffer,
    position: number,
  ): Record<string, unknown> {
    const data: Record<string, unknown> = {};
    const fields = compiled.decodeFields;
    for (let i = 0; i < fields.length; i++) {
      this.decodeFieldInto(fields[i], buffer, position, data);
    }
    return data;
  }

  private static decodeFieldInto(
    field: CompiledDecodeField,
    buffer: Buffer,
    basePosition: number,
    out: Record<string, unknown>,
  ): void {
    switch (field.kind) {
      case "unit":
        out.unit = field.unit;
        return;
      case "bitset": {
        const entries = field.entries;
        if ((basePosition & 7) === 0) {
          const baseByte = basePosition >> 3;
          for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            out[e.name] = (buffer[baseByte + e.relByte] & e.bitMask) !== 0;
          }
        } else {
          for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            const pos = basePosition + e.bitPos;
            out[e.name] = ((buffer[pos >> 3] >> (7 - (pos & 7))) & 1) === 1;
          }
        }
        return;
      }
      case "channels": {
        const bits = field.bits;
        const arr = new Array<boolean>(bits);
        const endBit = basePosition + field.bitOffset + bits - 1;
        for (let n = 0; n < bits; n++) {
          const pos = endBit - n;
          arr[n] = ((buffer[pos >> 3] >> (7 - (pos & 7))) & 1) === 1;
        }
        out[field.name] = arr;
        return;
      }
      case "number": {
        let raw = this.readBits(buffer, basePosition + field.bitOffset, field.bits);
        if (field.signed && raw >= field.halfLimit) raw -= field.fullLimit;
        out[field.name] = (raw / field.per) * field.span + field.offset;
        return;
      }
      case "enumeration": {
        const value = this.readBits(buffer, basePosition + field.bitOffset, field.bits);
        out[field.name] = value;
        out[field.nameKey] = field.values[value] ?? "reserved";
        return;
      }
      case "float": {
        const byteOffset = (basePosition >> 3) + field.byteOffset;
        if (field.bits === 32) {
          out[field.name] = buffer.readFloatBE(byteOffset);
        } else {
          const raw16 = buffer.readUInt16BE(byteOffset);
          out[field.name] = raw16 === 0x7fff ? null : this.decodeDpt9Raw(raw16);
        }
        return;
      }
      case "text": {
        const start = (basePosition >> 3) + field.byteOffset;
        const maxEnd = start + field.byteLength;
        const nul = buffer.indexOf(0, start);
        const end = nul !== -1 && nul < maxEnd ? nul : maxEnd;
        out[field.name] = buffer.toString("utf8", start, end);
        return;
      }
      case "statusCommand": {
        const pos = basePosition + field.bitOffset;
        const isAligned = (pos & 7) === 0;
        const command = isAligned ? buffer[pos >> 3] : this.readBits(buffer, pos, 8);
        const status: Record<string, boolean> = {};
        if (isAligned) {
          const byteOffset = pos >> 3;
          const b = buffer[byteOffset];
          for (let i = 0; i < STATUS_BITSET_ENTRIES.length; i++) {
            const e = STATUS_BITSET_ENTRIES[i];
            status[e.name] = (b & e.bitMask) !== 0;
          }
        } else {
          for (let i = 0; i < STATUS_BITSET_ENTRIES.length; i++) {
            const e = STATUS_BITSET_ENTRIES[i];
            const bitPos = pos + e.bitPos;
            status[e.name] = ((buffer[bitPos >> 3] >> (7 - (bitPos & 7))) & 1) === 1;
          }
        }
        out.status = status;
        out.command = command;
        out.commandName = (VALUE_COMMAND as DptEnumeration)[command] ?? "reserved";
        return;
      }
      case "group": {
        const pos = basePosition + field.bitOffset;
        const count = field.count;
        if (count === undefined) {
          out[field.name] = this.decodeFieldsCompiled(field.compiled, buffer, pos);
        } else {
          const arr = new Array<Record<string, unknown>>(count);
          const groupBits = field.bits;
          for (let index = 0; index < count; index++) {
            arr[index] = this.decodeFieldsCompiled(field.compiled, buffer, pos + index * groupBits);
          }
          out[field.name] = arr;
        }
        return;
      }
    }
  }

  private static decodeDpt9Raw(raw: number): number {
    const s = raw >> 15;
    const exponent = (raw >> 11) & 0x0f;
    let mantissa = raw & 0x07ff;
    if (s) {
      mantissa -= 2048;
    }
    return 0.01 * mantissa * (1 << exponent);
  }

  /**
   * Reads an unsigned integer, most significant bit first
   */
  private static readBits(buffer: Buffer, position: number, bits: number): number {
    if (bits === 1) {
      return (buffer[position >> 3] >> (7 - (position & 7))) & 1;
    }
    if ((position & 7) === 0) {
      const bytePos = position >> 3;
      if (bits === 8) return buffer[bytePos];
      if (bits === 16) return buffer.readUInt16BE(bytePos);
      if (bits === 24) return (buffer[bytePos] << 16) | (buffer[bytePos + 1] << 8) | buffer[bytePos + 2];
      if (bits === 32) return buffer.readUInt32BE(bytePos);
    }
    let value = 0;
    for (let i = position; i < position + bits; i++) {
      value = value * 2 + ((buffer[i >> 3] >> (7 - (i & 7))) & 1);
    }
    return value;
  }

  /**
   * Reads a text up to its terminating NUL, if it has one
   */
  private static readText(buffer: Buffer, encoding: "latin1" | "utf8") {
    const end = buffer.indexOf(0);
    return buffer.toString(encoding, 0, end === -1 ? buffer.length : end);
  }

  /**
   * Interpret the underlying data as boolean value
   * @returns
   */
  static asDpt1(buffer: Buffer) {
    // 0x3F = 0011 1111
    const data = 0x3f & buffer[0];
    return data != 0;
  }
  /**
   * Interprets DPT2 (B2) data and returns an object with fields:
   * - control (c): 0 or 1
   * - value (v): 0 or 1
   * - description: description based on the bit combination
   *
   * Data is located in the first octet (buffer[0]), and only the two least significant bits are taken into account.
   */
  static asDpt2(buffer: Buffer) {
    // Extraer los dos bits menos significativos del primer octeto.
    const raw = buffer[0] & 0x03;
    const c = (raw >> 1) & 0x01; // Bit de control
    const v = raw & 0x01; // Bit de valor

    let description = "";
    // Según la combinación de bits, asignamos una descripción:
    // - c = 0: sin control.
    //   - v = 0: DPT_Enable_Control (2.003)
    //   - v = 1: DPT_Ramp_Control (2.004)
    // - c = 1: con control.
    //   - v = 0: DPT_Alarm_Control (2.005)
    //   - v = 1: DPT_BinaryValue_Control (2.006)
    if (c === 0) {
      if (v === 0) {
        description = "No control (DPT_Enable_Control)";
      } else {
        description = "No control (DPT_Ramp_Control)";
      }
    } else {
      // c === 1
      if (v === 0) {
        description = "Control. Function value 0 (DPT_Alarm_Control)";
      } else {
        description = "Control. Function value 1 (DPT_BinaryValue_Control)";
      }
    }

    return {
      control: c,
      value: v,
      description: description,
    };
  }
  /**
   * Interprets DPT3007 (B1U3) data and returns an object with:
   * - control: 0 (Decrease) or 1 (Increase)
   * - stepCode: 3-bit value (0…7)
   * - action: action description (Decrease or Increase)
   * - description: "Break" if stepCode is 0 or step details with number of intervals
   *
   * Assumes data is in the first payload octet (buffer[0]).
   * Since the information is 4 bits, the lower nibble of the byte is taken.
   */
  static asDpt3007(buffer: Buffer) {
    // Extraemos el nibble inferior del byte en buffer[0].
    // El formato es: c StepCode, donde:
    // - c es el bit más significativo del nibble (bit 3) y
    // - StepCode son los 3 bits menos significativos (bits 0-2).
    const rawNibble = buffer[0] & 0x0f;
    const control = (rawNibble >> 3) & 0x01; // Extrae el bit c.
    const stepCode = rawNibble & 0x07; // Extrae los 3 bits de StepCode.
    // Determinar la acción según el bit de control.
    const action = control === 0 ? "Decrease" : "Increase";
    // Descripción basada en el valor de StepCode:
    // - Si StepCode es 0, se interpreta como "Break".
    // - Si StepCode es 1..7, se calcula el número de intervalos como 2^(stepCode - 1)
    let description = "";
    if (stepCode === 0) {
      description = "Break";
    } else {
      const intervals = 1 << (stepCode - 1);
      description = `StepCode ${stepCode} (Intervals: ${intervals})`;
    }
    return {
      control, // 0: Decrease, 1: Increase.
      stepCode, // Valor del StepCode (0...7).
      action, // Descripción breve: "Decrease" o "Increase".
      description, // Descripción completa: "Break" o detalle del step.
    };
  }
  /**
   * Interprets DPT3008 (DPT_Control_Blinds) data.
   * Assumes data is in the first octet of the payload.
   *
   * Format: 4 bit: B1U3
   * Fields:
   *  - c: 1 bit (0 = Up, 1 = Down)
   *  - stepCode: 3 bits
   *
   * Returns an object with:
   *  - control: 0 or 1
   *  - stepCode: numeric value from 0 to 7
   *  - description: descriptive text (e.g. "Move Up" or "Move Down")
   *  - intervals: If stepCode is not 0, calculated as 2^(stepCode - 1), or "Break indication" if 0.
   */
  static asDpt3008(buffer: Buffer) {
    const byte = buffer.readUInt8(0);
    // Extraer el nibble inferior (4 bits)
    const nibble = byte & 0x0f;
    // Extraer el bit de control (c) y el StepCode (3 bits)
    const control = (nibble >> 3) & 0x01; // Bit más significativo del nibble
    const stepCode = nibble & 0x07; // Los 3 bits menos significativos
    // Determinar la descripción y el número de intervalos
    const description = control === 0 ? "Move Up" : "Move Down";
    const intervals = stepCode === 0 ? "Break indication" : 1 << (stepCode - 1);
    return {
      control: control,
      stepCode: stepCode,
      description: description,
      intervals: intervals,
    };
  }
  /**
   * Interprets DPT4001 (DPT_Char_ASCII) data.
   * Assumes data is in the first octet of the payload.
   *
   * - Validates that MSB is 0 (value in range 0...127).
   * - Returns the corresponding ASCII character.
   */
  static asDpt4001(buffer: Buffer) {
    const value = buffer.readUInt8(0);
    // Validación: el MSB debe ser 0 para un carácter ASCII
    if (value & 0x80) {
      throw new Error(`Invalid value for DPT4001: ${value}. MSB must be 0.`);
    }

    return String.fromCharCode(value);
  }
  /**
   * Interprets DPT4002 (DPT_Char_8859_1) data.
   * Assumes data is in the first octet of the payload.
   *
   * - No restriction on MSB (value in range 0...255).
   * - Returns the corresponding ISO-8859-1 character.
   */
  static asDpt4002(buffer: Buffer) {
    const value = buffer.readUInt8(0);
    return String.fromCharCode(value);
  }

  /**
   * Interpret the underlying data as 1 Byte unsigned value
   * @returns
   */
  static asDpt5(buffer: Buffer) {
    return buffer.readUInt8(0);
  }
  static asDpt5001(buffer: Buffer) {
    return this.toPercentage(this.asDpt5(buffer));
  }
  static asDpt5002(buffer: Buffer) {
    return this.toAngle(this.asDpt5(buffer));
  }
  /** DPT 5.003: DPT_Angle */
  static asDpt5003(buffer: Buffer) {
    return this.toAngle(this.asDpt5(buffer));
  }
  /**
   * DPT 5.004: DPT_Percent_U8
   * Percentage with a resolution of 1 %: from 0 to 255 %.
   */
  static asDpt5004(buffer: Buffer) {
    return {
      value: this.asDpt5(buffer),
      unit: "%",
    };
  }
  /**
   * DPT 5.006: DPT_Tariff
   * 0 means that there is no tariff available. 255 is reserved and the message has to be ignored, so it throws.
   */
  static asDpt5006(buffer: Buffer) {
    const tariff = this.asDpt5(buffer);
    if (tariff === 255) throw new Error("DPT 5.006: Reserved value 255, the message has to be ignored");
    return tariff;
  }
  /** DPT 5.010: DPT_Value_1_Ucount */
  static asDpt5010(buffer: Buffer) {
    return {
      value: this.asDpt5(buffer),
      unit: "counter pulses",
    };
  }
  static asDpt6(buffer: Buffer) {
    return buffer.readInt8(0);
  }
  static asDpt6001(buffer: Buffer) {
    return {
      value: this.asDpt6(buffer),
      unit: "%",
    };
  }
  static asDpt6010(buffer: Buffer) {
    return {
      value: this.asDpt6(buffer),
      unit: "counter pulses",
    };
  }
  static asDpt6020(buffer: Buffer) {
    const byte = buffer.readUInt8(0);
    // Extraer los primeros 5 bits (estado) de la primera posición
    const status = byte >> 3; // Desplazamos 3 bits a la derecha para obtener los primeros 5 bits
    // Extraer los últimos 3 bits (modo) de la primera posición
    const mode = byte & 0b111; // Usamos una máscara para obtener los últimos 3 bits
    // Asignar el modo (1: Modo 0, 2: Modo 1, 3: Modo 2)
    let modeText = "";
    switch (mode) {
      case 0b001:
        modeText = "Modo 0 activo";
        break;
      case 0b010:
        modeText = "Modo 1 activo";
        break;
      case 0b100:
        modeText = "Modo 2 activo";
        break;
      default:
        modeText = "Modo desconocido";
    }
    // Devolver los resultados como un objeto con estado y modo
    return {
      status: status === 1 ? "Activo" : "Inactivo", // Si el bit de estado es 1, es activo
      mode: modeText,
    };
  }
  static asDpt7(buffer: Buffer) {
    if (buffer.length === 1) {
      return buffer.readUInt8(0);
    } else {
      return buffer.readUInt16BE(0);
    }
  }
  static asDpt7001(buffer: Buffer) {
    const value = this.asDpt7(buffer);
    return {
      value,
      unit: "pulses",
    };
  }
  static asDpt7002(buffer: Buffer) {
    const value = this.asDpt7(buffer);
    return {
      value,
      unit: "ms",
    };
  }
  static asDpt7003(buffer: Buffer) {
    const value = this.asDpt7(buffer) / 100;
    return {
      value,
      unit: "s",
    };
  }
  static asDpt7004(buffer: Buffer) {
    const value = this.asDpt7(buffer) / 10;
    return {
      value,
      unit: "s",
    };
  }
  static asDpt7005(buffer: Buffer) {
    const value = this.asDpt7(buffer);
    return {
      value,
      unit: "s",
    };
  }
  static asDpt7006(buffer: Buffer) {
    const value = this.asDpt7(buffer);
    return {
      value,
      unit: "min",
    };
  }
  static asDpt7007(buffer: Buffer) {
    const value = this.asDpt7(buffer);
    return {
      value,
      unit: "h",
    };
  }
  static asDpt7011(buffer: Buffer) {
    const value = this.asDpt7(buffer);
    return {
      value,
      unit: "mm",
    };
  }
  static asDpt7012(buffer: Buffer) {
    const value = this.asDpt7(buffer);
    if (value === 0) {
      return {
        value,
        unit: "mA",
        status: "No bus power supply functionality available",
      };
    } else {
      return {
        value,
        unit: "mA",
        status: "",
      };
    }
  }
  static asDpt7013(buffer: Buffer) {
    const value = this.asDpt7(buffer);
    return {
      value,
      unit: "lux",
    };
  }
  /** DPT 7.600: DPT_Absolute_Colour_Temperature */
  static asDpt7600(buffer: Buffer) {
    return {
      value: this.asDpt7(buffer),
      unit: "K",
    };
  }
  static asDpt8(buffer: Buffer) {
    return buffer.readInt16BE(0);
  }
  /** DPT 8.001: DPT_Value_2_Count */
  static asDpt8001(buffer: Buffer) {
    return {
      value: this.asDpt8(buffer),
      unit: "pulses",
    };
  }
  /** DPT 8.002: DPT_DeltaTimeMsec */
  static asDpt8002(buffer: Buffer) {
    return {
      value: this.asDpt8(buffer),
      unit: "ms",
    };
  }
  /** DPT 8.003: DPT_DeltaTime10MSec */
  static asDpt8003(buffer: Buffer) {
    return {
      value: this.asDpt8(buffer) / 100,
      unit: "s",
    };
  }
  /** DPT 8.004: DPT_DeltaTime100MSec */
  static asDpt8004(buffer: Buffer) {
    return {
      value: this.asDpt8(buffer) / 10,
      unit: "s",
    };
  }
  /** DPT 8.005: DPT_DeltaTimeSec */
  static asDpt8005(buffer: Buffer) {
    return {
      value: this.asDpt8(buffer),
      unit: "s",
    };
  }
  /** DPT 8.006: DPT_DeltaTimeMin */
  static asDpt8006(buffer: Buffer) {
    return {
      value: this.asDpt8(buffer),
      unit: "min",
    };
  }
  /** DPT 8.007: DPT_DeltaTimeHrs */
  static asDpt8007(buffer: Buffer) {
    return {
      value: this.asDpt8(buffer),
      unit: "h",
    };
  }
  /**
   * DPT 8.010: DPT_Percent_V16
   * If the encoded value is 0x7FFF, it is considered invalid.
   */
  static asDpt8010(buffer: Buffer) {
    const raw = this.asDpt8(buffer);
    if (raw === 0x7fff) {
      throw new Error("DPT 8.010: Invalid data (0x7FFF encountered)");
    }
    return {
      value: raw / 100,
      unit: "%",
    };
  }
  /** DPT 8.011: DPT_Rotation_Angle */
  static asDpt8011(buffer: Buffer) {
    return {
      value: this.asDpt8(buffer),
      unit: "°",
    };
  }
  /** DPT 8.012: DPT_Length_m */
  static asDpt8012(buffer: Buffer) {
    return {
      value: this.asDpt8(buffer),
      unit: "m",
    };
  }

  /**
   * Decodes a DPT9 (2-octet) value according to the KNX specification:
   *   FloatValue = 0.01 * M * 2^(E)
   *   S (1 bit) = Mantissa sign
   *   E (4 bits) = [0…15]
   *   M (11 bits) = Mantissa
   * If the encoded value is 0x7FFF, it is considered invalid.
   *
   * @returns Floating-point value.
   */
  static asDpt9(buffer: Buffer): number {
    const raw = buffer.readUInt16BE(0);

    // Si el valor es 0x7FFF, se considera dato inválido.
    if (raw === 0x7fff) {
      throw new Error("DPT9: Invalid data (0x7FFF encountered)");
    }

    // Calcular el valor real:
    return this.decodeDpt9Raw(raw);
  }

  /**
   * Interprets DPT 10001 (Time of Day) data.
   * Assumes payload contains 3 octets encoded as:
   *
   * Octet 1: NNNUUUUU -> 3 bits for Day and 5 bits for Hour.
   * Octet 2: rrUUUUUU -> 6 bits for Minutes (two reserved bits).
   * Octet 3: rrUUUUUU -> 6 bits for Seconds (two reserved bits).
   *
   * Returns an object with:
   *   - day: day number (0 = no day, 1 = Monday, …, 7 = Sunday)
   *   - dayName: day name (or "No day")
   *   - hour: hour (0...23)
   *   - minutes: minutes (0...59)
   *   - seconds: seconds (0...59)
   */
  static asDpt10001(buffer: Buffer) {
    if (buffer.length < 3) {
      throw new Error("Not enough data for DPT10001");
    }
    // Octeto 1: Día y Hora
    const byte0 = buffer.readUInt8(0);
    const day = (byte0 >> 5) & 0x07; // Extrae los 3 bits superiores
    const hour = byte0 & 0x1f; // Extrae los 5 bits inferiores
    // Octeto 2: Minutos (6 bits)
    const byte1 = buffer.readUInt8(1);
    const minutes = byte1 & 0x3f; // Máscara 0011 1111
    // Octeto 3: Segundos (6 bits)
    const byte2 = buffer.readUInt8(2);
    const seconds = byte2 & 0x3f; // Máscara 0011 1111
    return {
      day: day,
      dayName: DAY_NAMES[day] || "Unknown",
      hour: hour,
      minutes: minutes,
      seconds: seconds,
    };
  }
  /**
   * Interprets DPT 11001 (Date) data.
   * Assumes payload contains 3 octets encoded as:
   *
   * Octet 1: r3U5 => Day: 5 bits (bits [4:0])
   * Octet 2: r4U4 => Month: 4 bits (bits [3:0])
   * Octet 3: r1U7 => Year: 7 bits (bits [6:0])
   *
   * Year interpretation:
   *   - If value >= 90: year = 1900 + value (20th century)
   *   - If value < 90:  year = 2000 + value (21st century)
   *
   * Returns an object with day, month, year fields and a formatted date string.
   */
  static asDpt11001(buffer: Buffer) {
    if (buffer.length < 3) {
      throw new Error("Not enough data for DPT11001");
    }
    // Octeto 1: Extraer el día (los 5 bits menos significativos)
    const byte0 = buffer.readUInt8(0);
    const day = byte0 & 0x1f; // 0x1F equivale a 0001 1111
    // Octeto 2: Extraer el mes (los 4 bits menos significativos)
    const byte1 = buffer.readUInt8(1);
    const month = byte1 & 0x0f; // 0x0F equivale a 0000 1111
    // Octeto 3: Extraer el año (los 7 bits menos significativos)
    const byte2 = buffer.readUInt8(2);
    const rawYear = byte2 & 0x7f; // 0x7F equivale a 0111 1111
    // Interpretar el siglo:
    // Si rawYear >= 90 => 1900 + rawYear (siglo XX: 1990-1999)
    // Si rawYear < 90  => 2000 + rawYear (siglo XXI: 2000-2089)
    const century = rawYear >= 90 ? 1900 : 2000;
    const year = century + rawYear;
    return {
      day,
      month,
      year,
      // Formateamos la fecha en formato DD/MM/YYYY
      dateString: `${day.toString().padStart(2, "0")}/${month.toString().padStart(2, "0")}/${year}`,
    };
  }
  /**
   * Interpret the underlying data as 4 byte unsigned integer
   */
  static asDpt12(buffer: Buffer) {
    return buffer.readUInt32BE(0);
  }
  /**
   * Interprets DPT 12.001 (4-Octet Unsigned Value for counter pulses).
   * Assumes payload contains 4 octets.
   *
   * @returns An object with the unsigned value and unit ("pulses").
   */
  static asDpt12001(buffer: Buffer) {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT 12.001");
    }
    const value = buffer.readUInt32BE(0);
    return {
      value,
      unit: "pulses",
    };
  }
  /**
   * Interprets LongTimePeriod DPTs (12.100, 12.101, 12.102) for operating hours.
   * Assumes payload contains 4 octets.
   *
   * @param variant Can be:
   *   - "sec" for DPT_LongTimePeriod_Sec (12.100, seconds),
   *   - "min" for DPT_LongTimePeriod_Min (12.101, minutes),
   *   - "hrs" for DPT_LongTimePeriod_Hrs (12.102, hours).
   *   Defaults to "sec".
   *
   * @returns An object with the unsigned value and selected unit.
   */
  static asDpt12002(buffer: Buffer, variant: "sec" | "min" | "hrs" = "sec") {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT LongTimePeriod");
    }
    const value = buffer.readUInt32BE(0);
    let unit: string;
    switch (variant) {
      case "sec":
        unit = "s";
        break;
      case "min":
        unit = "min";
        break;
      case "hrs":
        unit = "h";
        break;
    }
    return {
      value,
      unit,
    };
  }
  /** DPT 12.100: DPT_LongTimePeriod_Sec */
  static asDpt12100(buffer: Buffer) {
    return this.asDpt12002(buffer, "sec");
  }
  /** DPT 12.101: DPT_LongTimePeriod_Min */
  static asDpt12101(buffer: Buffer) {
    return this.asDpt12002(buffer, "min");
  }
  /** DPT 12.102: DPT_LongTimePeriod_Hrs */
  static asDpt12102(buffer: Buffer) {
    return this.asDpt12002(buffer, "hrs");
  }
  /** DPT 12.1200: DPT_VolumeLiquid_Litre */
  static asDpt121200(buffer: Buffer) {
    return {
      value: this.asDpt12(buffer),
      unit: "l",
    };
  }
  /** DPT 12.1201: DPT_Volume_m3 */
  static asDpt121201(buffer: Buffer) {
    return {
      value: this.asDpt12(buffer),
      unit: "m³",
    };
  }
  /**
   * Interpret the underlying data as 4 byte signed integer
   * @returns
   */
  static asDpt13(buffer: Buffer) {
    return buffer.readInt32BE(0);
  }
  /**
   * DPT 13.001: DPT_Value_4_Count
   * Interprets a pulse counter (4-octet signed value).
   */
  static asDpt13001(buffer: Buffer) {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT 13.001");
    }
    const value = buffer.readInt32BE(0);
    return {
      value,
      unit: "pulses",
    };
  }
  /**
   * DPT 13.002: DPT_FlowRate_m3/h
   * Interprets flow rate in m³/h (4-octet signed value) with high resolution.
   */
  static asDpt13002(buffer: Buffer) {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT 13.002");
    }
    const rawValue = buffer.readInt32BE(0);
    const value = rawValue * 0.0001;
    return {
      value,
      unit: "m³/h",
    };
  }
  /**
   * DPT 13.010: DPT_ActiveEnergy
   * Interprets active energy in Wh.
   */
  static asDpt13010(buffer: Buffer) {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT 13.010");
    }
    const value = buffer.readInt32BE(0);
    return {
      value,
      unit: "Wh",
    };
  }
  /**
   * DPT 13.011: DPT_ApparantEnergy
   * Interprets apparent energy in VAh.
   */
  static asDpt13011(buffer: Buffer) {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT 13.011");
    }
    const value = buffer.readInt32BE(0);
    return {
      value,
      unit: "VAh",
    };
  }
  /**
   * DPT 13.012: DPT_ReactiveEnergy
   * Interprets reactive energy in VARh.
   */
  static asDpt13012(buffer: Buffer) {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT 13.012");
    }
    const value = buffer.readInt32BE(0);
    return {
      value,
      unit: "VARh",
    };
  }
  /**
   * DPT 13.013: DPT_ActiveEnergy_kWh
   * Interprets active energy in kWh.
   */
  static asDpt13013(buffer: Buffer) {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT 13.013");
    }
    const value = buffer.readInt32BE(0);
    return {
      value,
      unit: "kWh",
    };
  }
  /**
   * DPT 13.014: DPT_ApparantEnergy_kVAh
   * Interprets apparent energy in kVAh.
   */
  static asDpt13014(buffer: Buffer) {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT 13.014");
    }
    const value = buffer.readInt32BE(0);
    return {
      value,
      unit: "kVAh",
    };
  }
  /**
   * DPT 13.015: DPT_ReactiveEnergy_kVARh
   * Interprets reactive energy in kVARh.
   */
  static asDpt13015(buffer: Buffer) {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT 13.015");
    }
    const value = buffer.readInt32BE(0);
    return {
      value,
      unit: "kVARh",
    };
  }
  /**
   * DPT 13.016: DPT_ActiveEnergy_MWh
   * Interprets active energy in MWh.
   */
  static asDpt13016(buffer: Buffer) {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT 13.016");
    }
    const value = buffer.readInt32BE(0);
    return {
      value,
      unit: "MWh",
    };
  }
  /**
   * DPT 13.100: DPT_LongDeltaTimeSec
   * Interprets a time period in seconds.
   */
  static asDpt13100(buffer: Buffer) {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT 13.100");
    }
    const value = buffer.readInt32BE(0);
    return {
      value,
      unit: "s",
    };
  }
  /** DPT 13.1200: DPT_DeltaVolumeLiquid_Litre */
  static asDpt131200(buffer: Buffer) {
    return {
      value: this.asDpt13(buffer),
      unit: "l",
    };
  }
  /** DPT 13.1201: DPT_DeltaVolume_m3 */
  static asDpt131201(buffer: Buffer) {
    return {
      value: this.asDpt13(buffer),
      unit: "m³",
    };
  }

  /**
   * Interpret the underlying data as 4 byte floating point number
   */
  static asDpt14(buffer: Buffer) {
    return buffer.readFloatBE(0);
  }
  /**
   * DPT 15.000: DPT_Access_Data
   * Decodes a 4-byte value with access data.
   */
  static asDpt15000(buffer: Buffer) {
    if (buffer.length < 4) {
      throw new Error("Not enough data for DPT 15.000 (Access Data).");
    }
    // Octetos 4 a 2 (MSB primero): dos dígitos BCD por octeto, de D6 a D1
    const b0 = buffer.readUInt8(0);
    const b1 = buffer.readUInt8(1);
    const b2 = buffer.readUInt8(2);
    // Octeto 1 (LSB): E, P, D, C en los 4 bits altos e índice en los 4 bajos
    const status = buffer.readUInt8(3);
    return {
      accessCode: `${b0 >> 4}${b0 & 0x0f}${b1 >> 4}${b1 & 0x0f}${b2 >> 4}${b2 & 0x0f}`,
      error: (status & 0x80) !== 0,
      permission: (status & 0x40) !== 0,
      readDirection: (status & 0x20) !== 0,
      encryption: (status & 0x10) !== 0,
      index: status & 0x0f,
    };
  }
  /**
   * DPT 16.000 / 16.001: DPT_String
   * Decodes a 14-byte string in ASCII or ISO-8859-1.
   */
  static asDpt16(buffer: Buffer) {
    if (buffer.length > 14) {
      throw new Error("Data too large for DPT 16 (String).");
    }
    const end = buffer.indexOf(0);
    return buffer.toString("latin1", 0, end === -1 ? buffer.length : end);
  }
  /**
   * Decodes a 14-byte buffer in hexadecimal format (DPT 16.002).
   * (Unofficial in the KNX DataPointType specification version 02.02.01)
   */
  static asDpt16002(buffer: Buffer) {
    if (buffer.length > 14) {
      throw new Error("Data too large for DPT 16.002 (14 bytes expected).");
    }
    const nul = buffer.indexOf(0);
    const end = nul === -1 ? buffer.length : nul;
    const hexString = end === 0 ? "" : buffer.toString("hex", 0, end).toUpperCase();
    const decimalValue = hexString ? BigInt("0x" + hexString) : 0n;
    return { hex: hexString, decimal: decimalValue.toString() };
  }
  /**
   * DPT 17.001: DPT_SceneNumber
   * Scene from 0 to 63 (ETS and the push buttons show it as 1 to 64).
   */
  static asDpt17001(buffer: Buffer) {
    return buffer.readUInt8(0) & 0x3f;
  }
  /** DPT 18.001: DPT_SceneControl */
  static asDpt18001(buffer: Buffer): DecodedDpt<DPT18001> {
    return this.decodeLayout(18001, buffer);
  }
  /** DPT 19.001: DPT_DateTime */
  static asDpt19001(buffer: Buffer): DecodedDpt<DPT19001> {
    return this.decodeLayout(19001, buffer);
  }
  static asDpt20(buffer: Buffer) {
    return buffer.readUInt8(0);
  }
  static asDpt20001(buffer: Buffer): DecodedEnumeration<20001> {
    return this.decodeOwnEnumeration(20001, buffer);
  }
  static asDpt20002(buffer: Buffer): DecodedEnumeration<20002> {
    return this.decodeOwnEnumeration(20002, buffer);
  }
  static asDpt20003(buffer: Buffer): DecodedEnumeration<20003> {
    return this.decodeOwnEnumeration(20003, buffer);
  }
  static asDpt20004(buffer: Buffer): DecodedEnumeration<20004> {
    return this.decodeOwnEnumeration(20004, buffer);
  }
  static asDpt20005(buffer: Buffer): DecodedEnumeration<20005> {
    return this.decodeOwnEnumeration(20005, buffer);
  }
  static asDpt20006(buffer: Buffer): DecodedEnumeration<20006> {
    return this.decodeOwnEnumeration(20006, buffer);
  }
  static asDpt20007(buffer: Buffer): DecodedEnumeration<20007> {
    return this.decodeOwnEnumeration(20007, buffer);
  }
  static asDpt20008(buffer: Buffer): DecodedEnumeration<20008> {
    return this.decodeOwnEnumeration(20008, buffer);
  }
  static asDpt20011(buffer: Buffer): DecodedEnumeration<20011> {
    return this.decodeOwnEnumeration(20011, buffer);
  }
  static asDpt20012(buffer: Buffer): DecodedEnumeration<20012> {
    return this.decodeOwnEnumeration(20012, buffer);
  }
  static asDpt20013(buffer: Buffer): DecodedEnumeration<20013> {
    return this.decodeOwnEnumeration(20013, buffer);
  }
  static asDpt20014(buffer: Buffer): DecodedEnumeration<20014> {
    return this.decodeOwnEnumeration(20014, buffer);
  }
  static asDpt20017(buffer: Buffer): DecodedEnumeration<20017> {
    return this.decodeOwnEnumeration(20017, buffer);
  }
  static asDpt20020(buffer: Buffer): DecodedEnumeration<20020> {
    return this.decodeOwnEnumeration(20020, buffer);
  }
  static asDpt20021(buffer: Buffer): DecodedEnumeration<20021> {
    return this.decodeOwnEnumeration(20021, buffer);
  }
  static asDpt20022(buffer: Buffer): DecodedEnumeration<20022> {
    return this.decodeOwnEnumeration(20022, buffer);
  }
  /** DPT 20.100: DPT_FuelType */
  static asDpt20100(buffer: Buffer): DecodedEnumeration<20100> {
    return this.decodeEnumeration(20100, buffer);
  }
  /** DPT 20.101: DPT_BurnerType */
  static asDpt20101(buffer: Buffer): DecodedEnumeration<20101> {
    return this.decodeEnumeration(20101, buffer);
  }
  /** DPT 20.102: DPT_HVACMode */
  static asDpt20102(buffer: Buffer): DecodedEnumeration<20102> {
    return this.decodeEnumeration(20102, buffer);
  }
  /** DPT 20.103: DPT_DHWMode */
  static asDpt20103(buffer: Buffer): DecodedEnumeration<20103> {
    return this.decodeEnumeration(20103, buffer);
  }
  /** DPT 20.104: DPT_LoadPriority */
  static asDpt20104(buffer: Buffer): DecodedEnumeration<20104> {
    return this.decodeEnumeration(20104, buffer);
  }
  /** DPT 20.105: DPT_HVACContrMode */
  static asDpt20105(buffer: Buffer): DecodedEnumeration<20105> {
    return this.decodeEnumeration(20105, buffer);
  }
  /** DPT 20.106: DPT_HVACEmergMode */
  static asDpt20106(buffer: Buffer): DecodedEnumeration<20106> {
    return this.decodeEnumeration(20106, buffer);
  }
  /** DPT 20.107: DPT_ChangeoverMode */
  static asDpt20107(buffer: Buffer): DecodedEnumeration<20107> {
    return this.decodeEnumeration(20107, buffer);
  }
  /** DPT 20.108: DPT_ValveMode */
  static asDpt20108(buffer: Buffer): DecodedEnumeration<20108> {
    return this.decodeEnumeration(20108, buffer);
  }
  /** DPT 20.109: DPT_DamperMode */
  static asDpt20109(buffer: Buffer): DecodedEnumeration<20109> {
    return this.decodeEnumeration(20109, buffer);
  }
  /** DPT 20.110: DPT_HeaterMode */
  static asDpt20110(buffer: Buffer): DecodedEnumeration<20110> {
    return this.decodeEnumeration(20110, buffer);
  }
  /** DPT 20.111: DPT_FanMode */
  static asDpt20111(buffer: Buffer): DecodedEnumeration<20111> {
    return this.decodeEnumeration(20111, buffer);
  }
  /** DPT 20.112: DPT_MasterSlaveMode */
  static asDpt20112(buffer: Buffer): DecodedEnumeration<20112> {
    return this.decodeEnumeration(20112, buffer);
  }
  /** DPT 20.113: DPT_StatusRoomSetp */
  static asDpt20113(buffer: Buffer): DecodedEnumeration<20113> {
    return this.decodeEnumeration(20113, buffer);
  }
  /** DPT 20.114: DPT_Metering_DeviceType */
  static asDpt20114(buffer: Buffer): DecodedEnumeration<20114> {
    return this.decodeEnumeration(20114, buffer);
  }
  /** DPT 20.115: DPT_HumDehumMode */
  static asDpt20115(buffer: Buffer): DecodedEnumeration<20115> {
    return this.decodeEnumeration(20115, buffer);
  }
  /** DPT 20.120: DPT_ADAType */
  static asDpt20120(buffer: Buffer): DecodedEnumeration<20120> {
    return this.decodeEnumeration(20120, buffer);
  }
  /** DPT 20.121: DPT_BackupMode */
  static asDpt20121(buffer: Buffer): DecodedEnumeration<20121> {
    return this.decodeEnumeration(20121, buffer);
  }
  /** DPT 20.122: DPT_StartSynchronization */
  static asDpt20122(buffer: Buffer): DecodedEnumeration<20122> {
    return this.decodeEnumeration(20122, buffer);
  }
  /** DPT 20.600: DPT_Behaviour_Lock_Unlock */
  static asDpt20600(buffer: Buffer): DecodedEnumeration<20600> {
    return this.decodeEnumeration(20600, buffer);
  }
  /** DPT 20.601: DPT_Behaviour_Bus_Power_Up_Down */
  static asDpt20601(buffer: Buffer): DecodedEnumeration<20601> {
    return this.decodeEnumeration(20601, buffer);
  }
  /** DPT 20.602: DPT_DALI_Fade_Time */
  static asDpt20602(buffer: Buffer): DecodedEnumeration<20602> {
    return this.decodeEnumeration(20602, buffer);
  }
  /** DPT 20.603: DPT_BlinkingMode */
  static asDpt20603(buffer: Buffer): DecodedEnumeration<20603> {
    return this.decodeEnumeration(20603, buffer);
  }
  /** DPT 20.604: DPT_LightControlMode */
  static asDpt20604(buffer: Buffer): DecodedEnumeration<20604> {
    return this.decodeEnumeration(20604, buffer);
  }
  /** DPT 20.605: DPT_SwitchPBModel */
  static asDpt20605(buffer: Buffer): DecodedEnumeration<20605> {
    return this.decodeEnumeration(20605, buffer);
  }
  /** DPT 20.606: DPT_PBAction */
  static asDpt20606(buffer: Buffer): DecodedEnumeration<20606> {
    return this.decodeEnumeration(20606, buffer);
  }
  /** DPT 20.607: DPT_DimmPBModel */
  static asDpt20607(buffer: Buffer): DecodedEnumeration<20607> {
    return this.decodeEnumeration(20607, buffer);
  }
  /** DPT 20.608: DPT_SwitchOnMode */
  static asDpt20608(buffer: Buffer): DecodedEnumeration<20608> {
    return this.decodeEnumeration(20608, buffer);
  }
  /** DPT 20.609: DPT_LoadTypeSet */
  static asDpt20609(buffer: Buffer): DecodedEnumeration<20609> {
    return this.decodeEnumeration(20609, buffer);
  }
  /** DPT 20.610: DPT_LoadTypeDetected */
  static asDpt20610(buffer: Buffer): DecodedEnumeration<20610> {
    return this.decodeEnumeration(20610, buffer);
  }
  /** DPT 20.611: DPT_Converter_Test_Control */
  static asDpt20611(buffer: Buffer): DecodedEnumeration<20611> {
    return this.decodeEnumeration(20611, buffer);
  }
  /** DPT 20.612: DPT_Converter_Control */
  static asDpt20612(buffer: Buffer): DecodedEnumeration<20612> {
    return this.decodeEnumeration(20612, buffer);
  }
  /** DPT 20.613: DPT_Converter_Data_Request */
  static asDpt20613(buffer: Buffer): DecodedEnumeration<20613> {
    return this.decodeEnumeration(20613, buffer);
  }
  /** DPT 20.801: DPT_SABExceptBehaviour */
  static asDpt20801(buffer: Buffer): DecodedEnumeration<20801> {
    return this.decodeEnumeration(20801, buffer);
  }
  /** DPT 20.802: DPT_SABBehaviour_Lock_Unlock */
  static asDpt20802(buffer: Buffer): DecodedEnumeration<20802> {
    return this.decodeEnumeration(20802, buffer);
  }
  /** DPT 20.803: DPT_SSSBMode */
  static asDpt20803(buffer: Buffer): DecodedEnumeration<20803> {
    return this.decodeEnumeration(20803, buffer);
  }
  /** DPT 20.804: DPT_BlindsControlMode */
  static asDpt20804(buffer: Buffer): DecodedEnumeration<20804> {
    return this.decodeEnumeration(20804, buffer);
  }
  /** DPT 20.1000: DPT_CommMode */
  static asDpt201000(buffer: Buffer): DecodedEnumeration<201000> {
    return this.decodeEnumeration(201000, buffer);
  }
  /** DPT 20.1001: DPT_AddInfoTypes */
  static asDpt201001(buffer: Buffer): DecodedEnumeration<201001> {
    return this.decodeEnumeration(201001, buffer);
  }
  /** DPT 20.1002: DPT_RF_ModeSelect */
  static asDpt201002(buffer: Buffer): DecodedEnumeration<201002> {
    return this.decodeEnumeration(201002, buffer);
  }
  /** DPT 20.1003: DPT_RF_FilterSelect */
  static asDpt201003(buffer: Buffer): DecodedEnumeration<201003> {
    return this.decodeEnumeration(201003, buffer);
  }
  /** DPT 20.1004: DPT_Medium */
  static asDpt201004(buffer: Buffer): DecodedEnumeration<201004> {
    return this.decodeEnumeration(201004, buffer);
  }
  /** DPT 20.1005: DPT_PB_Function */
  static asDpt201005(buffer: Buffer): DecodedEnumeration<201005> {
    return this.decodeEnumeration(201005, buffer);
  }
  /** DPT 20.1200: DPT_MBus_BreakerValve_State */
  static asDpt201200(buffer: Buffer): DecodedEnumeration<201200> {
    return this.decodeEnumeration(201200, buffer);
  }
  /** DPT 20.1202: DPT_Gas_Measurement_Condition */
  static asDpt201202(buffer: Buffer): DecodedEnumeration<201202> {
    return this.decodeEnumeration(201202, buffer);
  }
  /** DPT 20.1203: DPT_Breaker_Status */
  static asDpt201203(buffer: Buffer): DecodedEnumeration<201203> {
    return this.decodeEnumeration(201203, buffer);
  }
  /** DPT 20.1204: DPT_Euridis_Communication_Interface_Status */
  static asDpt201204(buffer: Buffer): DecodedEnumeration<201204> {
    return this.decodeEnumeration(201204, buffer);
  }
  /** DPT 20.1205: DPT_PLC_Status */
  static asDpt201205(buffer: Buffer): DecodedEnumeration<201205> {
    return this.decodeEnumeration(201205, buffer);
  }
  /** DPT 20.1206: DPT_Peak_Event_Notice */
  static asDpt201206(buffer: Buffer): DecodedEnumeration<201206> {
    return this.decodeEnumeration(201206, buffer);
  }
  /** DPT 20.1207: DPT_Peak_Event */
  static asDpt201207(buffer: Buffer): DecodedEnumeration<201207> {
    return this.decodeEnumeration(201207, buffer);
  }
  /** DPT 20.1208: DPT_TIC_Type */
  static asDpt201208(buffer: Buffer): DecodedEnumeration<201208> {
    return this.decodeEnumeration(201208, buffer);
  }
  /** DPT 20.1209: DPT_Type_TIC_Channel */
  static asDpt201209(buffer: Buffer): DecodedEnumeration<201209> {
    return this.decodeEnumeration(201209, buffer);
  }
  /** DPT 21.001: DPT_StatusGen */
  static asDpt21001(buffer: Buffer): DecodedDpt<DPT21001> {
    return this.decodeLayout(21001, buffer);
  }
  /** DPT 21.002: DPT_Device_Control */
  static asDpt21002(buffer: Buffer): DecodedDpt<DPT21002> {
    return this.decodeLayout(21002, buffer);
  }
  /** DPT 21.100: DPT_ForceSign */
  static asDpt21100(buffer: Buffer): DecodedDpt<DPT21100> {
    return this.decodeLayout(21100, buffer);
  }
  /** DPT 21.101: DPT_ForceSignCool */
  static asDpt21101(buffer: Buffer): DecodedDpt<DPT21101> {
    return this.decodeLayout(21101, buffer);
  }
  /** DPT 21.102: DPT_StatusRHC */
  static asDpt21102(buffer: Buffer): DecodedDpt<DPT21102> {
    return this.decodeLayout(21102, buffer);
  }
  /** DPT 21.103: DPT_StatusSDHWC */
  static asDpt21103(buffer: Buffer): DecodedDpt<DPT21103> {
    return this.decodeLayout(21103, buffer);
  }
  /** DPT 21.104: DPT_FuelTypeSet */
  static asDpt21104(buffer: Buffer): DecodedDpt<DPT21104> {
    return this.decodeLayout(21104, buffer);
  }
  /** DPT 21.105: DPT_StatusRCC */
  static asDpt21105(buffer: Buffer): DecodedDpt<DPT21105> {
    return this.decodeLayout(21105, buffer);
  }
  /** DPT 21.106: DPT_StatusAHU */
  static asDpt21106(buffer: Buffer): DecodedDpt<DPT21106> {
    return this.decodeLayout(21106, buffer);
  }
  /** DPT 21.601: DPT_LightActuatorErrorInfo */
  static asDpt21601(buffer: Buffer): DecodedDpt<DPT21601> {
    return this.decodeLayout(21601, buffer);
  }
  /** DPT 21.1000: DPT_RF_ModeInfo */
  static asDpt211000(buffer: Buffer): DecodedDpt<DPT211000> {
    return this.decodeLayout(211000, buffer);
  }
  /** DPT 21.1001: DPT_RF_FilterInfo */
  static asDpt211001(buffer: Buffer): DecodedDpt<DPT211001> {
    return this.decodeLayout(211001, buffer);
  }
  /** DPT 21.1002: DPT_Security_Report */
  static asDpt211002(buffer: Buffer): DecodedDpt<DPT211002> {
    return this.decodeLayout(211002, buffer);
  }
  /** DPT 21.1010: DPT_Channel_Activation_8 */
  static asDpt211010(buffer: Buffer): DecodedDpt<DPTChannelActivation> {
    return this.decodeLayout(211010, buffer);
  }
  /** DPT 21.1200: DPT_VirtualDryContact */
  static asDpt211200(buffer: Buffer): DecodedDpt<DPT211200> {
    return this.decodeLayout(211200, buffer);
  }
  /** DPT 21.1201: DPT_Phases_Status */
  static asDpt211201(buffer: Buffer): DecodedDpt<DPT211201> {
    return this.decodeLayout(211201, buffer);
  }
  /** DPT 22.100: DPT_StatusDHWC */
  static asDpt22100(buffer: Buffer): DecodedDpt<DPT22100> {
    return this.decodeLayout(22100, buffer);
  }
  /** DPT 22.101: DPT_StatusRHCC */
  static asDpt22101(buffer: Buffer): DecodedDpt<DPT22101> {
    return this.decodeLayout(22101, buffer);
  }
  /** DPT 22.1000: DPT_Media */
  static asDpt221000(buffer: Buffer): DecodedDpt<DPT221000> {
    return this.decodeLayout(221000, buffer);
  }
  /** DPT 22.1010: DPT_Channel_Activation_16 */
  static asDpt221010(buffer: Buffer): DecodedDpt<DPTChannelActivation> {
    return this.decodeLayout(221010, buffer);
  }
  /** DPT 23.001: DPT_OnOff_Action */
  static asDpt23001(buffer: Buffer): DecodedEnumeration<23001> {
    return this.decodeEnumeration(23001, buffer);
  }
  /** DPT 23.002: DPT_Alarm_Reaction */
  static asDpt23002(buffer: Buffer): DecodedEnumeration<23002> {
    return this.decodeEnumeration(23002, buffer);
  }
  /** DPT 23.003: DPT_UpDown_Action */
  static asDpt23003(buffer: Buffer): DecodedEnumeration<23003> {
    return this.decodeEnumeration(23003, buffer);
  }
  /** DPT 23.102: DPT_HVAC_PB_Action */
  static asDpt23102(buffer: Buffer): DecodedEnumeration<23102> {
    return this.decodeEnumeration(23102, buffer);
  }
  /**
   * DPT 24.001: DPT_VarString_8859_1
   * Decodes a string of any length in ISO-8859-1, ended by a NUL character.
   */
  static asDpt24001(buffer: Buffer) {
    return this.readText(buffer, "latin1");
  }
  /** DPT 25.1000: DPT_DoubleNibble */
  static asDpt251000(buffer: Buffer): DecodedDpt<DPT251000> {
    return this.decodeLayout(251000, buffer);
  }
  /** DPT 26.001: DPT_SceneInfo */
  static asDpt26001(buffer: Buffer): DecodedDpt<DPT26001> {
    return this.decodeLayout(26001, buffer);
  }
  static asDpt27001(buffer: Buffer): { outputs: boolean[]; masks: boolean[] } {
    // Leer los 4 octetos (32 bits)
    const binaryValue = buffer.readUInt32BE(0);
    // Decodificar los 16 bits de salidas (outputs)
    const outputs = new Array<boolean>(16);
    for (let i = 0; i < 16; i++) {
      outputs[i] = ((binaryValue >> i) & 1) === 1; // Comprobar si el bit i es 1 (encendido)
    }
    // Decodificar los 16 bits de máscaras (masks)
    const masks = new Array<boolean>(16);
    for (let i = 0; i < 16; i++) {
      masks[i] = ((binaryValue >> (i + 16)) & 1) === 1; // Comprobar si el bit i es 1 (válido)
    }
    return { outputs, masks };
  }
  static asDpt28001(buffer: Buffer): string {
    // El texto acaba en el primer NUL
    const end = buffer.indexOf(0);
    return buffer.toString("utf8", 0, end === -1 ? buffer.length : end);
  }
  /**
   * DPT 29: 8-octet signed value (V64), as a number.
   * Values beyond Number.MAX_SAFE_INTEGER (2^53 - 1) lose precision: use `asDpt29BigInt` to get them exact.
   */
  static asDpt29(buffer: Buffer): number {
    return Number(this.asDpt29BigInt(buffer));
  }
  /**
   * DPT 29: 8-octet signed value (V64), as a bigint, without loss of precision. `decodeThis` uses it.
   */
  static asDpt29BigInt(buffer: Buffer): bigint {
    return buffer.readBigInt64BE(0);
  }
  /**
   * DPT 29.010: DPT_ActiveEnergy_V64, as a number.
   * Values beyond Number.MAX_SAFE_INTEGER (2^53 - 1) lose precision: use `asDpt29010BigInt` to get them exact.
   */
  static asDpt29010(buffer: Buffer): number {
    return Number(this.asDpt29010BigInt(buffer));
  }
  /**
   * DPT 29.010: DPT_ActiveEnergy_V64, as a bigint, without loss of precision. `decodeThis` uses it.
   */
  static asDpt29010BigInt(buffer: Buffer): bigint {
    return buffer.readBigInt64BE(0);
  }
  /**
   * DPT 29.011: DPT_ApparantEnergy_V64, as a number.
   * Values beyond Number.MAX_SAFE_INTEGER (2^53 - 1) lose precision: use `asDpt29011BigInt` to get them exact.
   */
  static asDpt29011(buffer: Buffer): number {
    return Number(this.asDpt29011BigInt(buffer));
  }
  /**
   * DPT 29.011: DPT_ApparantEnergy_V64, as a bigint, without loss of precision. `decodeThis` uses it.
   */
  static asDpt29011BigInt(buffer: Buffer): bigint {
    return buffer.readBigInt64BE(0);
  }
  /**
   * DPT 29.012: DPT_ReactiveEnergy_V64, as a number.
   * Values beyond Number.MAX_SAFE_INTEGER (2^53 - 1) lose precision: use `asDpt29012BigInt` to get them exact.
   */
  static asDpt29012(buffer: Buffer): number {
    return Number(this.asDpt29012BigInt(buffer));
  }
  /**
   * DPT 29.012: DPT_ReactiveEnergy_V64, as a bigint, without loss of precision. `decodeThis` uses it.
   */
  static asDpt29012BigInt(buffer: Buffer): bigint {
    return buffer.readBigInt64BE(0);
  }
  /** DPT 30.1010: DPT_Channel_Activation_24 */
  static asDpt301010(buffer: Buffer): DecodedDpt<DPTChannelActivation> {
    return this.decodeLayout(301010, buffer);
  }
  /** DPT 31.101: DPT_PB_Action_HVAC_Extended */
  static asDpt31101(buffer: Buffer): DecodedEnumeration<31101> {
    return this.decodeEnumeration(31101, buffer);
  }
  /** DPT 200.100: DPT_Heat/Cool_Z */
  static asDpt200100(buffer: Buffer): DecodedDpt<DPT200> {
    return this.decodeLayout(200100, buffer);
  }
  /** DPT 200.101: DPT_BinaryValue_Z */
  static asDpt200101(buffer: Buffer): DecodedDpt<DPT200> {
    return this.decodeLayout(200101, buffer);
  }
  /** DPT 201.100: DPT_HVACMode_Z */
  static asDpt201100(buffer: Buffer): DecodedDpt<DPT201> {
    return this.decodeLayout(201100, buffer);
  }
  /** DPT 201.102: DPT_DHWMode_Z */
  static asDpt201102(buffer: Buffer): DecodedDpt<DPT201> {
    return this.decodeLayout(201102, buffer);
  }
  /** DPT 201.104: DPT_HVACContrMode_Z */
  static asDpt201104(buffer: Buffer): DecodedDpt<DPT201> {
    return this.decodeLayout(201104, buffer);
  }
  /** DPT 201.105: DPT_EnableH/Cstage_Z */
  static asDpt201105(buffer: Buffer): DecodedDpt<DPT201> {
    return this.decodeLayout(201105, buffer);
  }
  /** DPT 201.107: DPT_BuildingMode_Z */
  static asDpt201107(buffer: Buffer): DecodedDpt<DPT201> {
    return this.decodeLayout(201107, buffer);
  }
  /** DPT 201.108: DPT_OccMode_Z */
  static asDpt201108(buffer: Buffer): DecodedDpt<DPT201> {
    return this.decodeLayout(201108, buffer);
  }
  /** DPT 201.109: DPT_HVACEmergMode_Z */
  static asDpt201109(buffer: Buffer): DecodedDpt<DPT201> {
    return this.decodeLayout(201109, buffer);
  }
  /** DPT 202.001: DPT_RelValue_Z */
  static asDpt202001(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(202001, buffer);
  }
  /** DPT 202.002: DPT_UCountValue8_Z */
  static asDpt202002(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(202002, buffer);
  }
  /** DPT 203.002: DPT_TimePeriodMsec_Z */
  static asDpt203002(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203002, buffer);
  }
  /** DPT 203.003: DPT_TimePeriod10Msec_Z */
  static asDpt203003(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203003, buffer);
  }
  /** DPT 203.004: DPT_TimePeriod100Msec_Z */
  static asDpt203004(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203004, buffer);
  }
  /** DPT 203.005: DPT_TimePeriodSec_Z */
  static asDpt203005(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203005, buffer);
  }
  /** DPT 203.006: DPT_TimePeriodMin_Z */
  static asDpt203006(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203006, buffer);
  }
  /** DPT 203.007: DPT_TimePeriodHrs_Z */
  static asDpt203007(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203007, buffer);
  }
  /** DPT 203.011: DPT_UFlowRateLiter/h_Z */
  static asDpt203011(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203011, buffer);
  }
  /** DPT 203.012: DPT_UCountValue16_Z */
  static asDpt203012(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203012, buffer);
  }
  /** DPT 203.013: DPT_UElCurrentµA_Z */
  static asDpt203013(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203013, buffer);
  }
  /** DPT 203.014: DPT_PowerKW_Z */
  static asDpt203014(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203014, buffer);
  }
  /** DPT 203.015: DPT_AtmPressureAbs_Z */
  static asDpt203015(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203015, buffer);
  }
  /** DPT 203.017: DPT_PercentU16_Z */
  static asDpt203017(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203017, buffer);
  }
  /** DPT 203.100: DPT_HVACAirQual_Z */
  static asDpt203100(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203100, buffer);
  }
  /** DPT 203.101: DPT_WindSpeed_Z */
  static asDpt203101(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203101, buffer);
  }
  /** DPT 203.102: DPT_SunIntensity_Z */
  static asDpt203102(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203102, buffer);
  }
  /** DPT 203.104: DPT_HVACAirFlowAbs_Z */
  static asDpt203104(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(203104, buffer);
  }
  /** DPT 204.001: DPT_RelSignedValue_Z */
  static asDpt204001(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(204001, buffer);
  }
  /** DPT 205.002: DPT_DeltaTimeMsec_Z */
  static asDpt205002(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(205002, buffer);
  }
  /** DPT 205.003: DPT_DeltaTime10Msec_Z */
  static asDpt205003(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(205003, buffer);
  }
  /** DPT 205.004: DPT_DeltaTime100Msec_Z */
  static asDpt205004(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(205004, buffer);
  }
  /** DPT 205.005: DPT_DeltaTimeSec_Z */
  static asDpt205005(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(205005, buffer);
  }
  /** DPT 205.006: DPT_DeltaTimeMin_Z */
  static asDpt205006(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(205006, buffer);
  }
  /** DPT 205.007: DPT_DeltaTimeHrs_Z */
  static asDpt205007(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(205007, buffer);
  }
  /** DPT 205.017: DPT_Percent_V16_Z */
  static asDpt205017(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(205017, buffer);
  }
  /** DPT 205.100: DPT_TempHVACAbs_Z */
  static asDpt205100(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(205100, buffer);
  }
  /** DPT 205.101: DPT_TempHVACRel_Z */
  static asDpt205101(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(205101, buffer);
  }
  /** DPT 205.102: DPT_HVACAirFlowRel_Z */
  static asDpt205102(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(205102, buffer);
  }
  /** DPT 205.103: DPT_HVACAirQualRel_Z */
  static asDpt205103(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(205103, buffer);
  }
  /** DPT 206.100: DPT_HVACModeNext */
  static asDpt206100(buffer: Buffer): DecodedDpt<DPT206> {
    return this.decodeLayout(206100, buffer);
  }
  /** DPT 206.102: DPT_DHWModeNext */
  static asDpt206102(buffer: Buffer): DecodedDpt<DPT206> {
    return this.decodeLayout(206102, buffer);
  }
  /** DPT 206.104: DPT_OccModeNext */
  static asDpt206104(buffer: Buffer): DecodedDpt<DPT206> {
    return this.decodeLayout(206104, buffer);
  }
  /** DPT 206.105: DPT_BuildingModeNext */
  static asDpt206105(buffer: Buffer): DecodedDpt<DPT206> {
    return this.decodeLayout(206105, buffer);
  }
  /** DPT 207.100: DPT_StatusBUC */
  static asDpt207100(buffer: Buffer): DecodedDpt<DPT207100> {
    return this.decodeLayout(207100, buffer);
  }
  /** DPT 207.101: DPT_LockSign */
  static asDpt207101(buffer: Buffer): DecodedDpt<DPT207101> {
    return this.decodeLayout(207101, buffer);
  }
  /** DPT 207.102: DPT_ValueDemBOC */
  static asDpt207102(buffer: Buffer): DecodedDpt<DPT207102> {
    return this.decodeLayout(207102, buffer);
  }
  /** DPT 207.104: DPT_ActPosDemAbs */
  static asDpt207104(buffer: Buffer): DecodedDpt<DPT207104> {
    return this.decodeLayout(207104, buffer);
  }
  /** DPT 207.105: DPT_StatusAct */
  static asDpt207105(buffer: Buffer): DecodedDpt<DPT207105> {
    return this.decodeLayout(207105, buffer);
  }
  /** DPT 207.600: DPT_StatusLightingActuator */
  static asDpt207600(buffer: Buffer): DecodedDpt<DPT207600> {
    return this.decodeLayout(207600, buffer);
  }
  /** DPT 209.100: DPT_StatusHPM */
  static asDpt209100(buffer: Buffer): DecodedDpt<DPT209100> {
    return this.decodeLayout(209100, buffer);
  }
  /** DPT 209.101: DPT_TempRoomDemAbs */
  static asDpt209101(buffer: Buffer): DecodedDpt<DPT209101> {
    return this.decodeLayout(209101, buffer);
  }
  /** DPT 209.102: DPT_StatusCPM */
  static asDpt209102(buffer: Buffer): DecodedDpt<DPT209102> {
    return this.decodeLayout(209102, buffer);
  }
  /** DPT 209.103: DPT_StatusWTC */
  static asDpt209103(buffer: Buffer): DecodedDpt<DPT209103> {
    return this.decodeLayout(209103, buffer);
  }
  /** DPT 210.100: DPT_TempFlowWaterDemAbs */
  static asDpt210100(buffer: Buffer): DecodedDpt<DPT210100> {
    return this.decodeLayout(210100, buffer);
  }
  /** DPT 211.100: DPT_EnergyDemWater */
  static asDpt211100(buffer: Buffer): DecodedDpt<DPT211100> {
    return this.decodeLayout(211100, buffer);
  }
  /** DPT 212.100: DPT_TempRoomSetpSetShift[3] */
  static asDpt212100(buffer: Buffer): DecodedDpt<DPT212> {
    return this.decodeLayout(212100, buffer);
  }
  /** DPT 212.101: DPT_TempRoomSetpSet[3] */
  static asDpt212101(buffer: Buffer): DecodedDpt<DPT212> {
    return this.decodeLayout(212101, buffer);
  }
  /** DPT 213.100: DPT_TempRoomSetpSet[4] */
  static asDpt213100(buffer: Buffer): DecodedDpt<DPT213> {
    return this.decodeLayout(213100, buffer);
  }
  /** DPT 213.101: DPT_TempDHWSetpSet[4] */
  static asDpt213101(buffer: Buffer): DecodedDpt<DPT213101> {
    return this.decodeLayout(213101, buffer);
  }
  /** DPT 213.102: DPT_TempRoomSetpSetShift[4] */
  static asDpt213102(buffer: Buffer): DecodedDpt<DPT213> {
    return this.decodeLayout(213102, buffer);
  }
  /** DPT 214.100: DPT_PowerFlowWaterDemHPM */
  static asDpt214100(buffer: Buffer): DecodedDpt<DPT214100> {
    return this.decodeLayout(214100, buffer);
  }
  /** DPT 214.101: DPT_PowerFlowWaterDemCPM */
  static asDpt214101(buffer: Buffer): DecodedDpt<DPT214101> {
    return this.decodeLayout(214101, buffer);
  }
  /** DPT 215.100: DPT_StatusBOC */
  static asDpt215100(buffer: Buffer): DecodedDpt<DPT215100> {
    return this.decodeLayout(215100, buffer);
  }
  /** DPT 215.101: DPT_StatusCC */
  static asDpt215101(buffer: Buffer): DecodedDpt<DPT215101> {
    return this.decodeLayout(215101, buffer);
  }
  /** DPT 216.100: DPT_SpecHeatProd */
  static asDpt216100(buffer: Buffer): DecodedDpt<DPT216100> {
    return this.decodeLayout(216100, buffer);
  }
  /** DPT 217.001: DPT_Version */
  static asDpt217001(buffer: Buffer): DecodedDpt<DPT217001> {
    return this.decodeLayout(217001, buffer);
  }
  /** DPT 218.001: DPT_VolumeLiter_Z */
  static asDpt218001(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(218001, buffer);
  }
  /** DPT 218.002: DPT_FlowRate_m3/h_Z */
  static asDpt218002(buffer: Buffer): DecodedDpt<DPT202> {
    return this.decodeLayout(218002, buffer);
  }
  /** DPT 219.001: DPT_AlarmInfo */
  static asDpt219001(buffer: Buffer): DecodedDpt<DPT219001> {
    return this.decodeLayout(219001, buffer);
  }
  /** DPT 220.100: DPT_TempHVACAbsNext */
  static asDpt220100(buffer: Buffer): DecodedDpt<DPT220100> {
    return this.decodeLayout(220100, buffer);
  }
  /** DPT 221.001: DPT_SerNum */
  static asDpt221001(buffer: Buffer): DecodedDpt<DPT221001> {
    return this.decodeLayout(221001, buffer);
  }
  /** DPT 222.100: DPT_TempRoomSetpSetF16[3] */
  static asDpt222100(buffer: Buffer): DecodedDpt<DPT222> {
    return this.decodeLayout(222100, buffer);
  }
  /** DPT 222.101: DPT_TempRoomSetpSetShiftF16[3] */
  static asDpt222101(buffer: Buffer): DecodedDpt<DPT222> {
    return this.decodeLayout(222101, buffer);
  }
  /** DPT 223.100: DPT_EnergyDemAir */
  static asDpt223100(buffer: Buffer): DecodedDpt<DPT223100> {
    return this.decodeLayout(223100, buffer);
  }
  /** DPT 224.100: DPT_TempSupplyAirSetpSet */
  static asDpt224100(buffer: Buffer): DecodedDpt<DPT224100> {
    return this.decodeLayout(224100, buffer);
  }
  /** DPT 225.001: DPT_ScalingSpeed */
  static asDpt225001(buffer: Buffer): DecodedDpt<DPT225001> {
    return this.decodeLayout(225001, buffer);
  }
  /** DPT 225.002: DPT_Scaling_Step_Time */
  static asDpt225002(buffer: Buffer): DecodedDpt<DPT225002> {
    return this.decodeLayout(225002, buffer);
  }
  /** DPT 225.003: DPT_TariffNext */
  static asDpt225003(buffer: Buffer): DecodedDpt<DPT225003> {
    return this.decodeLayout(225003, buffer);
  }
  /** DPT 229.001: DPT_MeteringValue */
  static asDpt229001(buffer: Buffer): DecodedDpt<DPT229001> {
    return this.decodeLayout(229001, buffer);
  }
  /** DPT 230.1000: DPT_MBus_Address */
  static asDpt2301000(buffer: Buffer): DecodedDpt<DPT2301000> {
    return this.decodeLayout(2301000, buffer);
  }
  /**
   * DPT 231.001: DPT_Locale_ASCII
   * Language (see DPT 234.001) and region (see DPT 234.002).
   */
  static asDpt231001(buffer: Buffer) {
    if (buffer.length < 4) {
      if (buffer.length < 2) throw new Error("Not enough data for DPT 234.001");
      throw new Error("Not enough data for DPT 234.002");
    }
    return {
      language: buffer.toString("latin1", 0, 2).toLowerCase(),
      region: buffer.toString("latin1", 2, 4).toUpperCase(),
    };
  }
  static asDpt232600(buffer: Buffer) {
    const rgb = {
      R: buffer.readUInt8(0),
      G: buffer.readUInt8(1),
      B: buffer.readUInt8(2),
    };
    const result = {
      dataBuffer: buffer,
      rgb: rgb,
    };
    return result;
  }
  /**
   * DPT 234.001: DPT_LanguageCodeAlpha2_ASCII
   * ISO 639-1 language code. It is sent in lower case, but both cases have to be accepted.
   */
  static asDpt234001(buffer: Buffer) {
    if (buffer.length < 2) {
      throw new Error("Not enough data for DPT 234.001");
    }
    return buffer.toString("latin1", 0, 2).toLowerCase();
  }
  /**
   * DPT 234.002: DPT_RegionCodeAlpha2_ASCII
   * ISO 3166-1 region code, or "ZZ" if there is no region. It is sent in upper case, but both cases have to be accepted.
   */
  static asDpt234002(buffer: Buffer) {
    if (buffer.length < 2) {
      throw new Error("Not enough data for DPT 234.002");
    }
    return buffer.toString("latin1", 0, 2).toUpperCase();
  }
  /** DPT 235.001: DPT_Tariff_ActiveEnergy */
  static asDpt235001(buffer: Buffer): DecodedDpt<DPT235001> {
    return this.decodeLayout(235001, buffer);
  }
  /** DPT 236.001: DPT_Prioritised_Mode_Control */
  static asDpt236001(buffer: Buffer): DecodedDpt<DPT236001> {
    return this.decodeLayout(236001, buffer);
  }
  /** DPT 237.600: DPT_DALI_Control_Gear_Diagnostic */
  static asDpt237600(buffer: Buffer): DecodedDpt<DPT237600> {
    return this.decodeLayout(237600, buffer);
  }
  /** DPT 238.001: DPT_SceneConfig */
  static asDpt238001(buffer: Buffer): DecodedDpt<DPT238001> {
    return this.decodeLayout(238001, buffer);
  }
  static asDpt238600(buffer: Buffer): { addr: number; lf: boolean; bf: boolean } {
    const byte = buffer.readUInt8(0);
    // Decodificar los campos
    const addr = byte & 0x3f; // Los primeros 6 bits (b0 a b5) para la dirección del dispositivo
    const lf = (byte >> 6) & 0x01; // El bit b6 para fallo de lámpara
    const bf = (byte >> 7) & 0x01; // El bit b7 para fallo de balasto
    return {
      addr,
      lf: lf === 1,
      bf: bf === 1,
    };
  }
  /** DPT 239.001: DPT_FlaggedScaling */
  static asDpt239001(buffer: Buffer): DecodedDpt<DPT239001> {
    return this.decodeLayout(239001, buffer);
  }
  /** DPT 240.800: DPT_CombinedPosition */
  static asDpt240800(buffer: Buffer): DecodedDpt<DPT240800> {
    return this.decodeLayout(240800, buffer);
  }
  /** DPT 241.800: DPT_StatusSAB */
  static asDpt241800(buffer: Buffer): DecodedDpt<DPT241800> {
    return this.decodeLayout(241800, buffer);
  }
  /** DPT 242.600: DPT_Colour_xyY */
  static asDpt242600(buffer: Buffer): DecodedDpt<DPT242600> {
    return this.decodeLayout(242600, buffer);
  }
  /** DPT 243.600: DPT_Colour_Transition_xyY */
  static asDpt243600(buffer: Buffer): DecodedDpt<DPT243600> {
    return this.decodeLayout(243600, buffer);
  }
  /** DPT 244.600: DPT_Converter_Status */
  static asDpt244600(buffer: Buffer): DecodedDpt<DPT244600> {
    return this.decodeLayout(244600, buffer);
  }
  /**
   * DPT 245.600: DPT_Converter_Test_Result
   * Formato N4N4N4r4N2N2N2r2U16U8 (6 octetos, MSB primero).
   */
  static asDpt245600(buffer: Buffer) {
    // Octeto 6 (MSB): LTRF y LTRD
    const LTRF = buffer.readUInt8(0) >> 4;
    const LTRD = buffer.readUInt8(0) & 0x0f;
    // Octeto 5: LTRP y 4 bits reservados
    const LTRP = buffer.readUInt8(1) >> 4;
    // Octeto 4: SF, SD, SP y 2 bits reservados
    const methods = buffer.readUInt8(2);
    const SF = (methods >> 6) & 0x03;
    const SD = (methods >> 4) & 0x03;
    const SP = (methods >> 2) & 0x03;
    // Octetos 3 y 2: LDTR en minutos (510 = 510 minutos o más)
    const LDTR = buffer.readUInt16BE(3);
    // Octeto 1 (LSB): LPDTR (0 = descarga profunda, 254 = carga completa, 255 = desconocido)
    const LPDTR = buffer.readUInt8(5);
    return {
      LTRF: LTRF, // Resultado de la última prueba de función
      LTRD: LTRD, // Resultado de la última prueba de duración
      LTRP: LTRP, // Resultado de la última prueba parcial de duración
      SF: SF, // Método de inicio de la última prueba de función
      SD: SD, // Método de inicio de la última prueba de duración
      SP: SP, // Método de inicio de la última prueba parcial de duración
      LDTR: LDTR, // Tiempo de descarga de batería
      LPDTR: LPDTR, // Nivel de carga restante después de la última prueba PDT
    };
  }
  /** DPT 246.600: DPT_Battery_Info */
  static asDpt246600(buffer: Buffer): DecodedDpt<DPT246600> {
    return this.decodeLayout(246600, buffer);
  }
  /** DPT 247.600: DPT_Converter_Test_Info */
  static asDpt247600(buffer: Buffer): DecodedDpt<DPT247600> {
    return this.decodeLayout(247600, buffer);
  }
  /** DPT 248.600: DPT_Converter_Info_Fix */
  static asDpt248600(buffer: Buffer): DecodedDpt<DPT248600> {
    return this.decodeLayout(248600, buffer);
  }
  /** DPT 249.600: DPT_Brightness_Colour_Temperature_Transition */
  static asDpt249600(buffer: Buffer): DecodedDpt<DPT249600> {
    return this.decodeLayout(249600, buffer);
  }
  /**
   * DPT 250.600: DPT_Brightness_Colour_Temperature_Control
   * Formato r4B1U3r4B1U3B8 (3 octetos, MSB primero).
   */
  static asDpt250600(buffer: Buffer) {
    // Octeto 3 (MSB): temperatura de color
    const byte3 = buffer.readUInt8(0);
    const r4_1 = (byte3 >> 7) & 0x01; // r (bit 7)
    const r4_2 = (byte3 >> 6) & 0x01; // r (bit 6)
    const r4_3 = (byte3 >> 5) & 0x01; // r (bit 5)
    const r4_4 = (byte3 >> 4) & 0x01; // r (bit 4)
    const C = (byte3 >> 3) & 0x01; // C: Colour Temperature (bit 3)
    const StepCodeColourTemp = (byte3 >> 0) & 0x07; // Step Code Colour Temperature (bits 2-0)
    // Octeto 2: brillo
    const byte2 = buffer.readUInt8(1);
    const r4_5 = (byte2 >> 7) & 0x01; // r (bit 7)
    const r4_6 = (byte2 >> 6) & 0x01; // r (bit 6)
    const r4_7 = (byte2 >> 5) & 0x01; // r (bit 5)
    const r4_8 = (byte2 >> 4) & 0x01; // r (bit 4)
    const B = (byte2 >> 3) & 0x01; // Brightness (bit 3)
    const StepCodeBrightness = (byte2 >> 0) & 0x07; // Step Code Brightness (bits 2-0)
    // Octeto 1 (LSB): máscaras de validez
    const byte1 = buffer.readUInt8(2);
    // Los 6 bits más altos deben ser 0 (reservado)
    const reserved = (byte1 >> 2) & 0x3f; // Bits 7-2
    const validityColourTemp = (byte1 >> 1) & 0x01; // Validez de los campos CCT (bit 1)
    const validityBrightness = byte1 & 0x01; // Validez de los campos CB (bit 0)
    return {
      r4_1,
      r4_2,
      r4_3,
      r4_4, // r valores (bits 7 a 4)
      C, // Colour Temp Increase or Decrease (bit 3)
      StepCodeColourTemp, // Step Code for Colour Temp (bits 2-0)
      r4_5,
      r4_6,
      r4_7,
      r4_8, // r valores (bits 7 a 4) del segundo byte
      B, // Brightness Increase or Decrease (bit 3)
      StepCodeBrightness, // Step Code for Brightness (bits 2-0)
      reserved, // Bits reservados (bits 7-2)
      validityColourTemp, // Validación CCT (bit 1)
      validityBrightness, // Validación CB (bit 0)
    };
  }

  /**
   * DPT 251.600: DPT_Colour_RGBW
   * Decodes a 6-byte RGBW value with validity indicators.
   */
  static asDpt251600(buffer: Buffer) {
    const red = buffer.readUInt8(0);
    const green = buffer.readUInt8(1);
    const blue = buffer.readUInt8(2);
    const white = buffer.readUInt8(3);
    // Octeto 5 es reservado y no se usa
    const validityBits = buffer.readUInt8(5); // Último octeto
    return {
      R: { value: red, valid: (validityBits & 0b00001000) !== 0 },
      G: { value: green, valid: (validityBits & 0b00000100) !== 0 },
      B: { value: blue, valid: (validityBits & 0b00000010) !== 0 },
      W: { value: white, valid: (validityBits & 0b00000001) !== 0 },
    };
  }
  /** DPT 252.600: DPT_Relative_Control_RGBW */
  static asDpt252600(buffer: Buffer): DecodedDpt<DPT252600> {
    return this.decodeLayout(252600, buffer);
  }
  /** DPT 253.600: DPT_Relative_Control_xyY */
  static asDpt253600(buffer: Buffer): DecodedDpt<DPT253600> {
    return this.decodeLayout(253600, buffer);
  }
  /** DPT 254.600: DPT_Relative_Control_RGB */
  static asDpt254600(buffer: Buffer): DecodedDpt<DPT254600> {
    return this.decodeLayout(254600, buffer);
  }
  /** DPT 255.001: DPT_GeographicalLocation */
  static asDpt255001(buffer: Buffer): DecodedDpt<DPT255001> {
    return this.decodeLayout(255001, buffer);
  }
  /** DPT 256.001: DPT_DateTime_Period */
  static asDpt256001(buffer: Buffer): DecodedDpt<DPT256001> {
    return this.decodeLayout(256001, buffer);
  }
  /** DPT 257.1200: DPT_Value_Electric_Current_3 */
  static asDpt2571200(buffer: Buffer): DecodedDpt<DPT257> {
    return this.decodeLayout(2571200, buffer);
  }
  /** DPT 257.1201: DPT_Value_Electric_Potential_3 */
  static asDpt2571201(buffer: Buffer): DecodedDpt<DPT257> {
    return this.decodeLayout(2571201, buffer);
  }
  /** DPT 257.1202: DPT_Value_ApparentPower_3 */
  static asDpt2571202(buffer: Buffer): DecodedDpt<DPT257> {
    return this.decodeLayout(2571202, buffer);
  }
  /** DPT 265.001: DPT_DateTime_Switch */
  static asDpt265001(buffer: Buffer): DecodedDpt<DPT265> {
    return this.decodeLayout(265001, buffer);
  }
  /** DPT 265.005: DPT_DateTime_Alarm */
  static asDpt265005(buffer: Buffer): DecodedDpt<DPT265> {
    return this.decodeLayout(265005, buffer);
  }
  /** DPT 265.009: DPT_DateTime_OpenClose */
  static asDpt265009(buffer: Buffer): DecodedDpt<DPT265> {
    return this.decodeLayout(265009, buffer);
  }
  /** DPT 265.011: DPT_DateTime_State */
  static asDpt265011(buffer: Buffer): DecodedDpt<DPT265> {
    return this.decodeLayout(265011, buffer);
  }
  /** DPT 265.012: DPT_DateTime_Invert */
  static asDpt265012(buffer: Buffer): DecodedDpt<DPT265> {
    return this.decodeLayout(265012, buffer);
  }
  /** DPT 265.1200: DPT_DateTime_ConsumerProducer */
  static asDpt2651200(buffer: Buffer): DecodedDpt<DPT265> {
    return this.decodeLayout(2651200, buffer);
  }
  /** DPT 265.1201: DPT_DateTime_EnergyDirection */
  static asDpt2651201(buffer: Buffer): DecodedDpt<DPT265> {
    return this.decodeLayout(2651201, buffer);
  }
  /** DPT 266.027: DPT_DateTime_Value_Electric_Potential */
  static asDpt266027(buffer: Buffer): DecodedDpt<DPT266> {
    return this.decodeLayout(266027, buffer);
  }
  /** DPT 266.056: DPT_DateTime_Value_Power */
  static asDpt266056(buffer: Buffer): DecodedDpt<DPT266> {
    return this.decodeLayout(266056, buffer);
  }
  /** DPT 266.080: DPT_DateTime_Value_ApparentPower */
  static asDpt266080(buffer: Buffer): DecodedDpt<DPT266> {
    return this.decodeLayout(266080, buffer);
  }
  /**
   * DPT 267.001: DPT_DateTime_UTF-8
   * Date and time (see DPT 19.001) followed by a text in UTF-8, ended by a NUL character.
   */
  static asDpt267001(buffer: Buffer) {
    const dateTime = this.asDpt19001(buffer);
    const end = buffer.indexOf(0, 8);
    return {
      dateTime,
      text: buffer.toString("utf8", 8, end === -1 ? buffer.length : end),
    };
  }
  /** DPT 268.1203: DPT_DateTime_Breaker_Status */
  static asDpt2681203(buffer: Buffer): DecodedDpt<DPT268> {
    return this.decodeLayout(2681203, buffer);
  }
  /** DPT 268.1204: DPT_DateTime_Euridis_Communication_Interface_Status */
  static asDpt2681204(buffer: Buffer): DecodedDpt<DPT268> {
    return this.decodeLayout(2681204, buffer);
  }
  /** DPT 268.1205: DPT_DateTime_PLC_Status */
  static asDpt2681205(buffer: Buffer): DecodedDpt<DPT268> {
    return this.decodeLayout(2681205, buffer);
  }
  /** DPT 268.1206: DPT_DateTime_Peak_Notice */
  static asDpt2681206(buffer: Buffer): DecodedDpt<DPT268> {
    return this.decodeLayout(2681206, buffer);
  }
  /** DPT 269.1200: DPT_DateTime_Tariff_ActiveEnergy */
  static asDpt2691200(buffer: Buffer): DecodedDpt<DPT2691200> {
    return this.decodeLayout(2691200, buffer);
  }
  /** DPT 270.1200: DPT_DateTime_Value_Electric_Current_3 */
  static asDpt2701200(buffer: Buffer): DecodedDpt<DPT270> {
    return this.decodeLayout(2701200, buffer);
  }
  /** DPT 270.1201: DPT_DateTime_Value_Electric_Potential_3 */
  static asDpt2701201(buffer: Buffer): DecodedDpt<DPT270> {
    return this.decodeLayout(2701201, buffer);
  }
  /** DPT 270.1202: DPT_DateTime_Value_ApparentPower_3 */
  static asDpt2701202(buffer: Buffer): DecodedDpt<DPT270> {
    return this.decodeLayout(2701202, buffer);
  }
  /** DPT 271.1200: DPT_TariffDayProfile */
  static asDpt2711200(buffer: Buffer): DecodedDpt<DPT2711200> {
    return this.decodeLayout(2711200, buffer);
  }
  /** DPT 272.600: DPT_Converter_Info */
  static asDpt272600(buffer: Buffer): DecodedDpt<DPT272600> {
    return this.decodeLayout(272600, buffer);
  }
  /** DPT 273.001: DPT_Forecast_Temperature */
  static asDpt273001(buffer: Buffer): DecodedDpt<DPT273> {
    return this.decodeLayout(273001, buffer);
  }
  /** DPT 273.002: DPT_Forecast_WindSpeed */
  static asDpt273002(buffer: Buffer): DecodedDpt<DPT273> {
    return this.decodeLayout(273002, buffer);
  }
  /** DPT 273.003: DPT_Forecast_RelativeHumidity */
  static asDpt273003(buffer: Buffer): DecodedDpt<DPT273> {
    return this.decodeLayout(273003, buffer);
  }
  /** DPT 273.004: DPT_Forecast_AbsoluteHumidity */
  static asDpt273004(buffer: Buffer): DecodedDpt<DPT273> {
    return this.decodeLayout(273004, buffer);
  }
  /** DPT 273.005: DPT_Forecast_CO2 */
  static asDpt273005(buffer: Buffer): DecodedDpt<DPT273> {
    return this.decodeLayout(273005, buffer);
  }
  /** DPT 273.006: DPT_Forecast_AirPollutants */
  static asDpt273006(buffer: Buffer): DecodedDpt<DPT273> {
    return this.decodeLayout(273006, buffer);
  }
  /** DPT 273.007: DPT_Forecast_SunIntensity */
  static asDpt273007(buffer: Buffer): DecodedDpt<DPT273> {
    return this.decodeLayout(273007, buffer);
  }
  /** DPT 274.001: DPT_Forecast_Wind_Direction */
  static asDpt274001(buffer: Buffer): DecodedDpt<DPT274001> {
    return this.decodeLayout(274001, buffer);
  }
  /** DPT 276.1200: DPT_ERL_Status */
  static asDpt2761200(buffer: Buffer): DecodedDpt<DPT2761200> {
    return this.decodeLayout(2761200, buffer);
  }
  /** DPT 277.1200: DPT_4_EnergyRegisters */
  static asDpt2771200(buffer: Buffer): DecodedDpt<DPT277> {
    return this.decodeLayout(2771200, buffer);
  }
  /** DPT 278.1200: DPT_5_EnergyRegisters */
  static asDpt2781200(buffer: Buffer): DecodedDpt<DPT277> {
    return this.decodeLayout(2781200, buffer);
  }
  /** DPT 279.1200: DPT_6_EnergyRegisters */
  static asDpt2791200(buffer: Buffer): DecodedDpt<DPT277> {
    return this.decodeLayout(2791200, buffer);
  }
  /** DPT 280.1200: DPT_11_EnergyRegisters */
  static asDpt2801200(buffer: Buffer): DecodedDpt<DPT277> {
    return this.decodeLayout(2801200, buffer);
  }
  /** DPT 281.1200: DPT_DateTime_4_EnergyRegisters */
  static asDpt2811200(buffer: Buffer): DecodedDpt<DPT281> {
    return this.decodeLayout(2811200, buffer);
  }
  /** DPT 282.1200: DPT_DateTime_5_EnergyRegisters */
  static asDpt2821200(buffer: Buffer): DecodedDpt<DPT281> {
    return this.decodeLayout(2821200, buffer);
  }
  /** DPT 283.1200: DPT_DateTime_6_EnergyRegisters */
  static asDpt2831200(buffer: Buffer): DecodedDpt<DPT281> {
    return this.decodeLayout(2831200, buffer);
  }
  /** DPT 284.1200: DPT_DateTime_11_EnergyRegisters */
  static asDpt2841200(buffer: Buffer): DecodedDpt<DPT281> {
    return this.decodeLayout(2841200, buffer);
  }
}
