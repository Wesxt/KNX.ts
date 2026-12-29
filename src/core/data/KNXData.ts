import { DPTNotFound } from "../../errors/DPTNotFound";
import { KnxDataDecode } from "./KNXDataDecode";
import { KnxDataEncoder } from "./KNXDataEncode";
import { DptEnumeration, enumerationTable, VALUE_COMMAND } from "./KNXDataEnumerations";
import { DPT_LAYOUT_MAP, DptLayout } from "./KNXDataLayouts";
import type { EnumerationFieldOf, EnumerationOf, FieldEnumerationOf } from "../../@types/types/Enumerations";

/**
 * Subtipos de cuatro cifras de los principales de una o dos cifras. Su número interno también se lee como un
 * principal más largo (201001 es 20.1001, no un 201.001, que no existe), así que hay que saber cuáles son.
 */
const FOUR_DIGIT_SUBTYPES: ReadonlySet<number> = new Set([
  11200, 11201, 121200, 121201, 131200, 131201, 141200, 141201, 201000, 201001, 201002, 201003, 201004, 201005, 201200,
  201202, 201203, 201204, 201205, 201206, 201207, 201208, 201209, 211000, 211001, 211002, 211010, 211200, 211201,
  221000, 221010, 251000, 301010,
]);

const MAX_RESOLVE_CACHE_SIZE = 1024;
const FROZEN_ENUMERATION_CACHE = new WeakMap<DptEnumeration, DptEnumeration>();

let parsedMain = 0;
let parsedDptNum = 0;

function parseUintSlice(str: string, start: number, end: number): number {
  if (start >= end) return NaN;
  let val = 0;
  for (let i = start; i < end; i++) {
    const code = str.charCodeAt(i);
    if (code < 48 || code > 57) {
      return parseInt(str.slice(start, end), 10);
    }
    val = val * 10 + (code - 48);
  }
  return val;
}

function parseDptIntoLocals(dpt: unknown): boolean {
  if (typeof dpt === "string") {
    const dotIdx = dpt.indexOf(".");
    if (dotIdx !== -1) {
      const main = parseUintSlice(dpt, 0, dotIdx);
      const sub = parseUintSlice(dpt, dotIdx + 1, dpt.length);
      const dptNum = main * (sub >= 1000 ? 10000 : 1000) + sub;
      if (Number.isNaN(dptNum)) return false;
      // Un "201.001" tendría el número de 20.1001, y un "20.1100" el de 201.100
      if (FOUR_DIGIT_SUBTYPES.has(dptNum) !== (sub >= 1000 && main < 100)) return false;
      parsedMain = main;
      parsedDptNum = dptNum;
      return true;
    }
    const dptNum = parseUintSlice(dpt, 0, dpt.length);
    if (Number.isNaN(dptNum)) return false;
    parsedDptNum = dptNum;
    if (dptNum < 1000) {
      parsedMain = dptNum;
    } else {
      const fourDigitSubtype = dptNum >= 1000000 || FOUR_DIGIT_SUBTYPES.has(dptNum);
      parsedMain = Math.floor(dptNum / (fourDigitSubtype ? 10000 : 1000));
    }
    return true;
  }

  if (typeof dpt !== "number" || Number.isNaN(dpt)) return false;
  parsedDptNum = dpt;
  if (dpt < 1000) {
    parsedMain = dpt;
  } else {
    const fourDigitSubtype = dpt >= 1000000 || FOUR_DIGIT_SUBTYPES.has(dpt);
    parsedMain = Math.floor(dpt / (fourDigitSubtype ? 10000 : 1000));
  }
  return true;
}

export abstract class KNXData {
  /**
   * Normaliza el formato del DPT (número o string tipo "1.001") a su valor numérico interno.
   */
  protected static getDptNumber<T>(dpt: T) {
    return parseDptIntoLocals(dpt) ? parsedDptNum : null;
  }

  /**
   * Tipo principal de un DPT (ej: "9.001" -> 9).
   */
  protected static getMainDpt(dpt: unknown) {
    return parseDptIntoLocals(dpt) ? parsedMain : null;
  }

