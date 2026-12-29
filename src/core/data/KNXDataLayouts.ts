import {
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
  DPT211000,
  DPT211001,
  DPT211002,
  DPT21100,
  DPT211100,
  DPT21101,
  DPT21102,
  DPT21103,
  DPT21104,
  DPT21105,
  DPT21106,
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
  DPT221000,
  DPT221001,
  DPT22100,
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
import {
  ALARM_PRIORITY,
  APPLICATION_AREA,
  BUILDING_MODE,
  CONTROLLER_MODE,
  CONVERTER_FAILURE,
  CONVERTER_INFO_VALIDITY,
  CONVERTER_MODE,
  DAY_OF_WEEK,
  DPT_ENUMERATIONS,
  DptEnumeration,
  DRY_CONTACT,
  ENABLED_STAGES,
  enumerationCodes,
  NEXT_DHW_MODE,
  NEXT_HVAC_MODE,
  OCCUPANCY_MODE,
  PENDING_TEST,
  VALUE_INFORMATION,
} from "./KNXDataEnumerations";

// #region Tipos

/** Bits reservados: se envían a 0 y al recibir se ignoran */
export interface ReservedField {
  kind: "reserved";
  bits: number;
}
/** Unidad de las medidas de la estructura. No viaja: solo la añade el decodificador */
export interface UnitField {
  kind: "unit";
  bits: 0;
  unit: string;
}
/** Booleanos empaquetados. names[0] es b0, el bit menos significativo; null es un bit reservado */
export interface BitsetField<Name extends string> {
  kind: "bitset";
  bits: number;
  names: readonly (Name | null)[];
}
/** Booleanos numerados. El elemento 0 es b0, el bit menos significativo */
export interface ChannelsField<Name extends string> {
  kind: "channels";
  bits: number;
  name: Name;
}
/** Número con signo (complemento a dos) o sin él. Vale (entero transmitido / per) * span + offset */
export interface NumberField<Name extends string> {
  kind: "number";
  bits: number;
  name: Name;
  signed: boolean;
  per: number;
  span: number;
  offset: number;
  min: number;
  max: number;
  /** Al codificar se exige un entero. En las medidas se redondea a la resolución del campo */
  integer: boolean;
}
/** Enumeración. El decodificador añade su texto en `<name>Name` */
export interface EnumerationField<Name extends string> {
  kind: "enumeration";
  bits: number;
  name: Name;
  values: DptEnumeration;
}
/** Coma flotante de 16 bits (como DPT 9, con null para el valor no válido 7FFFh) o de 32 (como DPT 14) */
export interface FloatField<Name extends string> {
  kind: "float";
  bits: 16 | 32;
  name: Name;
  min: number;
  max: number;
}
/** Texto UTF-8 de longitud fija acabado en NUL */
export interface TextField<Name extends string> {
  kind: "text";
  bits: number;
  name: Name;
}
/** Octeto Z8: ver DPTStatusCommand */
export interface StatusCommandField {
  kind: "statusCommand";
  bits: 8;
}
/** Otra estructura dentro de esta o, si hay `count`, una lista de ese número de estructuras */
export interface GroupField<Name extends string> {
  kind: "group";
  bits: number;
  name: Name;
  layout: DptLayout<any>;
  count?: number;
}

/** Propiedades de T cuyo tipo es Value */
type KeysOf<T, Value> = {
  [K in keyof T]-?: [Exclude<T[K], undefined>] extends [Value] ? K : never;
}[keyof T] &
  string;

export type DptField<T = any> =
  | ReservedField
  | UnitField
  | BitsetField<KeysOf<T, boolean>>
  | ChannelsField<KeysOf<T, boolean[]>>
  | NumberField<KeysOf<T, number>>
  | EnumerationField<KeysOf<T, number>>
  | FloatField<KeysOf<T, number | null>>
  | TextField<KeysOf<T, string>>
  | StatusCommandField
  | GroupField<KeysOf<T, object>>;

/** Formato de un DPT compuesto, cuyos datos son T */
export interface DptLayout<T> {
  /** En el orden en que viajan: del bit más significativo al menos significativo */
  fields: readonly DptField<T>[];
  bits: number;
  /** Regla entre varios campos que comprueba el codificador: devuelve el campo que la incumple y lo que se espera */
  check?: (data: T) => { property: string; expected: string } | undefined;
}

// #endregion

// #region Campos
//
// Cada función lleva la letra con la que la especificación (03_07_02, "Datapoint Types") nombra ese formato y su primer
// parámetro es el ancho, de modo que [V(16, ...), B(8, ...)] es lo que allí se llama V16B8.

interface NumberOptions {
  per?: number;
  span?: number;
  offset?: number;
  min?: number;
  max?: number;
  integer?: boolean;
}

const numberField = <Name extends string>(
  bits: number,
  name: Name,
  signed: boolean,
  { per = 1, span = 1, offset = 0, min, max, integer = false }: NumberOptions = {},
): NumberField<Name> => {
  const lowest = signed ? -(2 ** (bits - 1)) : 0;
  const highest = lowest + 2 ** bits - 1;
  return {
    kind: "number",
    bits,
    name,
    signed,
    per,
    span,
    offset,
    min: min ?? (lowest / per) * span + offset,
    max: max ?? (highest / per) * span + offset,
    integer,
  };
};

const r = (bits: number): ReservedField => ({ kind: "reserved", bits });
const U = <Name extends string>(bits: number, name: Name, options?: NumberOptions) =>
  numberField(bits, name, false, options);
const V = <Name extends string>(bits: number, name: Name, options?: NumberOptions) =>
  numberField(bits, name, true, options);
const B = <Name extends string>(bits: number, ...names: (Name | null)[]): BitsetField<Name> => ({
  kind: "bitset",
  bits,
  names,
});
const N = <Name extends string>(bits: number, name: Name, values: DptEnumeration): EnumerationField<Name> => ({
  kind: "enumeration",
  bits,
  name,
  values,
});
const MAX_FLOAT_32 = (2 - 2 ** -23) * 2 ** 127;
/** Los límites por defecto son los del formato. El mayor F16 es 7FFEh, porque 7FFFh es el valor no válido */
const F = <Name extends string>(
  bits: 16 | 32,
  name: Name,
  { min, max }: Pick<NumberOptions, "min" | "max"> = {},
): FloatField<Name> => ({
  kind: "float",
  bits,
  name,
  min: min ?? (bits === 16 ? -671088.64 : -MAX_FLOAT_32),
  max: max ?? (bits === 16 ? 670433.28 : MAX_FLOAT_32),
});
/** Aquí el ancho es en octetos, como en la especificación: A[12] */
const A = <Name extends string>(octets: number, name: Name): TextField<Name> => ({
  kind: "text",
  bits: octets * 8,
  name,
});
const Z8: StatusCommandField = { kind: "statusCommand", bits: 8 };

const unit = (text: string): UnitField => ({ kind: "unit", bits: 0, unit: text });
const channels = <Name extends string>(bits: number, name: Name): ChannelsField<Name> => ({
  kind: "channels",
  bits,
  name,
});
const group = <Name extends string>(name: Name, nested: DptLayout<any>, count?: number): GroupField<Name> => ({
  kind: "group",
  bits: nested.bits * (count ?? 1),
  name,
  layout: nested,
  count,
});

const layout = <T>(fields: readonly DptField<T>[], check?: DptLayout<T>["check"]): DptLayout<T> => ({
  fields,
  bits: fields.reduce((total, field) => total + field.bits, 0),
  check,
});

/** Contadores, códigos y números de orden, y los tiempos en los que el 0 no es una medida */
const INTEGER = { integer: true };
/** Como 5.006: el 255 está reservado */
const TARIFF = { integer: true, max: 254 };
/** Como 5.001: el 100 % es 255 */
const SCALING = { per: 255, span: 100 };
/** Como 5.003: los 360° son 255 */
const ANGLE = { per: 255, span: 360 };
/** Porcentaje con una resolución del 1 % */
const PERCENT = { max: 100 };
/** Porcentaje con signo y una resolución del 1 % */
const SIGNED_PERCENT = { min: -100, max: 100 };
/** Temperatura con una resolución de 0,02 grados */
const TEMPERATURE = { per: 50, min: -273 };
/** Diferencia de temperatura con una resolución de 0,02 grados */
const TEMPERATURE_SHIFT = { per: 50, min: -655.34 };
/** Coordenada cromática: el 1 es 65535 */
const CHROMATICITY = { per: 65535 };

// #endregion

// #region Estructuras que se repiten

/** DPT 19.001 */
const DATE_TIME = layout<DPT19001>(
  [
    U(8, "year", { offset: 1900, integer: true }),
    r(4),
    U(4, "month", { max: 12, integer: true }),
    r(3),
    U(5, "dayOfMonth", INTEGER),
    N(3, "dayOfWeek", DAY_OF_WEEK),
    U(5, "hour", { max: 24, integer: true }),
    r(2),
    U(6, "minutes", { max: 59, integer: true }),
    r(2),
    U(6, "seconds", { max: 59, integer: true }),
    B(
      8,
      "summerTime",
      "timeInvalid",
      "dayOfWeekInvalid",
      "dateInvalid",
      "yearInvalid",
      "workingDayInvalid",
      "workingDay",
      "fault",
    ),
    B(8, null, null, null, null, null, null, "reliableSource", "externalSync"),
  ],
  ({ dateInvalid, month, dayOfMonth, hour, minutes, seconds }) => {
    if (!dateInvalid && month === 0) return { property: "month", expected: "1 to 12, unless dateInvalid is true" };
    if (!dateInvalid && dayOfMonth === 0) {
      return { property: "dayOfMonth", expected: "1 to 31, unless dateInvalid is true" };
    }
    if (hour === 24 && (minutes !== 0 || seconds !== 0)) {
      return { property: "hour", expected: "0 to 23, or 24 with minutes and seconds set to 0" };
    }
  },
);

/** DPT 21.001, y las banderas del octeto Z8 */
export const STATUS = layout<DPT21001>([B(8, "outOfService", "fault", "overridden", "inAlarm", "alarmUnAck")]);

/** DPT 235.001 */
const ACTIVE_ENERGY = layout<DPT235001>([
  V(32, "activeElectricalEnergy"),
  U(8, "tariff", TARIFF),
  B(8, "tariffInvalid", "energyInvalid"),
]);

/** Formatos N8Z8, U8Z8, U16Z8, V8Z8, V16Z8 y V32Z8: un valor con su estado o la orden que lo acompaña */
const enumerationZ8 = (values: DptEnumeration) => layout<DPT201>([N(8, "value", values), Z8]);
const measurementZ8 = (value: NumberField<"value">, unitText: string) => layout<DPT202>([value, Z8, unit(unitText)]);

const nextMode = (modes: DptEnumeration) => layout<DPT206>([U(16, "delayTime", INTEGER), N(8, "mode", modes)]);

const setpoints = (options: NumberOptions) =>
  [V(16, "comfort", options), V(16, "standby", options), V(16, "economy", options)] as const;

/** Regulación relativa de un color: r4B1U3 */
const relativeStep = <Increase extends string, Step extends string>(increase: Increase, step: Step) =>
  [r(4), B(1, increase), U(3, step, INTEGER)] as const;

const threePhases = (unitText: string) => [F(32, "phase1"), F(32, "phase2"), F(32, "phase3"), unit(unitText)] as const;

const dateTimeSwitch = layout<DPT265>([group("dateTime", DATE_TIME), B(8, "value")]);
const dateTimeFloat = (unitText: string) =>
  layout<DPT266>([group("dateTime", DATE_TIME), F(32, "value"), unit(unitText)]);
const dateTimeEnumeration = (values: DptEnumeration) =>
  layout<DPT268>([group("dateTime", DATE_TIME), N(8, "value", values)]);

const FORECAST_FIELDS = [
  B(8, "minimumValid", "maximumValid", "probabilityValid", "delayTimeValid"),
  U(16, "delayTime", INTEGER),
  U(8, "probability", SCALING),
] as const;
/** Valor en centésimas que queda en el bus al codificarlo como F16, con el mismo redondeo que el DPT 9 */
const f16OnTheBus = (value: number) => {
  let mantissa = value / 0.01;
  let exponent = 0;
  while ((mantissa > 2047 || mantissa < -2048) && exponent < 15) {
    mantissa /= 2;
    exponent++;
  }
  return Math.round(mantissa) * 2 ** exponent;
};
/** Valor que queda en el bus al codificar un ángulo en un U8 */
const angleOnTheBus = (value: number) => Math.round((value / ANGLE.span) * ANGLE.per);

/** Reglas de 273.xxx y 274.001. `onTheBus` redondea como el formato de máximo y mínimo */
const checkForecast =
  (onTheBus: (value: number) => number) =>
  ({ delayTimeValid, delayTime, maximumValid, maximum, minimumValid, minimum }: DPT273) => {
    if (delayTimeValid && delayTime === 0) {
      return { property: "delayTime", expected: "1 to 65535, unless delayTimeValid is false" };
    }
    if (maximumValid && maximum === null) return { property: "maximum", expected: "number, as maximumValid is true" };
    if (minimumValid && minimum === null) return { property: "minimum", expected: "number, as minimumValid is true" };
    // Se comparan ya redondeados: dos valores casi iguales pueden acabar siendo el mismo
    if (maximumValid && minimumValid && onTheBus(maximum!) <= onTheBus(minimum!)) {
      return { property: "maximum", expected: "number higher than minimum once rounded, as both are valid" };
    }
  };
const forecast = (unitText: string) =>
  layout<DPT273>([...FORECAST_FIELDS, F(16, "maximum"), F(16, "minimum"), unit(unitText)], checkForecast(f16OnTheBus));

const energyRegisters = (count: number) => [A(12, "text"), group("registers", ACTIVE_ENERGY, count)] as const;

// #endregion

/**
 * DPT compuestos por varios campos, por número interno: el DPT sin el punto.
 */
export const DPT_LAYOUTS = {
  18001: layout<DPT18001>([B(1, "learn"), r(1), U(6, "scene", INTEGER)]),
  19001: DATE_TIME,
  21001: STATUS,
  21002: layout<DPT21002>([B(8, "userStopped", "ownIA", "verifyMode")]),
  21100: layout<DPT21100>([
    B(8, "forceRequest", "protection", "oversupply", "overrun", "dhwNorm", "dhwLegio", "roomHComf", "roomHMax"),
  ]),
  21101: layout<DPT21101>([B(8, "forceRequest")]),
  21102: layout<DPT21102>([
    B(
      8,
      "fault",
      "statusEco",
      "tempFlowLimit",
      "tempReturnLimit",
      "statusMorningBoost",
      "statusStartOptim",
      "statusStopOptim",
      "summerMode",
    ),
  ]),
  21103: layout<DPT21103>([B(8, "fault", "sdhwLoadActive", "solarLoadSufficient")]),
  21104: layout<DPT21104>([B(8, "oil", "gas", "solidState")]),
  21105: layout<DPT21105>([B(8, "fault")]),
  21106: layout<DPT21106>([B(8, "fault", "fanActive", "heat", "cool")]),
  21601: layout<DPT21601>([
    B(8, "loadDetectionError", "undervoltage", "overcurrent", "underload", "defectiveLoad", "lampFailure", "overheat"),
  ]),
  211000: layout<DPT211000>([B(8, "asynchronous", "biBatMaster", "biBatSlave")], ({ asynchronous }) =>
    asynchronous ? undefined : { property: "asynchronous", expected: "true, as the standard does not allow 0" },
  ),
  211001: layout<DPT211001>([B(8, "domainAddress", "serialNumber", "domainAddressAndSerialNumber")]),
  211002: layout<DPT211002>([B(8, "securityFailure")]),
  211010: layout<DPTChannelActivation>([channels(8, "channels")]),
  211200: layout<DPT211200>([channels(8, "contacts")]),
  211201: layout<DPT211201>([r(5), channels(3, "phases")]),
  22100: layout<DPT22100>([
    B(
      16,
      "fault",
      "dhwLoadActive",
      "legioProtActive",
      "dhwPushActive",
      "otherEnergySourceActive",
      "solarEnergyOnly",
      "solarEnergySupport",
      "tempOptimShiftActive",
    ),
  ]),
  22101: layout<DPT22101>([
    B(
      16,
      "fault",
      "statusEcoH",
      "tempFlowLimit",
      "tempReturnLimit",
      "statusMorningBoostH",
      "statusStartOptim",
      "statusStopOptim",
      "heatingDisabled",
      "heating",
      "statusEcoC",
      "statusPreCool",
      "coolingDisabled",
      "dewPointStatus",
      "frostAlarm",
      "overheatAlarm",
    ),
  ]),
  221000: layout<DPT221000>([B(16, null, "tp1", "pl110", null, "rf", "knxIp")]),
  221010: layout<DPTChannelActivation>([channels(16, "channels")]),
  251000: layout<DPT251000>([U(4, "busy", { max: 3, integer: true }), U(4, "nak", { max: 3, integer: true })]),
  26001: layout<DPT26001>([r(1), B(1, "inactive"), U(6, "scene", INTEGER)]),
  301010: layout<DPTChannelActivation>([channels(24, "channels")]),
  200100: layout<DPT200>([B(8, "value"), Z8]),
  200101: layout<DPT200>([B(8, "value"), Z8]),
  201100: enumerationZ8(DPT_ENUMERATIONS[20102]),
  201102: enumerationZ8(DPT_ENUMERATIONS[20103]),
  201104: enumerationZ8(DPT_ENUMERATIONS[20105]),
  201105: enumerationZ8(ENABLED_STAGES),
  201107: enumerationZ8(BUILDING_MODE),
  201108: enumerationZ8(OCCUPANCY_MODE),
  201109: enumerationZ8(DPT_ENUMERATIONS[20106]),
  202001: measurementZ8(U(8, "value"), "%"),
  202002: measurementZ8(U(8, "value", INTEGER), "counter pulses"),
  203002: measurementZ8(U(16, "value"), "ms"),
  203003: measurementZ8(U(16, "value", { per: 100 }), "s"),
  203004: measurementZ8(U(16, "value", { per: 10 }), "s"),
  203005: measurementZ8(U(16, "value"), "s"),
  203006: measurementZ8(U(16, "value"), "min"),
  203007: measurementZ8(U(16, "value"), "h"),
  203011: measurementZ8(U(16, "value", { per: 100 }), "l/h"),
  203012: measurementZ8(U(16, "value", INTEGER), "pulses"),
  203013: measurementZ8(U(16, "value", { per: 100 }), "µA"),
  203014: measurementZ8(U(16, "value"), "kW"),
  203015: measurementZ8(U(16, "value", { per: 20 }), "mbar"),
  203017: measurementZ8(U(16, "value", { per: 100 }), "%"),
  203100: measurementZ8(U(16, "value"), "ppm"),
  203101: measurementZ8(U(16, "value", { per: 100 }), "m/s"),
  203102: measurementZ8(U(16, "value", { per: 20 }), "W/m²"),
  203104: measurementZ8(U(16, "value"), "m³/h"),
  204001: measurementZ8(V(8, "value", SIGNED_PERCENT), "%"),
  205002: measurementZ8(V(16, "value"), "ms"),
  205003: measurementZ8(V(16, "value", { per: 100 }), "s"),
  205004: measurementZ8(V(16, "value", { per: 10 }), "s"),
  205005: measurementZ8(V(16, "value"), "s"),
  205006: measurementZ8(V(16, "value"), "min"),
  205007: measurementZ8(V(16, "value"), "h"),
  205017: measurementZ8(V(16, "value", { per: 100 }), "%"),
  205100: measurementZ8(V(16, "value", TEMPERATURE), "°C"),
  205101: measurementZ8(V(16, "value", TEMPERATURE), "K"),
  205102: measurementZ8(V(16, "value"), "m³/h"),
  205103: measurementZ8(V(16, "value"), "ppm"),
  206100: nextMode(NEXT_HVAC_MODE),
  206102: nextMode(NEXT_DHW_MODE),
  206104: nextMode(OCCUPANCY_MODE),
  206105: nextMode(BUILDING_MODE),
  207100: layout<DPT207100>([
    U(8, "prelBurner", PERCENT),
    B(8, "prelBurnerValid", "fault", "statusStage1", "statusStage2"),
  ]),
  207101: layout<DPT207101>([U(8, "pwrReduction", PERCENT), B(8, "lockRequest", "critical")]),
  207102: layout<DPT207102>([U(8, "relBurnerDem", PERCENT), B(8, "stage1Control", "stage2Control")]),
  207104: layout<DPT207104>([
    U(8, "actPosDemAbs", PERCENT),
    B(8, "demValid", "absLoadPriority", "shiftLoadPriority", "emergDem"),
  ]),
  207105: layout<DPT207105>([
    U(8, "actPos", PERCENT),
    B(8, "failure", "manualOverride", "calibrationMode", "valveKick", "synchronizationMode"),
  ]),
  207600: layout<DPT207600>([
    U(8, "actualValue", SCALING),
    B(
      8,
      "validActualValue",
      "locked",
      "forced",
      "nightModeActive",
      "staircaseLightingFunction",
      "dimming",
      "localOverride",
      "failure",
    ),
  ]),
  209100: layout<DPT209100>([
    V(16, "tempFlowProdSegmH", TEMPERATURE),
    B(8, "tempFlowValid", "fault", "summerMode", "offPerm", "noHeatAvailable"),
  ]),
  209101: layout<DPT209101>([
    V(16, "tempRoomDem", TEMPERATURE),
    B(8, "demValid", "absLoadPriority", "shiftLoadPriority", "emergDem"),
  ]),
  209102: layout<DPT209102>([
    V(16, "tempFlowProdSegmC", TEMPERATURE),
    B(8, "tempFlowValid", "fault", "offPerm", "noCoolAvailable"),
  ]),
  209103: layout<DPT209103>([V(16, "tempWater", TEMPERATURE), B(8, "tempWaterValid", "fault", "ctrlStatus")]),
  210100: layout<DPT210100>(
    [
      V(16, "tempFlowDem", TEMPERATURE),
      B(
        16,
        "demValid",
        "absLoadPriority",
        "shiftLoadPriority",
        "maxTempLimit",
        "minTempLimit",
        "dhwReq",
        "roomCtrlReq",
        "ventReq",
        "auxAllSeasonReq",
        "systemPumpReq",
        "emergDem",
        "dhwLegioReq",
      ),
    ],
    ({ dhwReq, dhwLegioReq }) =>
      dhwLegioReq && !dhwReq ? { property: "dhwLegioReq", expected: "false, unless dhwReq is true" } : undefined,
  ),
  211100: layout<DPT211100>([U(8, "energyDem", PERCENT), N(8, "contrModeAct", CONTROLLER_MODE)]),
  212100: layout<DPT212>([...setpoints(TEMPERATURE_SHIFT), unit("K")]),
  212101: layout<DPT212>([...setpoints(TEMPERATURE), unit("°C")]),
  213100: layout<DPT213>([...setpoints(TEMPERATURE), V(16, "buildingProtection", TEMPERATURE), unit("°C")]),
  213101: layout<DPT213101>([
    V(16, "legioProtect", TEMPERATURE),
    V(16, "normal", TEMPERATURE),
    V(16, "reduced", TEMPERATURE),
    V(16, "offFrostProtect", TEMPERATURE),
    unit("°C"),
  ]),
  213102: layout<DPT213>([...setpoints(TEMPERATURE_SHIFT), V(16, "buildingProtection", TEMPERATURE_SHIFT), unit("K")]),
  214100: layout<DPT214100>([
    V(16, "tempFlowDem", TEMPERATURE),
    U(8, "relDemLimit", PERCENT),
    B(8, "tempFlowDemValid", "stage1Enabled", "stage1Forced", "stage2Enable", "stage2Forced", "boilerEnable"),
  ]),
  214101: layout<DPT214101>([
    V(16, "tempFlowDem", TEMPERATURE),
    U(8, "relDemLimit", PERCENT),
    B(8, "tempFlowDemValid", "relDemLimitValid", "chillerEnable"),
  ]),
  215100: layout<DPT215100>([
    V(16, "tempBoiler", TEMPERATURE),
    U(8, "prelBurner", PERCENT),
    B(
      16,
      "tempBoilerValid",
      "prelBurnerValid",
      "fault",
      "summerMode",
      "offPerm",
      "noHeatAvailable",
      "statusBurnerStage1Enable",
      "statusBurnerStage2Enable",
      "reqNextStage",
      "reqNextBoiler",
      "reducedAvailability",
      "chimneySweep",
    ),
  ]),
  215101: layout<DPT215101>([
    V(16, "tempChiller", TEMPERATURE),
    U(8, "prelChiller", PERCENT),
    B(
      16,
      "tempChillerValid",
      "prelChillerValid",
      "status",
      "fault",
      "offPerm",
      "reqNextStage",
      "reqNextChiller",
      "reducedAvailability",
    ),
  ]),
  216100: layout<DPT216100>([
    U(16, "pnom"),
    U(8, "bstageLimit", PERCENT),
    N(8, "burnerType", DPT_ENUMERATIONS[20101]),
    B(8, "oil", "gas", "solidState"),
  ]),
  217001: layout<DPT217001>([U(5, "magic", INTEGER), U(5, "version", INTEGER), U(6, "revision", INTEGER)]),
  218001: measurementZ8(V(32, "value"), "l"),
  218002: measurementZ8(V(32, "value", { per: 10000 }), "m³/h"),
  219001: layout<DPT219001>([
    U(8, "logNumber", INTEGER),
    N(8, "alarmPriority", ALARM_PRIORITY),
    N(8, "applicationArea", APPLICATION_AREA),
    U(8, "errorClass", INTEGER),
    B(8, "ackSup", "timeStampSup", "alarmTextSup", "errorCodeSup"),
    B(8, "inAlarm", "alarmUnAck", "locked"),
  ]),
  220100: layout<DPT220100>([U(16, "delayTime", INTEGER), V(16, "temp", TEMPERATURE)]),
  221001: layout<DPT221001>([U(16, "manufacturerCode", INTEGER), U(32, "incrementedNumber", INTEGER)]),
  222100: layout<DPT222>([
    F(16, "comfort", { min: -273 }),
    F(16, "standby", { min: -273 }),
    F(16, "economy", { min: -273 }),
    unit("°C"),
  ]),
  222101: layout<DPT222>([F(16, "comfort"), F(16, "standby"), F(16, "economy"), unit("K")]),
  223100: layout<DPT223100>([
    V(8, "energyDem", SIGNED_PERCENT),
    N(8, "contrModeAct", CONTROLLER_MODE),
    N(8, "hvacEmergMode", DPT_ENUMERATIONS[20106]),
  ]),
  224100: layout<DPT224100>([
    V(16, "tempSetpCooling", TEMPERATURE),
    V(16, "tempSetpHeating", TEMPERATURE),
    N(8, "contrModeAct", CONTROLLER_MODE),
    N(8, "hvacEmergMode", DPT_ENUMERATIONS[20106]),
  ]),
  225001: layout<DPT225001>([
    U(16, "timePeriod", { per: 10, min: 0.1 }),
    U(8, "percent", { ...SCALING, min: (1 / 255) * 100 }),
  ]),
  225002: layout<DPT225002>([U(16, "timePeriod", { min: 1 }), U(8, "percent", { ...SCALING, min: (1 / 255) * 100 })]),
  225003: layout<DPT225003>([U(16, "delayTime", INTEGER), U(8, "tariff", TARIFF)]),
  229001: layout<DPT229001>([V(32, "countVal", INTEGER), N(8, "valInfField", VALUE_INFORMATION), Z8]),
  2301000: layout<DPT2301000>([
    U(16, "manufactId", INTEGER),
    U(32, "identNumber", INTEGER),
    U(8, "version", INTEGER),
    U(8, "medium", INTEGER),
  ]),
  235001: ACTIVE_ENERGY,
  236001: layout<DPT236001>([B(1, "deactivation"), U(3, "priority", INTEGER), U(4, "mode", INTEGER)]),
  // Sobre el bit AI la especificación se contradice: la tabla dice dos veces que 1 es grupo y la descripción, que 0
  237600: layout<DPT237600>(
    [r(5), B(5, "group", "read", "lampFailure", "ballastFailure", "convertorError"), U(6, "address", INTEGER)],
    ({ group: isGroup, address }) =>
      isGroup && address > 15 ? { property: "address", expected: "0 to 15, as group is true" } : undefined,
  ),
  238001: layout<DPT238001>([B(2, "inactive", "storageDisabled"), U(6, "scene", INTEGER)]),
  239001: layout<DPT239001>([U(8, "setValue", SCALING), B(8, "channelActive")]),
  240800: layout<DPT240800>([
    U(8, "heightPosition", SCALING),
    U(8, "slatsPosition", SCALING),
    B(8, "validHeightPos", "validSlatsPos"),
  ]),
  241800: layout<DPT241800>([
    U(8, "heightPosition", SCALING),
    U(8, "slatsPosition", SCALING),
    B(
      16,
      "upperEndPos",
      "lowerEndPos",
      "lowerPredefPos",
      "targetReached",
      "targetHPosRestrict",
      "targetSPosRestrict",
      "weatherAlarm",
      "forced",
      "locked",
      "localOverride",
      "failure",
      null,
      null,
      null,
      "validHeightPos",
      "validSlatsPos",
    ),
  ]),
  242600: layout<DPT242600>([
    U(16, "x", CHROMATICITY),
    U(16, "y", CHROMATICITY),
    U(8, "brightness", SCALING),
    B(8, "brightnessValid", "colourValid"),
  ]),
  // El dibujo de la especificación pone y antes que x. Es una errata: KNX Association confirmó que el orden es el de
  // 242.600 (https://github.com/calimero-project/calimero-core/issues/175)
  243600: layout<DPT243600>([
    U(16, "timePeriod", { per: 10 }),
    U(16, "x", CHROMATICITY),
    U(16, "y", CHROMATICITY),
    U(8, "brightness", SCALING),
    B(8, "brightnessValid", "colourValid"),
  ]),
  244600: layout<DPT244600>([
    N(4, "converterMode", CONVERTER_MODE),
    B(4, "hardwiredInhibitActive", "hardwiredSwitchOn"),
    N(2, "functionTestPending", PENDING_TEST),
    N(2, "durationTestPending", PENDING_TEST),
    N(2, "partialDurationTestPending", PENDING_TEST),
    N(2, "converterFailure", CONVERTER_FAILURE),
  ]),
  246600: layout<DPT246600>([
    B(8, "batteryFailure", "batteryDurationFailure", "batteryFullyCharged"),
    U(8, "batteryChargeLevel", INTEGER),
  ]),
  247600: layout<DPT247600>([
    group("startDateTime", DATE_TIME),
    U(16, "autoTestInterval", INTEGER),
    U(16, "lastTestDuration"),
  ]),
  248600: layout<DPT248600>([
    N(8, "infoValid", CONVERTER_INFO_VALIDITY),
    U(8, "emMinLevel", INTEGER),
    U(8, "emMaxLevel", INTEGER),
    U(8, "ratedDur", INTEGER),
    B(
      8,
      "integralEmergencyControlGear",
      "maintainedControlGear",
      "switchedMaintainedControlGear",
      "autoTestCapability",
      "adjustableEmergencyLevel",
      "hardwiredInhibitSupported",
      "physicalSelectionSupported",
      "relightInRestModeSupported",
    ),
  ]),
  249600: layout<DPT249600>([
    U(16, "timePeriod", { per: 10 }),
    U(16, "colourTemperature"),
    U(8, "brightness", SCALING),
    B(8, "brightnessValid", "colourTemperatureValid", "timePeriodValid"),
  ]),
  252600: layout<DPT252600>([
    ...relativeStep("increaseR", "stepR"),
    ...relativeStep("increaseG", "stepG"),
    ...relativeStep("increaseB", "stepB"),
    ...relativeStep("increaseW", "stepW"),
    B(8, "validW", "validB", "validG", "validR"),
  ]),
  253600: layout<DPT253600>([
    ...relativeStep("increaseSaturation", "stepSaturation"),
    ...relativeStep("increaseColour", "stepColour"),
    ...relativeStep("increaseBrightness", "stepBrightness"),
    B(8, "validBrightness", "validColour", "validSaturation"),
  ]),
  254600: layout<DPT254600>([
    ...relativeStep("increaseR", "stepR"),
    ...relativeStep("increaseG", "stepG"),
    ...relativeStep("increaseB", "stepB"),
  ]),
  255001: layout<DPT255001>([F(32, "longitude"), F(32, "latitude")]),
  256001: layout<DPT256001>([group("start", DATE_TIME), group("stop", DATE_TIME)]),
  2571200: layout<DPT257>(threePhases("A")),
  2571201: layout<DPT257>(threePhases("V")),
  2571202: layout<DPT257>(threePhases("VA")),
  265001: dateTimeSwitch,
  265005: dateTimeSwitch,
  265009: dateTimeSwitch,
  265011: dateTimeSwitch,
  265012: dateTimeSwitch,
  2651200: dateTimeSwitch,
  2651201: dateTimeSwitch,
  266027: dateTimeFloat("V"),
  266056: dateTimeFloat("W"),
  266080: dateTimeFloat("VA"),
  2681203: dateTimeEnumeration(DPT_ENUMERATIONS[201203]),
  2681204: dateTimeEnumeration(DPT_ENUMERATIONS[201204]),
  2681205: dateTimeEnumeration(DPT_ENUMERATIONS[201205]),
  2681206: dateTimeEnumeration(DPT_ENUMERATIONS[201206]),
  2691200: layout<DPT2691200>([group("dateTime", DATE_TIME), ...ACTIVE_ENERGY.fields]),
  2701200: layout<DPT270>([group("dateTime", DATE_TIME), ...threePhases("A")]),
  2701201: layout<DPT270>([group("dateTime", DATE_TIME), ...threePhases("V")]),
  2701202: layout<DPT270>([group("dateTime", DATE_TIME), ...threePhases("VA")]),
  2711200: layout<DPT2711200>([
    N(3, "day", { ...DAY_OF_WEEK, 0: "No day" }),
    U(5, "hour", { max: 23, integer: true }),
    r(2),
    U(6, "minutes", { max: 59, integer: true }),
    r(2),
    U(6, "seconds", { max: 59, integer: true }),
    U(4, "itemNumber", INTEGER),
    U(4, "totalNumberOfItems", INTEGER),
    U(8, "tariff", TARIFF),
    U(6, "dayProfile", INTEGER),
    N(2, "dryContact", DRY_CONTACT),
    r(1),
    channels(7, "virtualContacts"),
  ]),
  272600: layout<DPT272600>([
    N(8, "infoValid", CONVERTER_INFO_VALIDITY),
    U(16, "lampEmergencyTime"),
    U(16, "lampTotalOperationTime"),
    U(8, "emLevel", INTEGER),
    U(8, "daliShortAddress", { max: 63, integer: true }),
  ]),
  // El máximo va antes que el mínimo, como en la especificación; el maestro de ETS 6 los declara al revés
  273001: forecast("°C"),
  273002: forecast("m/s"),
  273003: forecast("%"),
  273004: forecast("%"),
  273005: forecast("ppm"),
  273006: forecast("µg/m³"),
  273007: forecast("W/m²"),
  274001: layout<DPT274001>(
    [...FORECAST_FIELDS, U(8, "maximum", ANGLE), U(8, "minimum", ANGLE), unit("°")],
    checkForecast(angleOnTheBus),
  ),
  2761200: layout<DPT2761200>([
    U(8, "dutyCycle1", SCALING),
    U(8, "dutyCycle2", SCALING),
    U(8, "dutyCycle3", SCALING),
    B(8, "dutyCycleAlarm1", "dutyCycleAlarm2", "dutyCycleAlarm3", "update", "ticAlarm"),
  ]),
  2771200: layout<DPT277>(energyRegisters(4)),
  2781200: layout<DPT277>(energyRegisters(5)),
  2791200: layout<DPT277>(energyRegisters(6)),
  2801200: layout<DPT277>(energyRegisters(11)),
  2811200: layout<DPT281>([group("dateTime", DATE_TIME), ...energyRegisters(4)]),
  2821200: layout<DPT281>([group("dateTime", DATE_TIME), ...energyRegisters(5)]),
  2831200: layout<DPT281>([group("dateTime", DATE_TIME), ...energyRegisters(6)]),
  2841200: layout<DPT281>([group("dateTime", DATE_TIME), ...energyRegisters(11)]),
};

export const DPT_LAYOUT_IDS = Object.keys(DPT_LAYOUTS).map(Number) as (keyof typeof DPT_LAYOUTS)[];

/** Datos del DPT compuesto Dpt */
export type LayoutData<Dpt extends keyof typeof DPT_LAYOUTS> =
  (typeof DPT_LAYOUTS)[Dpt] extends DptLayout<infer T> ? T : never;

export interface CompiledBitsetEntry {
  readonly name: string;
  readonly bitPos: number;
  readonly relByte: number;
  readonly bitMask: number;
}

export type CompiledDecodeField =
  | { readonly kind: "unit"; readonly unit: string }
  | { readonly kind: "bitset"; readonly entries: readonly CompiledBitsetEntry[] }
  | { readonly kind: "channels"; readonly bitOffset: number; readonly bits: number; readonly name: string }
  | {
      readonly kind: "number";
      readonly bitOffset: number;
      readonly bits: number;
      readonly name: string;
      readonly signed: boolean;
      readonly halfLimit: number;
      readonly fullLimit: number;
      readonly per: number;
      readonly span: number;
      readonly offset: number;
    }
  | {
      readonly kind: "enumeration";
      readonly bitOffset: number;
      readonly bits: number;
      readonly name: string;
      readonly nameKey: string;
      readonly values: DptEnumeration;
    }
  | {
      readonly kind: "float";
      readonly bitOffset: number;
      readonly byteOffset: number;
      readonly bits: 16 | 32;
      readonly name: string;
    }
  | {
      readonly kind: "text";
      readonly bitOffset: number;
      readonly byteOffset: number;
      readonly byteLength: number;
      readonly name: string;
    }
  | { readonly kind: "statusCommand"; readonly bitOffset: number; readonly byteOffset: number }
  | {
      readonly kind: "group";
      readonly bitOffset: number;
      readonly name: string;
      readonly compiled: CompiledLayout;
      readonly bits: number;
      readonly count: number | undefined;
    };

export type CompiledEncodeField =
  | { readonly kind: "bitset"; readonly entries: readonly CompiledBitsetEntry[] }
  | { readonly kind: "channels"; readonly bitOffset: number; readonly bits: number; readonly name: string }
  | {
      readonly kind: "number";
      readonly bitOffset: number;
      readonly bits: number;
      readonly name: string;
      readonly per: number;
      readonly span: number;
      readonly offset: number;
      readonly min: number;
      readonly max: number;
      readonly integer: boolean;
    }
  | {
      readonly kind: "enumeration";
      readonly bitOffset: number;
      readonly bits: number;
      readonly name: string;
      readonly codes: readonly number[];
    }
  | {
      readonly kind: "float";
      readonly byteOffset: number;
      readonly bits: 16 | 32;
      readonly name: string;
      readonly min: number;
      readonly max: number;
    }
  | {
      readonly kind: "text";
      readonly byteOffset: number;
      readonly maxBytes: number;
      readonly name: string;
    }
  | { readonly kind: "statusCommand"; readonly bitOffset: number; readonly byteOffset: number }
  | {
      readonly kind: "group";
      readonly bitOffset: number;
      readonly name: string;
      readonly compiled: CompiledLayout;
      readonly bits: number;
      readonly count: number | undefined;
    };

export interface CompiledLayout {
  readonly bits: number;
  readonly byteLength: number;
  readonly decodeFields: readonly CompiledDecodeField[];
  readonly encodeFields: readonly CompiledEncodeField[];
  readonly check?: (data: any) => { property: string; expected: string } | undefined;
}

const COMPILED_LAYOUT_CACHE = new WeakMap<DptLayout<any>, CompiledLayout>();

export const getCompiledLayout = (layout: DptLayout<any>): CompiledLayout => {
  const existing = COMPILED_LAYOUT_CACHE.get(layout);
  if (existing !== undefined) return existing;

  const decodeFields: CompiledDecodeField[] = [];
  const encodeFields: CompiledEncodeField[] = [];
  const placeholder: CompiledLayout = {
    bits: layout.bits,
    byteLength: layout.bits / 8,
    decodeFields,
    encodeFields,
    check: layout.check,
  };
  COMPILED_LAYOUT_CACHE.set(layout, placeholder);

  let bitOffset = 0;
  for (const field of layout.fields) {
    switch (field.kind) {
      case "reserved":
        break;
      case "unit":
        decodeFields.push({ kind: "unit", unit: field.unit });
        break;
      case "bitset": {
        const entries: CompiledBitsetEntry[] = [];
        for (let n = 0; n < field.names.length; n++) {
          const name = field.names[n];
          if (name !== null) {
            const bitPos = bitOffset + field.bits - 1 - n;
            entries.push({
              name,
              bitPos,
              relByte: bitPos >> 3,
              bitMask: 1 << (7 - (bitPos & 7)),
            });
          }
        }
        decodeFields.push({ kind: "bitset", entries });
        encodeFields.push({ kind: "bitset", entries });
        break;
      }
      case "channels":
        decodeFields.push({ kind: "channels", bitOffset, bits: field.bits, name: field.name });
        encodeFields.push({ kind: "channels", bitOffset, bits: field.bits, name: field.name });
        break;
      case "number":
        decodeFields.push({
          kind: "number",
          bitOffset,
          bits: field.bits,
          name: field.name,
          signed: field.signed,
          halfLimit: 2 ** (field.bits - 1),
          fullLimit: 2 ** field.bits,
          per: field.per,
          span: field.span,
          offset: field.offset,
        });
        encodeFields.push({
          kind: "number",
          bitOffset,
          bits: field.bits,
          name: field.name,
          per: field.per,
          span: field.span,
          offset: field.offset,
          min: field.min,
          max: field.max,
          integer: field.integer,
        });
        break;
      case "enumeration":
        decodeFields.push({
          kind: "enumeration",
          bitOffset,
          bits: field.bits,
          name: field.name,
          nameKey: `${field.name}Name`,
          values: field.values,
        });
        encodeFields.push({
          kind: "enumeration",
          bitOffset,
          bits: field.bits,
          name: field.name,
          codes: enumerationCodes(field.values),
        });
        break;
      case "float":
        decodeFields.push({
          kind: "float",
          bitOffset,
          byteOffset: bitOffset >> 3,
          bits: field.bits,
          name: field.name,
        });
        encodeFields.push({
          kind: "float",
          byteOffset: bitOffset >> 3,
          bits: field.bits,
          name: field.name,
          min: field.min,
          max: field.max,
        });
        break;
      case "text":
        decodeFields.push({
          kind: "text",
          bitOffset,
          byteOffset: bitOffset >> 3,
          byteLength: field.bits >> 3,
          name: field.name,
        });
        encodeFields.push({
          kind: "text",
          byteOffset: bitOffset >> 3,
          maxBytes: (field.bits >> 3) - 1,
          name: field.name,
        });
        break;
      case "statusCommand":
        decodeFields.push({ kind: "statusCommand", bitOffset, byteOffset: bitOffset >> 3 });
        encodeFields.push({ kind: "statusCommand", bitOffset, byteOffset: bitOffset >> 3 });
        break;
      case "group": {
        const compiled = getCompiledLayout(field.layout);
        decodeFields.push({
          kind: "group",
          bitOffset,
          name: field.name,
          compiled,
          bits: field.layout.bits,
          count: field.count,
        });
        encodeFields.push({
          kind: "group",
          bitOffset,
          name: field.name,
          compiled,
          bits: field.layout.bits,
          count: field.count,
        });
        break;
      }
    }
    bitOffset += field.bits;
  }

  return placeholder;
};

export const DPT_LAYOUT_MAP: ReadonlyMap<number, DptLayout<any>> = new Map(
  Object.entries(DPT_LAYOUTS).map(([k, v]) => [Number(k), v]),
);

export const COMPILED_DPT_LAYOUT_MAP: ReadonlyMap<number, CompiledLayout> = new Map(
  Object.entries(DPT_LAYOUTS).map(([k, v]) => [Number(k), getCompiledLayout(v)]),
);

export const COMPILED_STATUS_LAYOUT: CompiledLayout = getCompiledLayout(STATUS);
