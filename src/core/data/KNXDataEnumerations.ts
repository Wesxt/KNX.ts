/** Texto de cada valor de una enumeración. Los valores que no aparecen están reservados. */
export type DptEnumeration = Readonly<Record<number, string>>;

// #region Enumeraciones que solo se usan como campo, o que comparten un DPT y los campos de otros

/** DPT 20.002, y campo de 201.107 y 206.105 */
export const BUILDING_MODE = {
  0: "Building in use",
  1: "Building not used",
  2: "Building protection",
} as const satisfies DptEnumeration;

/** DPT 20.003, y campo de 201.108 y 206.104 */
export const OCCUPANCY_MODE = { 0: "occupied", 1: "standby", 2: "not occupied" } as const satisfies DptEnumeration;

/** DPT 20.004, y campo de 219.001 */
export const ALARM_PRIORITY = { 0: "High", 1: "Medium", 2: "Low", 3: "void" } as const satisfies DptEnumeration;

/** DPT 20.006, y campo de 219.001 */
export const APPLICATION_AREA = {
  0: "no fault",
  1: "system and functions of common interest",
  10: "HVAC general FBs",
  11: "HVAC Hot Water Heating",
  12: "HVAC Direct Electrical Heating",
  13: "HVAC Terminal Units",
  14: "HVAC VAC",
  20: "Lighting",
  30: "Security",
  40: "Load Management",
  50: "Shutters and blinds",
} as const satisfies DptEnumeration;

/** Día de la semana de 19.001 */
export const DAY_OF_WEEK = {
  0: "Any day",
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
  7: "Sunday",
} as const satisfies DptEnumeration;

/** Órdenes del octeto Z8 cuando se escribe un valor */
export const VALUE_COMMAND = {
  0: "NormalWrite",
  1: "Override",
  2: "Release",
  3: "SetOSV",
  4: "ResetOSV",
  5: "AlarmAck",
  6: "SetToDefault",
} as const satisfies DptEnumeration;

/** Etapas habilitadas de 201.105 */
export const ENABLED_STAGES = {
  0: "disabled",
  1: "enable stage A",
  2: "enable stage B",
  3: "enable both stages",
} as const satisfies DptEnumeration;

/** Siguiente modo HVAC de 206.100: como 20.102, pero 0 es "sin definir" */
export const NEXT_HVAC_MODE = {
  0: "Undefined",
  1: "Comfort",
  2: "Standby",
  3: "Economy",
  4: "Building Protection",
} as const satisfies DptEnumeration;

/** Siguiente modo de agua caliente de 206.102: como 20.103, pero 0 es "sin definir" */
export const NEXT_DHW_MODE = {
  0: "Undefined",
  1: "LegioProtect",
  2: "Normal",
  3: "Reduced",
  4: "Off/FrostProtect",
} as const satisfies DptEnumeration;

/** Modo del controlador en 211.100, 223.100 y 224.100. El de 20.105 tiene además los valores 12 a 17 */
export const CONTROLLER_MODE = {
  0: "Auto",
  1: "Heat",
  2: "Morning Warmup",
  3: "Cool",
  4: "Night Purge",
  5: "Precool",
  6: "Off",
  7: "Test",
  8: "Emergency Heat",
  9: "Fan only",
  10: "Free Cool",
  11: "Ice",
  20: "NoDem",
} as const satisfies DptEnumeration;

/** Estado del convertidor DALI de 244.600 */
export const CONVERTER_MODE = {
  0: "Unknown",
  1: "Normal mode active, all OK",
  2: "Inhibit mode active",
  3: "Hardwired inhibit mode active",
  4: "Rest mode active",
  5: "Emergency mode active",
  6: "Extended emergency mode active",
  7: "FT in progress",
  8: "DT in progress",
  9: "PDT in progress",
} as const satisfies DptEnumeration;

/** Pruebas pendientes de 244.600 */
export const PENDING_TEST = { 0: "Unknown", 1: "No test pending", 2: "Test pending" } as const satisfies DptEnumeration;

