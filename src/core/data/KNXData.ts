import { DPTNotFound } from "../../errors/DPTNotFound";
import { KnxDataDecode } from "./KNXDataDecode";
import { KnxDataEncoder } from "./KNXDataEncode";
import { DptEnumeration, enumerationTable, VALUE_COMMAND } from "./KNXDataEnumerations";
import { DPT_LAYOUTS, DptLayout } from "./KNXDataLayouts";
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

export abstract class KNXData {
  /**
   * Separa un DPT (número o string tipo "1.001") en su tipo principal y su número interno: el DPT sin el punto
   * (ej: "5.001" -> 5001, "20.1001" -> 201001). Devuelve null si no es un DPT.
   */
  private static parseDpt(dpt: unknown): { main: number; dptNum: number } | null {
    if (typeof dpt === "string" && dpt.includes(".")) {
      const [main, sub] = dpt.split(".").map((part) => parseInt(part, 10));
      const dptNum = main * (sub >= 1000 ? 10000 : 1000) + sub;
      if (Number.isNaN(dptNum)) return null;
      // Un "201.001" tendría el número de 20.1001, y un "20.1100" el de 201.100
      if (FOUR_DIGIT_SUBTYPES.has(dptNum) !== (sub >= 1000 && main < 100)) return null;
      return { main, dptNum };
    }
    const dptNum = typeof dpt === "string" ? parseInt(dpt, 10) : dpt;
    if (typeof dptNum !== "number" || Number.isNaN(dptNum)) return null;
    if (dptNum < 1000) return { main: dptNum, dptNum };
    const fourDigitSubtype = dptNum >= 1000000 || FOUR_DIGIT_SUBTYPES.has(dptNum);
    return { main: Math.floor(dptNum / (fourDigitSubtype ? 10000 : 1000)), dptNum };
  }

  /**
   * Normaliza el formato del DPT (número o string tipo "1.001") a su valor numérico interno.
   */
  protected static getDptNumber<T>(dpt: T) {
    return this.parseDpt(dpt)?.dptNum ?? null;
  }

  /**
   * Tipo principal de un DPT (ej: "9.001" -> 9).
   */
  protected static getMainDpt(dpt: unknown) {
    return this.parseDpt(dpt)?.main ?? null;
  }

  /**
   * Número interno con el que se trata un DPT: si el subtipo no tiene tratamiento propio se usa su tipo
   * principal (ej: 9.001 -> 9).
   */
  protected static resolveDpt(dpt: unknown) {
    const parsed = this.parseDpt(dpt);
    if (parsed === null) return null;
    const available: readonly number[] = (this as unknown as typeof KnxDataDecode | typeof KnxDataEncoder).dptEnum;
    return !available.includes(parsed.dptNum) && available.includes(parsed.main) ? parsed.main : parsed.dptNum;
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
    } else if (this.isKeyOf(DPT_LAYOUTS, dptNum)) {
      values = this.fieldEnumeration(DPT_LAYOUTS[dptNum], field.split("."));
    }
    return values === undefined ? null : Object.freeze({ ...values });
  }

  /**
   * Enumeración del campo de un DPT compuesto, siguiendo la ruta por las estructuras anidadas.
   */
  private static fieldEnumeration(layout: DptLayout<any>, [name, ...rest]: string[]): DptEnumeration | undefined {
    for (const field of layout.fields) {
      if (field.kind === "group" && field.name === name && rest.length > 0) {
        return this.fieldEnumeration(field.layout, rest);
      }
      if (rest.length > 0) continue;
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