  /**
   * Número interno con el que se trata un DPT: si el subtipo no tiene tratamiento propio se usa su tipo
   * principal (ej: 9.001 -> 9).
   */
  protected static resolveDpt(dpt: unknown) {
    const hasOwnCache = Object.hasOwn(this, "_resolveCache");
    const cache = hasOwnCache ? ((this as unknown as { _resolveCache: Map<string | number, number> })._resolveCache) : undefined;
    if (cache !== undefined && (typeof dpt === "string" || typeof dpt === "number")) {
      const cached = cache.get(dpt);
      if (cached !== undefined) return cached;
    }

    if (!parseDptIntoLocals(dpt)) return null;

    if (Object.hasOwn(this, "_dptSet")) {
      const dptSet = (this as unknown as { _dptSet: ReadonlySet<number> })._dptSet;
      const resolved = !dptSet.has(parsedDptNum) && dptSet.has(parsedMain) ? parsedMain : parsedDptNum;
      if (
        cache !== undefined &&
        (typeof dpt === "string" || typeof dpt === "number") &&
        cache.size < MAX_RESOLVE_CACHE_SIZE &&
        dptSet.has(resolved)
      ) {
        cache.set(dpt, resolved);
      }
      return resolved;
    }

    const available: readonly number[] = (this as unknown as typeof KnxDataDecode | typeof KnxDataEncoder).dptEnum;
    return !available.includes(parsedDptNum) && available.includes(parsedMain) ? parsedMain : parsedDptNum;
  }

  /**
   * Codes and texts of an enumeration, for example to fill a select in a user interface. Only the codes with a meaning
   * of their own are listed: the rest are reserved. The encoder accepts both the code and the text.
   * @param dpt DPT as a number (20102) or a string ("20.102").
   * @param field Only for structured DPTs: the field, as the decoder names it ("value" in 201.100, "command" for the
   * status/command octet). Fields of a nested structure go with a dot ("startDateTime.dayOfWeek" in 247.600).
   * @returns A frozen object { code: text }, or null if the DPT (or its field) is not an enumeration.
   * @throws DPTNotFound if `dpt` is not a DPT.
   * @example
   * KnxDataDecode.enumerationOf("20.102"); // { 0: "Auto", 1: "Comfort", 2: "Standby", 3: "Economy", 4: "Building Protection" }
   * KnxDataDecode.enumerationOf("201.100", "value"); // the same
   */
  static enumerationOf<const D extends number | string>(dpt: D): EnumerationOf<D>;
  static enumerationOf<const D extends number | string>(dpt: D, field: EnumerationFieldOf<D>): FieldEnumerationOf<D>;
  static enumerationOf(dpt: number | string, field?: string): DptEnumeration | null {
    const dptNum = this.getDptNumber(dpt);
    if (dptNum === null) throw new DPTNotFound();

    let values: DptEnumeration | undefined;
    if (field === undefined) {
      values = enumerationTable(dptNum);
    } else {
      const layout = DPT_LAYOUT_MAP.get(dptNum);
      if (layout !== undefined) {
        values = this.fieldEnumeration(layout, field, 0);
      }
    }
    if (values === undefined) return null;
    let frozen = FROZEN_ENUMERATION_CACHE.get(values);
    if (frozen === undefined) {
      frozen = Object.freeze({ ...values });
      FROZEN_ENUMERATION_CACHE.set(values, frozen);
    }
    return frozen;
  }

  /**
   * Enumeración del campo de un DPT compuesto, siguiendo la ruta por las estructuras anidadas.
   */
  private static fieldEnumeration(layout: DptLayout<any>, fieldPath: string, start: number): DptEnumeration | undefined {
    const dotIdx = fieldPath.indexOf(".", start);
    const hasRest = dotIdx !== -1;
    const name = hasRest ? fieldPath.slice(start, dotIdx) : start === 0 ? fieldPath : fieldPath.slice(start);
    for (const field of layout.fields) {
      if (field.kind === "group" && field.name === name && hasRest) {
        return this.fieldEnumeration(field.layout, fieldPath, dotIdx + 1);
      }
      if (hasRest) continue;
      if (field.kind === "enumeration" && field.name === name) return field.values;
      if (field.kind === "statusCommand" && name === "command") return VALUE_COMMAND;
    }
    return undefined;
  }

  /**
   * Indica si un DPT está en una tabla cuyas claves son números internos de DPT.
   */
  protected static isKeyOf<T extends object>(table: T, dptNum: number): dptNum is keyof T & number {
    return Object.hasOwn(table, dptNum);
  }
}