/** Fallo del convertidor de 244.600 */
export const CONVERTER_FAILURE = {
  0: "Unknown",
  1: "No failure detected",
  2: "Failure detected",
} as const satisfies DptEnumeration;

/** Validez de la información del convertidor de 248.600 y 272.600 */
export const CONVERTER_INFO_VALIDITY = {
  0: "Converter is not existing or no information about the converter available",
  1: "Converter information is valid",
  2: "Converter information is invalid",
} as const satisfies DptEnumeration;

/** Contacto seco de 271.1200 */
export const DRY_CONTACT = {
  0: "no change",
  1: "defined by the Tempo configuration or no change",
  2: "open",
  3: "closed",
} as const satisfies DptEnumeration;

// #endregion

/**
 * Resolución y unidad que indica el campo ValInfField de 229.001, en notación de M-Bus: cada grupo son ocho (o dos)
 * códigos seguidos en los que la resolución crece de diez en diez.
 */
export const VALUE_INFORMATION: DptEnumeration = Object.fromEntries([
  ...(
    [
      [0x00, 8, -3, "Wh"],
      [0x08, 8, 0, "J"],
      [0x10, 8, -6, "m³"],
      [0x18, 8, -3, "kg"],
      [0x28, 8, -3, "W"],
      [0x30, 8, 0, "J/h"],
      [0x38, 8, -6, "m³/h"],
      [0x40, 8, -7, "m³/min"],
      [0x48, 8, -9, "m³/s"],
      [0x50, 8, -3, "kg/h"],
      [0x80, 2, 5, "Wh"],
      [0x88, 2, 8, "J"],
      [0xa8, 2, 5, "W"],
      [0xb0, 2, 8, "J/h"],
    ] as const
  ).flatMap(([first, count, exponent, unit]) =>
    Array.from({ length: count }, (_, n) => [first + n, `${Number(`1e${exponent + n}`)} ${unit}`]),
  ),
  [0x6e, "units for HCA"],
  [0xba, "dimensionless counter"],
]);

/**
 * DPT que son una enumeración (formatos N2, N3 y N8), por número interno: el DPT sin el punto.
 */
