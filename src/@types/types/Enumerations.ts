import type { DecodedDPTType } from "./DecodedDPTType";
import type { DPT_ENUMERATIONS, DptEnumeration, OWN_METHOD_ENUMERATIONS } from "../../core/data/KNXDataEnumerations";

// Tipos de los DPT de enumeración (20.xxx, 23.xxx y 31.101), sacados de sus tablas: cada código y cada texto se
// conocen al compilar.

type Tables = typeof DPT_ENUMERATIONS & typeof OWN_METHOD_ENUMERATIONS;

/** Número interno de un DPT de enumeración (20102 es 20.102) */
export type EnumeratedDptNumber = keyof Tables;

/** Tabla { código: texto } de un DPT de enumeración */
export type EnumerationTable<N extends EnumeratedDptNumber> = Tables[N];

/** Códigos con texto propio de un DPT de enumeración (0 | 1 | 2 | 3 | 4 en 20.102) */
export type EnumerationCode<N extends EnumeratedDptNumber> = keyof Tables[N] & number;

/** Textos de un DPT de enumeración ("Auto" | "Comfort" | ... en 20.102) */
export type EnumerationText<N extends EnumeratedDptNumber> = Tables[N][EnumerationCode<N>];

/** Lo que acepta el codificador para un DPT de enumeración: el código o el texto, solos o en { value } */
export type EnumeratedInput<N extends EnumeratedDptNumber> =
  EnumerationCode<N> | EnumerationText<N> | { value: EnumerationCode<N> | EnumerationText<N> };

/** Enumeraciones que cubren todos los códigos de sus bits: nunca se decodifican a "reserved" */
type Complete = 23001 | 23003 | 23102 | 31101;

/**
 * Lo que da el decodificador para un DPT de enumeración: un texto de la tabla, o "reserved" si el código no tiene
 * ("manufacturer specific" en 20.005).
 */
export type DecodedEnumeration<N extends EnumeratedDptNumber> =
  EnumerationText<N> | (N extends 20005 ? "manufacturer specific" : N extends Complete ? never : "reserved");

/** Número interno de un DPT en cualquiera de sus formas: 20102 y "20.102" -> 20102, "20.1001" -> 201001 */
export type DptNumber<D> = D extends number
  ? D
  : D extends `${infer Main}.${infer Sub}`
    ? `${Main}${Sub}` extends `${infer N extends number}`
      ? N
      : never
    : D extends `${infer N extends number}`
      ? N
      : never;

/** true si D no es un DPT concreto, sino cualquier número o string */
type IsWide<D> = string extends D ? true : number extends D ? true : false;

/** Lo que devuelve enumerationOf(dpt) */
export type EnumerationOf<D> =
  IsWide<D> extends true
    ? DptEnumeration | null
    : DptNumber<D> extends infer N extends EnumeratedDptNumber
      ? EnumerationTable<N>
      : null;

/** Campos de enumeración de un objeto decodificado: los que van acompañados de `<campo>Name` */
type EnumerationFields<T> = T extends readonly unknown[]
  ? never
  : T extends object
    ? {
        [K in keyof T & string]: `${K}Name` extends keyof T
          ? K
          : T[K] extends readonly unknown[]
            ? never
            : T[K] extends object
              ? `${K}.${EnumerationFields<T[K]>}`
              : never;
      }[keyof T & string]
    : never;

/**
 * Campos que acepta enumerationOf(dpt, field) en un DPT compuesto ("value" y "command" en 201.100,
 * "startDateTime.dayOfWeek" en 247.600). Con un DPT que no es concreto, cualquier string.
 */
export type EnumerationFieldOf<D> =
  IsWide<D> extends true ? string : D extends number | string ? EnumerationFields<DecodedDPTType<D>> : never;

/** Lo que devuelve enumerationOf(dpt, field) */
export type FieldEnumerationOf<D> = IsWide<D> extends true ? DptEnumeration | null : DptEnumeration;