export const DPT_ENUMERATIONS = {
  20100: { 0: "auto", 1: "oil", 2: "gas", 3: "solid state fuel" },
  20101: { 1: "1 stage", 2: "2 stage", 3: "modulating" },
  20102: { 0: "Auto", 1: "Comfort", 2: "Standby", 3: "Economy", 4: "Building Protection" },
  20103: { 0: "Auto", 1: "LegioProtect", 2: "Normal", 3: "Reduced", 4: "Off/FrostProtect" },
  20104: { 0: "None", 1: "Shift load priority", 2: "Absolute load priority" },
  20105: {
    ...CONTROLLER_MODE,
    12: "Maximum Heating Mode",
    13: "Economic Heat/Cool Mode",
    14: "Dehumidification",
    15: "Calibration Mode",
    16: "Emergency Cool Mode",
    17: "Emergency Steam Mode",
  },
  20106: {
    0: "Normal",
    1: "EmergPressure",
    2: "EmergDepressure",
    3: "EmergPurge",
    4: "EmergShutdown",
    5: "EmergFire",
  },
  20107: { 0: "Auto", 1: "CoolingOnly", 2: "HeatingOnly" },
  20108: {
    1: "Heat stage A for normal heating",
    2: "Heat stage B for heating with two stages (A + B)",
    3: "Cool stage A for normal cooling",
    4: "Cool stage B for cooling with two stages (A + B)",
    5: "Heat/Cool for changeover applications",
  },
  20109: { 1: "Fresh air", 2: "Supply Air", 3: "Discharge Air", 4: "Extract Air" },
  20110: { 1: "Heat Stage A On/Off", 2: "Heat Stage A Proportional", 3: "Heat Stage B Proportional" },
  20111: { 0: "not running", 1: "permanently running", 2: "running in intervals" },
  20112: { 0: "autonomous", 1: "master", 2: "slave" },
  20113: { 0: "normal setpoint", 1: "alternative setpoint", 2: "building protection setpoint" },
  20114: {
    0: "Other device type",
    1: "Oil meter",
    2: "Electricity meter",
    3: "Gas meter",
    4: "Heat meter",
    5: "Steam meter",
    6: "Warm Water meter",
    7: "Water meter",
    8: "Heat cost allocator",
    10: "Cooling Load meter (outlet)",
    11: "Cooling Load meter (inlet)",
    12: "Heat (inlet)",
    13: "Heat and Cool",
    32: "breaker (electricity)",
    33: "valve (gas or water)",
    40: "waste water meter",
    41: "garbage",
    255: "void device type",
  },
  20115: { 0: "inactive", 1: "humidification", 2: "dehumidification" },
  20120: { 1: "Air Damper", 2: "VAV" },
  20121: { 0: "Backup Value", 1: "Keep Last State" },
  20122: { 0: "Position unchanged", 1: "Single close", 2: "Single open" },
  20600: {
    0: "off",
    1: "on",
    2: "no change",
    3: "value according to additional parameter",
    4: "memory function value",
    5: "updated value",
    6: "value before locking",
  },
  20601: {
    0: "off",
    1: "on",
    2: "no change",
    3: "value according to additional parameter",
    4: "last (value before bus power down)",
  },
  20602: {
    0: "0 s (no fade)",
    1: "0.7 s",
    2: "1.0 s",
    3: "1.4 s",
    4: "2.0 s",
    5: "2.8 s",
    6: "4.0 s",
    7: "5.7 s",
    8: "8.0 s",
    9: "11.3 s",
    10: "16.0 s",
    11: "22.6 s",
    12: "32.0 s",
    13: "45.3 s",
    14: "64.0 s",
    15: "90.5 s",
  },
  20603: { 0: "BlinkingDisabled", 1: "WithoutAcknowledge", 2: "BlinkingWithAcknowledge" },
  20604: { 0: "automatic light control", 1: "manual light control" },
  20605: { 1: "one PB/binary input mode", 2: "two PBs/binary inputs mode" },
  20606: {
    0: "inactive (no message sent)",
    1: "SwitchOff message sent",
    2: "SwitchOn message sent",
    3: "inverse value of InfoOnOff is sent",
  },
  20607: {
    1: "one PB/binary input; SwitchOnOff inverts on each transmission",
    2: "one PB/binary input, On / DimUp message sent",
    3: "one PB/binary input, Off / DimDown message sent",
    4: "two PBs/binary inputs mode",
  },
  20608: {
    0: "last actual value",
    1: "value according additional parameter",
    2: "last received absolute setvalue",
  },
  20609: {
    0: "automatic (resistive, capacitive or inductive)",
    1: "leading edge (inductive load)",
    2: "trailing edge (resistive or capacitive load)",
    3: "switch mode only (non-dimmable load)",
    4: "automatic once",
    5: "CFL, leading",
    6: "CFL, trailing",
    7: "LED, leading",
    8: "LED, trailing",
  },
  20610: {
    0: "undefined",
    1: "leading edge (inductive load)",
    2: "trailing edge (capacitive load)",
    3: "detection not possible or error",
    4: "calibration pending, waiting on trigger",
    5: "CFL, leading",
    6: "CFL, trailing",
    7: "LED, leading",
    8: "LED, trailing",
  },
  20611: {
    0: "Reserved, no effect",
    1: "Start Function Test (FT)",
    2: "Start Duration Test (DT)",
    3: "Start Partial Duration Test (PDT)",
    4: "Stop Test",
    5: "Reset Function Test Done Flag",
    6: "Reset Duration Test Done",
  },
  20612: {
    0: "Restore Factory Default Settings",
    1: "Goto Rest Mode",
    2: "Goto Inhibit Mode",
    3: "Re-Light / Reset Inhibit",
    4: "Reset Lamp Time",
  },
  20613: {
    0: "Reserved, no effect",
    1: "Request Converter Status",
    2: "Request Converter Test Result",
    3: "Request Battery Info",
    4: "Request Converter FT Info",
    5: "Request Converter DT Info",
    6: "Request Converter PDT Info",
    7: "Request Converter Info",
    8: "Request Converter Info Fix",
  },
  20801: { 0: "up", 1: "down", 2: "no change", 3: "value according to additional parameter", 4: "stop" },
  20802: {
    0: "up",
    1: "down",
    2: "no change",
    3: "value according to additional parameter",
    4: "stop",
    5: "updated value",
    6: "value before locking",
  },
  20803: {
    1: "one push button/binary input; MoveUpDown inverts on each transmission",
    2: "one push button/binary input, MoveUp / StepUp message sent",
    3: "one push button/binary input, MoveDown / StepDown message sent",
    4: "two push buttons/binary inputs mode",
  },
  20804: { 0: "Automatic Control", 1: "Manual Control" },
  // La especificación de los DPT remite a PID_COMM_MODE; los valores son los del maestro de ETS
  201000: {
    0: "Data Link Layer",
    1: "Data Link Layer Busmonitor",
    2: "Data Link Layer Raw Frames",
    6: "cEMI Transport Layer",
    255: "No Layer",
  },
  201001: {
    1: "PL medium Domain Address",
    2: "RF Control Octet and Serial Number or DoA",
    3: "Busmonitor Error Flags",
    4: "Relative timestamp",
    5: "Time delay",
    6: "Extended Relative Timestamp",
    7: "BiBat information",
  },
  201002: { 0: "asynchronous", 1: "asynchronous + BiBat Master", 2: "asynchronous + BiBat Slave" },
  201003: {
    0: "no filtering",
    1: "filtering by Domain Address",
    2: "filtering by KNX Serial Number table",
    3: "filtering by Domain Address and by Serial number table",
  },
  201004: { 0: "KNX TP1", 1: "KNX PL110", 2: "KNX RF", 5: "KNX IP" },
  201005: {
    1: "default function",
    2: "ON",
    3: "OFF",
    4: "Toggle",
    5: "Dimming Up Down",
    6: "Dimming Up",
    7: "Dimming Down",
    8: "On / Off",
    9: "Timed On Off",
    10: "Forced On",
    11: "Forced Off",
    12: "Shutter Up (for PB)",
    13: "Shutter Down (for PB)",
    14: "Shutter Up Down (for PB)",
    16: "Forced Up",
    17: "Forced Down",
    18: "Wind Alarm",
    19: "Rain Alarm",
    20: "HVAC Mode Comfort / Economy",
    21: "HVAC Mode Comfort / -",
    22: "HVAC Mode Economy / -",
    23: "HVAC Mode Building protection / HVAC mode auto",
    24: "Shutter Stop",
    25: "Timed Comfort Standby",
    26: "Forced Comfort",
    27: "Forced Building protection",
    28: "Scene 1",
    29: "Scene 2",
    30: "Scene 3",
    31: "Scene 4",
    32: "Scene 5",
    33: "Scene 6",
    34: "Scene 7",
    35: "Scene 8",
    36: "Absolute dimming 25 %",
    37: "Absolute dimming 50 %",
    38: "Absolute dimming 75 %",
    39: "Absolute dimming 100 %",
    40: "Shutter Up / - (for switch)",
    41: "Shutter Down / - (for switch)",
    42: "Shutter Up / Down (for switch)",
    43: "Shutter Down / Up (for switch)",
    44: "Light sensor",
    45: "System clock",
    46: "Battery status",
    47: "HVAC Mode Standby / -",
    48: "HVAC Mode Auto / -",
    49: "HVAC Mode Comfort / Standby",
    50: "HVAC Mode Building protection / -",
    51: "Timed toggle",
    52: "Dimming Absolute switch",
    53: "Scene switch",
    54: "Smoke alarm",
    55: "Sub detector",
  },
  201200: {
    0: "Breaker/Valve is closed",
    1: "Breaker/Valve is open",
    2: "Breaker/Valve is released",
    255: "invalid",
  },
  201202: {
    0: "unknown",
    1: "temperature converted",
    2: "at base condition",
    3: "at measurement condition",
  },
  201203: {
    0: "closed",
    1: "open on overload",
    2: "open on overvoltage",
    3: "open on load shedding",
    4: "open on PLC or Euridis command",
    5: "open on overheat with a current value over the maximum switching current value",
    6: "open on overheat with a current value under the maximum switching current value",
  },
  201204: { 0: "deactivated", 1: "activated without security", 2: "activated with security" },
  201205: {
    0: "New / Unlock (S-FSK) - Not Associated (G3-PLC)",
    1: "New / Lock (S-FSK) - Associated (G3-PLC)",
    2: "Registered (S-FSK) - reserved (G3-PLC)",
  },
  201206: {
    0: "no notice in progress",
    1: "notice PE1 in progress",
    2: "notice PE2 in progress",
    3: "notice PE3 in progress",
  },
  201207: { 0: "no peak event", 1: "PE1 in progress", 2: "PE2 in progress", 3: "PE3 in progress" },
  201208: { 0: "Historical", 1: "Standard" },
  201209: {
    0: "None",
    1: "Historical single-phase",
    2: "Historical three-phase",
    3: "Standard single-phase",
    4: "Standard three-phase",
  },
  23001: { 0: "off", 1: "on", 2: "off/on", 3: "on/off" },
  23002: { 0: "no alarm is used", 1: "alarm position is UP", 2: "alarm position is DOWN" },
  23003: { 0: "Up", 1: "Down", 2: "UpDown", 3: "DownUp" },
  23102: { 0: "Comfort/Economy", 1: "Comfort/Nothing", 2: "Economy/Nothing", 3: "Building prot/Auto" },
  // Modo que se envía al pulsar / al soltar
  31101: {
    0: "Comfort/Economy",
    1: "Comfort/Nothing",
    2: "Economy/Nothing",
    3: "Building prot/Auto",
    4: "Building prot/Nothing",
    5: "Auto/Nothing",
    6: "Standby/Nothing",
    7: "Comfort/Standby",
  },
} as const satisfies Record<number, DptEnumeration>;

export const DPT_ENUMERATION_IDS = Object.keys(DPT_ENUMERATIONS).map(Number) as (keyof typeof DPT_ENUMERATIONS)[];

/**
 * Enumeraciones de los DPT 20.0xx que se decodifican con su propio método. Solo están los códigos con texto propio: el
 * decodificador da "reserved" con los demás ("manufacturer specific" en 20.005).
 */
export const OWN_METHOD_ENUMERATIONS = {
  20001: { 0: "autonomous", 1: "slave", 2: "master" },
  20002: BUILDING_MODE,
  20003: OCCUPANCY_MODE,
  20004: ALARM_PRIORITY,
  20005: { 0: "normal", 1: "presence simulation", 2: "night round" },
  20006: APPLICATION_AREA,
  20007: { 1: "simple alarm", 2: "basic alarm", 3: "extended alarm" },
  20008: { 0: "disabled", 1: "enabled", 2: "auto" },
  20011: {
    0: "no fault",
    1: "general device fault",
    2: "communication fault",
    3: "configuration fault",
    4: "hardware fault",
    5: "software fault",
    6: "insufficient non-volatile memory",
    7: "insufficient volatile memory",
    8: "memory allocation size 0 received",
    9: "CRC-error",
    10: "watchdog reset detected",
    11: "invalid opcode detected",
    12: "general protection fault",
    13: "maximal table length exceeded",
    14: "undefined load command received",
    15: "Group Address Table not sorted",
    16: "invalid connection number (TSAP)",
    17: "invalid Group Object number (ASAP)",
    18: "Group Object Type exceeds limit",
  },
  20012: { 0: "no fault", 1: "sensor fault", 2: "process/controller fault", 3: "actuator fault", 4: "other fault" },
  20013: {
    0: "not active",
    1: "1 s",
    2: "2 s",
    3: "3 s",
    4: "5 s",
    5: "10 s",
    6: "15 s",
    7: "20 s",
    8: "30 s",
    9: "45 s",
    10: "1 min",
    11: "1.25 min",
    12: "1.5 min",
    13: "2 min",
    14: "2.5 min",
    15: "3 min",
    16: "5 min",
    17: "15 min",
    18: "20 min",
    19: "30 min",
    20: "1 h",
    21: "2 h",
    22: "3 h",
    23: "5 h",
    24: "12 h",
    25: "24 h",
  },
  20014: {
    0: "calm (no wind)",
    1: "light air",
    2: "light breeze",
    3: "gentle breeze",
    4: "moderate breeze",
    5: "fresh breeze",
    6: "strong breeze",
    7: "near gale / moderate gale",
    8: "fresh gale",
    9: "strong gale",
    10: "whole gale / storm",
    11: "violent storm",
    12: "hurricane",
  },
  20017: {
    0: "inactive",
    1: "digital input not inverted",
    2: "digital input inverted",
    3: "analog input 0%-100%",
    4: "temperature sensor input",
  },
  20020: { 1: "SensorConnection", 2: "ControllerConnection" },
  20021: {
    0: "Cloudless",
    1: "Sunny",
    2: "Sunshiny",
    3: "Lightly cloudy",
    4: "Scattered clouds",
    5: "Cloudy",
    6: "Heavily cloudy",
    7: "Almost overcast",
    8: "Overcast",
    9: "Sky obstructed from view",
  },
  20022: { 0: "do not send", 1: "send always", 2: "send if value changed during powerdown" },
} as const satisfies Record<number, DptEnumeration>;

/** Enumeración de un DPT que se decodifica a un texto, por número interno. undefined si el DPT no es de ese tipo */
export const DPT_ENUMERATIONS_MAP: ReadonlyMap<number, DptEnumeration> = new Map(
  Object.entries(DPT_ENUMERATIONS).map(([k, v]) => [Number(k), v]),
);

export const OWN_METHOD_ENUMERATIONS_MAP: ReadonlyMap<number, DptEnumeration> = new Map(
  Object.entries(OWN_METHOD_ENUMERATIONS).map(([k, v]) => [Number(k), v]),
);

const ENUMERATION_TABLE_MAP: ReadonlyMap<number, DptEnumeration> = new Map([
  ...DPT_ENUMERATIONS_MAP,
  ...OWN_METHOD_ENUMERATIONS_MAP,
]);

const ENUMERATION_CODES_MAP = new WeakMap<DptEnumeration, readonly number[]>();
const ENUMERATION_REVERSE_MAP = new Map<number, ReadonlyMap<string, number>>();
const ENUMERATION_EXPECTED_MAP = new Map<number, string>();

for (const [dptNum, values] of ENUMERATION_TABLE_MAP) {
  const keys = Object.keys(values);
  const codes = keys.map(Number);
  ENUMERATION_CODES_MAP.set(values, codes);

  const reverse = new Map<string, number>();
  const expectedParts: string[] = [];
  for (let i = 0; i < keys.length; i++) {
    const code = codes[i];
    const text = values[code];
    reverse.set(text, code);
    expectedParts.push(JSON.stringify(text));
  }
  ENUMERATION_REVERSE_MAP.set(dptNum, reverse);
  ENUMERATION_EXPECTED_MAP.set(dptNum, `a code or one of these texts: ${expectedParts.join(", ")}`);
}

export const enumerationTable = (dptNum: number): DptEnumeration | undefined => ENUMERATION_TABLE_MAP.get(dptNum);

export const enumerationCodes = (values: DptEnumeration): readonly number[] => {
  let codes = ENUMERATION_CODES_MAP.get(values);
  if (codes === undefined) {
    codes = Object.keys(values).map(Number);
    ENUMERATION_CODES_MAP.set(values, codes);
  }
  return codes;
};

export const enumerationReverseMap = (dptNum: number): ReadonlyMap<string, number> | undefined =>
  ENUMERATION_REVERSE_MAP.get(dptNum);

export const enumerationExpectedMessage = (dptNum: number): string | undefined => ENUMERATION_EXPECTED_MAP.get(dptNum);
