import { KnxDataDecode } from "../src/core/data/KNXDataDecode";
import { KnxDataEncoder } from "../src/core/data/KNXDataEncode";
import { DPT_ENUMERATION_IDS, OWN_METHOD_ENUMERATIONS } from "../src/core/data/KNXDataEnumerations";
import { DPT_LAYOUT_IDS } from "../src/core/data/KNXDataLayouts";
import { DPTNotFound, InvalidParametersForDpt } from "../src/errors/DPTNotFound";
import { KNXService } from "../src/connection/KNXService";
import { AllDpts } from "../src/@types/types/AllDpts";
import { DecodedDPTType } from "../src/@types/types/DecodedDPTType";
import { DPT19001, DPT235001, DPT21001 } from "../src/@types/interfaces/DPTs";

// Los octetos esperados están calculados a mano con los formatos de "KNX Standard - Datapoint Types" v02.02.01, no con
// la librería: así un reparto de bits equivocado no puede pasar por ser el mismo al codificar y al decodificar.

const bytes = (hex: string) => Buffer.from(hex, "hex");
/** Número interno de un DPT: "20.1001" -> 201001 */
const numberOf = (dpt: string) => Number(dpt.replace(".", ""));

/** El método con el que decodifica decodeThis: en 29.xxx, el que devuelve bigint */
const decodeMethod = (dpt: string): ((buffer: Buffer) => unknown) | undefined =>
  ((KnxDataDecode as any)[`asDpt${numberOf(dpt)}BigInt`] ?? (KnxDataDecode as any)[`asDpt${numberOf(dpt)}`])?.bind(
    KnxDataDecode,
  );
const encodeMethod = (dpt: string): ((data: unknown) => Buffer) | undefined =>
  (KnxDataEncoder as any)[`encodeDpt${numberOf(dpt)}`]?.bind(KnxDataEncoder);

/** Quita lo que solo añade el decodificador: la unidad y los textos de las enumeraciones */
const withoutOptional = (data: any): any => {
  if (Array.isArray(data)) return data.map(withoutOptional);
  if (typeof data !== "object" || data === null) return data;
  return Object.fromEntries(
    Object.entries(data)
      .filter(([key]) => key !== "unit" && !key.endsWith("Name"))
      .map(([key, value]) => [key, withoutOptional(value)]),
  );
};

// #region Ejemplos

/** Un DPT de un solo valor: sus octetos, lo que se codifica y lo que se decodifica */
const simple = <T extends string>(dpt: T, hex: string, data: AllDpts<T>, decoded: DecodedDPTType<T>) => ({
  dpt: dpt as string,
  hex,
  data: data as unknown,
  decoded: decoded as unknown,
});

const simpleExamples = [
  simple("4.002", "e9", { char: "é" }, "é"),
  simple("5.003", "33", 72, { value: 72, unit: "°" }),
  simple("5.004", "ff", 255, { value: 255, unit: "%" }),
  simple("5.006", "fe", 254, 254),
  simple("5.010", "ff", 255, { value: 255, unit: "counter pulses" }),
  simple("7.600", "0a8c", 2700, { value: 2700, unit: "K" }),
  simple("8.001", "8000", -32768, { value: -32768, unit: "pulses" }),
  simple("8.002", "ffff", -1, { value: -1, unit: "ms" }),
  simple("8.003", "ff9c", -1, { value: -1, unit: "s" }),
  simple("8.004", "000f", 1.5, { value: 1.5, unit: "s" }),
  simple("8.005", "003c", 60, { value: 60, unit: "s" }),
  simple("8.006", "ffc4", -60, { value: -60, unit: "min" }),
  simple("8.007", "0018", 24, { value: 24, unit: "h" }),
  simple("8.010", "7ffe", 327.66, { value: 327.66, unit: "%" }),
  simple("8.011", "ffa6", -90, { value: -90, unit: "°" }),
  simple("8.012", "0064", 100, { value: 100, unit: "m" }),
  simple("12.100", "ffffffff", 4294967295, { value: 4294967295, unit: "s" }),
  simple("12.101", "0000003c", 60, { value: 60, unit: "min" }),
  simple("12.102", "00000018", 24, { value: 24, unit: "h" }),
  simple("12.1200", "ffffffff", 4294967295, { value: 4294967295, unit: "l" }),
  simple("12.1201", "3b9ac9ff", 999999999, { value: 999999999, unit: "m³" }),
  simple("13.1200", "fffffffe", -2, { value: -2, unit: "l" }),
  simple("13.1201", "0000000a", 10, { value: 10, unit: "m³" }),
  simple("16.001", "4b4e5820e9000000000000000000", { text: "KNX é" }, "KNX é"),
  simple("17.001", "3f", 63, 63),
  simple("20.100", "03", 3, "solid state fuel"),
  simple("20.101", "03", 3, "modulating"),
  simple("20.102", "04", 4, "Building Protection"),
  simple("20.103", "04", 4, "Off/FrostProtect"),
  simple("20.104", "02", 2, "Absolute load priority"),
  simple("20.105", "14", 20, "NoDem"),
  simple("20.106", "05", 5, "EmergFire"),
  simple("20.107", "02", 2, "HeatingOnly"),
  simple("20.108", "05", 5, "Heat/Cool for changeover applications"),
  simple("20.109", "04", 4, "Extract Air"),
  simple("20.110", "03", 3, "Heat Stage B Proportional"),
  simple("20.111", "02", 2, "running in intervals"),
  simple("20.112", "02", 2, "slave"),
  simple("20.113", "02", 2, "building protection setpoint"),
  simple("20.114", "29", 41, "garbage"),
  simple("20.115", "02", 2, "dehumidification"),
  simple("20.120", "02", 2, "VAV"),
  simple("20.121", "01", 1, "Keep Last State"),
  simple("20.122", "02", 2, "Single open"),
  simple("20.600", "06", 6, "value before locking"),
  simple("20.601", "04", 4, "last (value before bus power down)"),
  simple("20.602", "0f", 15, "90.5 s"),
  simple("20.603", "02", 2, "BlinkingWithAcknowledge"),
  simple("20.604", "01", 1, "manual light control"),
  simple("20.605", "02", 2, "two PBs/binary inputs mode"),
  simple("20.606", "03", 3, "inverse value of InfoOnOff is sent"),
  simple("20.607", "04", 4, "two PBs/binary inputs mode"),
  simple("20.608", "02", 2, "last received absolute setvalue"),
  simple("20.609", "08", 8, "LED, trailing"),
  simple("20.610", "03", 3, "detection not possible or error"),
  simple("20.611", "06", 6, "Reset Duration Test Done"),
  simple("20.612", "04", 4, "Reset Lamp Time"),
  simple("20.613", "08", 8, "Request Converter Info Fix"),
  simple("20.801", "04", 4, "stop"),
  simple("20.802", "06", 6, "value before locking"),
  simple("20.803", "04", 4, "two push buttons/binary inputs mode"),
  simple("20.804", "01", 1, "Manual Control"),
  simple("20.1000", "ff", 255, "No Layer"),
  simple("20.1001", "07", 7, "BiBat information"),
  simple("20.1002", "02", 2, "asynchronous + BiBat Slave"),
  simple("20.1003", "03", 3, "filtering by Domain Address and by Serial number table"),
  simple("20.1004", "05", 5, "KNX IP"),
  simple("20.1005", "37", 55, "Sub detector"),
  simple("20.1200", "02", 2, "Breaker/Valve is released"),
  simple("20.1202", "03", 3, "at measurement condition"),
  simple("20.1203", "04", 4, "open on PLC or Euridis command"),
  simple("20.1204", "02", 2, "activated with security"),
  simple("20.1205", "02", 2, "Registered (S-FSK) - reserved (G3-PLC)"),
  simple("20.1206", "03", 3, "notice PE3 in progress"),
  simple("20.1207", "03", 3, "PE3 in progress"),
  simple("20.1208", "01", 1, "Standard"),
  simple("20.1209", "04", 4, "Standard three-phase"),
  simple("23.001", "03", 3, "on/off"),
  simple("23.002", "02", 2, "alarm position is DOWN"),
  simple("23.003", "03", 3, "DownUp"),
  simple("23.102", "03", 3, "Building prot/Auto"),
  // Ejemplo 15 de la norma
  simple("24.001", "4b4e58206973204f4b00", "KNX is OK", "KNX is OK"),
  simple("29.010", "00000000000003e8", 1000n, 1000n),
  simple("29.011", "fffffffffffffffe", -2n, -2n),
  simple("29.012", "0000000100000000", 4294967296n, 4294967296n),
  simple("31.101", "05", 5, "Auto/Nothing"),
  // Ejemplos 17 y 18 de la norma
  simple("231.001", "64654445", { language: "de", region: "DE" }, { language: "de", region: "DE" }),
  simple("231.001", "656e4742", { language: "en", region: "GB" }, { language: "en", region: "GB" }),
  simple(
    "232.600",
    "ff8001",
    { R: 255, G: 128, B: 1 },
    {
      dataBuffer: bytes("ff8001"),
      rgb: { R: 255, G: 128, B: 1 },
    },
  ),
  simple("234.001", "6465", "de", "de"),
  simple("234.002", "4742", "GB", "GB"),
];

/** Un DPT compuesto: sus octetos y lo que se decodifica, que se puede volver a codificar tal cual */
const struct = <T extends string>(dpt: T, hex: string, data: DecodedDPTType<T> & AllDpts<T>) => ({
  dpt: dpt as string,
  hex,
  data: data as unknown,
});

const DATE_TIME_HEX = "7e0c106e1e0f40c0";
/** Miércoles 16-12-2026, 14:30:15 */
const dateTime: Required<DPT19001> = {
  year: 2026,
  month: 12,
  dayOfMonth: 16,
  dayOfWeek: 3,
  dayOfWeekName: "Wednesday",
  hour: 14,
  minutes: 30,
  seconds: 15,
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

const noStatus: DPT21001 = {
  outOfService: false,
  fault: false,
  overridden: false,
  inAlarm: false,
  alarmUnAck: false,
};
/** Octeto Z8 a 0 */
const z8 = { status: noStatus, command: 0, commandName: "NormalWrite" };

const ENERGY_HEX = "fffffa240102";
const energy: DPT235001 = { activeElectricalEnergy: -1500, tariff: 1, tariffInvalid: false, energyInvalid: true };
const registersHex = (count: number) =>
  Array.from({ length: count }, (_, i) => `000000${(i + 1).toString(16).padStart(2, "0")}0${i.toString(16)}00`).join(
    "",
  );
const registers = (count: number): DPT235001[] =>
  Array.from({ length: count }, (_, i) => ({
    activeElectricalEnergy: i + 1,
    tariff: i,
    tariffInvalid: false,
    energyInvalid: false,
  }));

const structExamples = [
  struct("18.001", "85", { learn: true, scene: 5 }),
  struct("19.001", DATE_TIME_HEX, dateTime),
  struct("21.001", "15", { ...noStatus, outOfService: true, overridden: true, alarmUnAck: true }),
  struct("21.002", "02", { userStopped: false, ownIA: true, verifyMode: false }),
  struct("21.100", "23", {
    forceRequest: true,
    protection: true,
    oversupply: false,
    overrun: false,
    dhwNorm: false,
    dhwLegio: true,
    roomHComf: false,
    roomHMax: false,
  }),
  struct("21.101", "01", { forceRequest: true }),
  struct("21.102", "92", {
    fault: false,
    statusEco: true,
    tempFlowLimit: false,
    tempReturnLimit: false,
    statusMorningBoost: true,
    statusStartOptim: false,
    statusStopOptim: false,
    summerMode: true,
  }),
  struct("21.103", "02", { fault: false, sdhwLoadActive: true, solarLoadSufficient: false }),
  struct("21.104", "06", { oil: false, gas: true, solidState: true }),
  struct("21.105", "01", { fault: true }),
  struct("21.106", "0a", { fault: false, fanActive: true, heat: false, cool: true }),
  struct("21.601", "24", {
    loadDetectionError: false,
    undervoltage: false,
    overcurrent: true,
    underload: false,
    defectiveLoad: false,
    lampFailure: true,
    overheat: false,
  }),
  struct("21.1000", "03", { asynchronous: true, biBatMaster: true, biBatSlave: false }),
  struct("21.1001", "01", { domainAddress: true, serialNumber: false, domainAddressAndSerialNumber: false }),
  struct("21.1002", "01", { securityFailure: true }),
  struct("21.1010", "83", { channels: [true, true, false, false, false, false, false, true] }),
  struct("21.1200", "02", { contacts: [false, true, false, false, false, false, false, false] }),
  struct("21.1201", "03", { phases: [true, true, false] }),
  struct("22.100", "008a", {
    fault: false,
    dhwLoadActive: true,
    legioProtActive: false,
    dhwPushActive: true,
    otherEnergySourceActive: false,
    solarEnergyOnly: false,
    solarEnergySupport: false,
    tempOptimShiftActive: true,
  }),
  struct("22.101", "5101", {
    fault: true,
    statusEcoH: false,
    tempFlowLimit: false,
    tempReturnLimit: false,
    statusMorningBoostH: false,
    statusStartOptim: false,
    statusStopOptim: false,
    heatingDisabled: false,
    heating: true,
    statusEcoC: false,
    statusPreCool: false,
    coolingDisabled: false,
    dewPointStatus: true,
    frostAlarm: false,
    overheatAlarm: true,
  }),
  struct("22.1000", "0032", { tp1: true, pl110: false, rf: true, knxIp: true }),
  struct("22.1010", "0201", { channels: Array.from({ length: 16 }, (_, i) => i === 0 || i === 9) }),
  struct("25.1000", "31", { busy: 3, nak: 1 }),
  struct("26.001", "4a", { inactive: true, scene: 10 }),
  struct("30.1010", "020001", { channels: Array.from({ length: 24 }, (_, i) => i === 0 || i === 17) }),
  struct("200.100", "0100", { value: true, ...z8 }),
  struct("200.101", "0002", {
    value: false,
    status: { ...noStatus, fault: true },
    command: 2,
    commandName: "Release",
  }),
  struct("201.100", "0100", { value: 1, valueName: "Comfort", ...z8 }),
  struct("201.102", "0400", { value: 4, valueName: "Off/FrostProtect", ...z8 }),
  struct("201.104", "1100", { value: 17, valueName: "Emergency Steam Mode", ...z8 }),
  struct("201.105", "0300", { value: 3, valueName: "enable both stages", ...z8 }),
  struct("201.107", "0100", { value: 1, valueName: "Building not used", ...z8 }),
  struct("201.108", "0200", { value: 2, valueName: "not occupied", ...z8 }),
  struct("201.109", "0500", { value: 5, valueName: "EmergFire", ...z8 }),
  struct("202.001", "ff00", { value: 255, unit: "%", ...z8 }),
  struct("202.002", "c800", { value: 200, unit: "counter pulses", ...z8 }),
  struct("203.002", "03e800", { value: 1000, unit: "ms", ...z8 }),
  struct("203.003", "04d200", { value: 12.34, unit: "s", ...z8 }),
  struct("203.004", "007b00", { value: 12.3, unit: "s", ...z8 }),
  struct("203.005", "0e1000", { value: 3600, unit: "s", ...z8 }),
  struct("203.006", "05a000", { value: 1440, unit: "min", ...z8 }),
  struct("203.007", "223800", { value: 8760, unit: "h", ...z8 }),
  struct("203.011", "009600", { value: 1.5, unit: "l/h", ...z8 }),
  struct("203.012", "01f400", { value: 500, unit: "pulses", ...z8 }),
  struct("203.013", "001900", { value: 0.25, unit: "µA", ...z8 }),
  struct("203.014", "001800", { value: 24, unit: "kW", ...z8 }),
  struct("203.015", "4f2900", { value: 1013.25, unit: "mbar", ...z8 }),
  struct("203.017", "04e200", { value: 12.5, unit: "%", ...z8 }),
  struct("203.100", "032000", { value: 800, unit: "ppm", ...z8 }),
  struct("203.101", "040100", { value: 10.25, unit: "m/s", ...z8 }),
  struct("203.102", "4e2000", { value: 1000, unit: "W/m²", ...z8 }),
  struct("203.104", "01c200", { value: 450, unit: "m³/h", ...z8 }),
  struct("204.001", "9c00", { value: -100, unit: "%", ...z8 }),
  struct("205.002", "fc1800", { value: -1000, unit: "ms", ...z8 }),
  struct("205.003", "ff6a00", { value: -1.5, unit: "s", ...z8 }),
  struct("205.004", "fff100", { value: -1.5, unit: "s", ...z8 }),
  struct("205.005", "ffc400", { value: -60, unit: "s", ...z8 }),
  struct("205.006", "005a00", { value: 90, unit: "min", ...z8 }),
  struct("205.007", "ffe800", { value: -24, unit: "h", ...z8 }),
  struct("205.017", "fb1e00", { value: -12.5, unit: "%", ...z8 }),
  struct("205.100", "043300", { value: 21.5, unit: "°C", ...z8 }),
  struct("205.101", "ff8300", { value: -2.5, unit: "K", ...z8 }),
  struct("205.102", "fe3e00", { value: -450, unit: "m³/h", ...z8 }),
  struct("205.103", "ff9c00", { value: -100, unit: "ppm", ...z8 }),
  struct("206.100", "005a03", { delayTime: 90, mode: 3, modeName: "Economy" }),
  struct("206.102", "001e01", { delayTime: 30, mode: 1, modeName: "LegioProtect" }),
  struct("206.104", "003c02", { delayTime: 60, mode: 2, modeName: "not occupied" }),
  struct("206.105", "000002", { delayTime: 0, mode: 2, modeName: "Building protection" }),
  struct("207.100", "4b09", {
    prelBurner: 75,
    prelBurnerValid: true,
    fault: false,
    statusStage1: false,
    statusStage2: true,
  }),
  struct("207.101", "2801", { pwrReduction: 40, lockRequest: true, critical: false }),
  struct("207.102", "6401", { relBurnerDem: 100, stage1Control: true, stage2Control: false }),
  struct("207.104", "3203", {
    actPosDemAbs: 50,
    demValid: true,
    absLoadPriority: true,
    shiftLoadPriority: false,
    emergDem: false,
  }),
  struct("207.105", "2112", {
    actPos: 33,
    failure: false,
    manualOverride: true,
    calibrationMode: false,
    valveKick: false,
    synchronizationMode: true,
  }),
  struct("207.600", "3349", {
    actualValue: 20,
    validActualValue: true,
    locked: false,
    forced: false,
    nightModeActive: true,
    staircaseLightingFunction: false,
    dimming: false,
    localOverride: true,
    failure: false,
  }),
  struct("209.100", "0abe09", {
    tempFlowProdSegmH: 55,
    tempFlowValid: true,
    fault: false,
    summerMode: false,
    offPerm: true,
    noHeatAvailable: false,
  }),
  struct("209.101", "fe0c03", {
    tempRoomDem: -10,
    demValid: true,
    absLoadPriority: true,
    shiftLoadPriority: false,
    emergDem: false,
  }),
  struct("209.102", "017709", {
    tempFlowProdSegmC: 7.5,
    tempFlowValid: true,
    fault: false,
    offPerm: false,
    noCoolAvailable: true,
  }),
  struct("209.103", "0bb803", { tempWater: 60, tempWaterValid: true, fault: true, ctrlStatus: false }),
  struct("210.100", "08ca0221", {
    tempFlowDem: 45,
    demValid: true,
    absLoadPriority: false,
    shiftLoadPriority: false,
    maxTempLimit: false,
    minTempLimit: false,
    dhwReq: true,
    roomCtrlReq: false,
    ventReq: false,
    auxAllSeasonReq: false,
    systemPumpReq: true,
    emergDem: false,
    dhwLegioReq: false,
  }),
  struct("211.100", "5001", { energyDem: 80, contrModeAct: 1, contrModeActName: "Heat" }),
  struct("212.100", "0019ffceff83", { comfort: 0.5, standby: -1, economy: -2.5, unit: "K" }),
  struct("212.101", "041a03b60352", { comfort: 21, standby: 19, economy: 17, unit: "°C" }),
  struct("213.100", "041a03b60352015e", {
    comfort: 21,
    standby: 19,
    economy: 17,
    buildingProtection: 7,
    unit: "°C",
  }),
  struct("213.101", "0cb209c407d000fa", {
    legioProtect: 65,
    normal: 50,
    reduced: 40,
    offFrostProtect: 5,
    unit: "°C",
  }),
  struct("213.102", "0019ffceff83ff06", {
    comfort: 0.5,
    standby: -1,
    economy: -2.5,
    buildingProtection: -5,
    unit: "K",
  }),
  struct("214.100", "08ca5a23", {
    tempFlowDem: 45,
    relDemLimit: 90,
    tempFlowDemValid: true,
    stage1Enabled: true,
    stage1Forced: false,
    stage2Enable: false,
    stage2Forced: false,
    boilerEnable: true,
  }),
  struct("214.101", "01775a03", {
    tempFlowDem: 7.5,
    relDemLimit: 90,
    tempFlowDemValid: true,
    relDemLimitValid: true,
    chillerEnable: false,
  }),
  struct("215.100", "0dac230843", {
    tempBoiler: 70,
    prelBurner: 35,
    tempBoilerValid: true,
    prelBurnerValid: true,
    fault: false,
    summerMode: false,
    offPerm: false,
    noHeatAvailable: false,
    statusBurnerStage1Enable: true,
    statusBurnerStage2Enable: false,
    reqNextStage: false,
    reqNextBoiler: false,
    reducedAvailability: false,
    chimneySweep: true,
  }),
  struct("215.101", "012c230047", {
    tempChiller: 6,
    prelChiller: 35,
    tempChillerValid: true,
    prelChillerValid: true,
    status: true,
    fault: false,
    offPerm: false,
    reqNextStage: false,
    reqNextChiller: true,
    reducedAvailability: false,
  }),
  struct("216.100", "00183c0302", {
    pnom: 24,
    bstageLimit: 60,
    burnerType: 3,
    burnerTypeName: "modulating",
    oil: false,
    gas: true,
    solidState: false,
  }),
  struct("217.001", "0883", { magic: 1, version: 2, revision: 3 }),
  struct("218.001", "fffffc1800", { value: -1000, unit: "l", ...z8 }),
  struct("218.002", "00003a9800", { value: 1.5, unit: "m³/h", ...z8 }),
  struct("219.001", "07000b010903", {
    logNumber: 7,
    alarmPriority: 0,
    alarmPriorityName: "High",
    applicationArea: 11,
    applicationAreaName: "HVAC Hot Water Heating",
    errorClass: 1,
    ackSup: true,
    timeStampSup: false,
    alarmTextSup: false,
    errorCodeSup: true,
    inAlarm: true,
    alarmUnAck: true,
    locked: false,
  }),
  struct("220.100", "003c041a", { delayTime: 60, temp: 21 }),
  struct("221.001", "00c589abcdef", { manufacturerCode: 197, incrementedNumber: 0x89abcdef }),
  struct("222.100", "0c33076c7fff", { comfort: 21.5, standby: 19, economy: null, unit: "°C" }),
  struct("222.101", "0032879c8706", { comfort: 0.5, standby: -1, economy: -2.5, unit: "K" }),
  struct("223.100", "9c0100", {
    energyDem: -100,
    contrModeAct: 1,
    contrModeActName: "Heat",
    hvacEmergMode: 0,
    hvacEmergModeName: "Normal",
  }),
  struct("224.100", "04b0041a0004", {
    tempSetpCooling: 24,
    tempSetpHeating: 21,
    contrModeAct: 0,
    contrModeActName: "Auto",
    hvacEmergMode: 4,
    hvacEmergModeName: "EmergShutdown",
  }),
  // Los ejemplos de la norma para 225.001 (25 %/s) y 225.002 (15 ms por paso)
  struct("225.001", "0028ff", { timePeriod: 4, percent: 100 }),
  struct("225.002", "000fff", { timePeriod: 15, percent: 100 }),
  struct("225.003", "007802", { delayTime: 120, tariff: 2 }),
  struct("229.001", "0001e2401300", { countVal: 123456, valInfField: 19, valInfFieldName: "0.001 m³", ...z8 }),
  struct("230.1000", "2c2d00bc614e3607", { manufactId: 0x2c2d, identNumber: 12345678, version: 54, medium: 7 }),
  struct("235.001", ENERGY_HEX, energy),
  struct("236.001", "a5", { deactivation: true, priority: 2, mode: 5 }),
  struct("237.600", "054c", {
    address: 12,
    group: true,
    read: false,
    lampFailure: true,
    ballastFailure: false,
    convertorError: true,
  }),
  struct("238.001", "85", { storageDisabled: true, inactive: false, scene: 5 }),
  struct("239.001", "3301", { setValue: 20, channelActive: true }),
  struct("240.800", "66ff01", {
    heightPosition: 40,
    slatsPosition: 100,
    validHeightPos: true,
    validSlatsPos: false,
  }),
  struct("241.800", "6633410a", {
    heightPosition: 40,
    slatsPosition: 20,
    upperEndPos: false,
    lowerEndPos: true,
    lowerPredefPos: false,
    targetReached: true,
    targetHPosRestrict: false,
    targetSPosRestrict: false,
    weatherAlarm: false,
    forced: false,
    locked: true,
    localOverride: false,
    failure: false,
    validHeightPos: true,
    validSlatsPos: false,
  }),
  struct("242.600", "333366663302", { x: 0.2, y: 0.4, brightness: 20, colourValid: true, brightnessValid: false }),
  struct("243.600", "007d333366663302", {
    timePeriod: 12.5,
    x: 0.2,
    y: 0.4,
    brightness: 20,
    colourValid: true,
    brightnessValid: false,
  }),
  struct("244.600", "5262", {
    converterMode: 5,
    converterModeName: "Emergency mode active",
    hardwiredInhibitActive: false,
    hardwiredSwitchOn: true,
    functionTestPending: 1,
    functionTestPendingName: "No test pending",
    durationTestPending: 2,
    durationTestPendingName: "Test pending",
    partialDurationTestPending: 0,
    partialDurationTestPendingName: "Unknown",
    converterFailure: 2,
    converterFailureName: "Failure detected",
  }),
  struct("246.600", "02fe", {
    batteryFailure: false,
    batteryDurationFailure: true,
    batteryFullyCharged: false,
    batteryChargeLevel: 254,
  }),
  struct("247.600", `${DATE_TIME_HEX}00a8005a`, {
    startDateTime: dateTime,
    autoTestInterval: 168,
    lastTestDuration: 90,
  }),
  struct("248.600", "010afe5a89", {
    infoValid: 1,
    infoValidName: "Converter information is valid",
    emMinLevel: 10,
    emMaxLevel: 254,
    ratedDur: 90,
    integralEmergencyControlGear: true,
    maintainedControlGear: false,
    switchedMaintainedControlGear: false,
    autoTestCapability: true,
    adjustableEmergencyLevel: false,
    hardwiredInhibitSupported: false,
    physicalSelectionSupported: false,
    relightInRestModeSupported: true,
  }),
  struct("249.600", "000f0a8ccc03", {
    timePeriod: 1.5,
    colourTemperature: 2700,
    brightness: 80,
    timePeriodValid: false,
    colourTemperatureValid: true,
    brightnessValid: true,
  }),
  struct("252.600", "0d0308070c", {
    increaseR: true,
    stepR: 5,
    increaseG: false,
    stepG: 3,
    increaseB: true,
    stepB: 0,
    increaseW: false,
    stepW: 7,
    validR: true,
    validG: true,
    validB: false,
    validW: false,
  }),
  struct("253.600", "010a0f04", {
    increaseSaturation: false,
    stepSaturation: 1,
    increaseColour: true,
    stepColour: 2,
    increaseBrightness: true,
    stepBrightness: 7,
    validSaturation: true,
    validColour: false,
    validBrightness: false,
  }),
  struct("254.600", "090200", {
    increaseR: true,
    stepR: 1,
    increaseG: false,
    stepG: 2,
    increaseB: false,
    stepB: 0,
  }),
  struct("255.001", "c293000041300000", { longitude: -73.5, latitude: 11 }),
  struct("256.001", `${DATE_TIME_HEX}7e0c1078000040c0`, {
    start: dateTime,
    stop: { ...dateTime, hour: 24, minutes: 0, seconds: 0 },
  }),
  struct("257.1200", "3f800000c00000003f000000", { phase1: 1, phase2: -2, phase3: 0.5, unit: "A" }),
  struct("257.1201", "43660000c00000003f000000", { phase1: 230, phase2: -2, phase3: 0.5, unit: "V" }),
  struct("257.1202", "3f800000c00000003f000000", { phase1: 1, phase2: -2, phase3: 0.5, unit: "VA" }),
  struct("265.001", `${DATE_TIME_HEX}01`, { dateTime, value: true }),
  struct("265.005", `${DATE_TIME_HEX}00`, { dateTime, value: false }),
  struct("265.009", `${DATE_TIME_HEX}01`, { dateTime, value: true }),
  struct("265.011", `${DATE_TIME_HEX}01`, { dateTime, value: true }),
  struct("265.012", `${DATE_TIME_HEX}01`, { dateTime, value: true }),
  struct("265.1200", `${DATE_TIME_HEX}01`, { dateTime, value: true }),
  struct("265.1201", `${DATE_TIME_HEX}01`, { dateTime, value: true }),
  struct("266.027", `${DATE_TIME_HEX}43660000`, { dateTime, value: 230, unit: "V" }),
  struct("266.056", `${DATE_TIME_HEX}43660000`, { dateTime, value: 230, unit: "W" }),
  struct("266.080", `${DATE_TIME_HEX}43660000`, { dateTime, value: 230, unit: "VA" }),
  struct("267.001", `${DATE_TIME_HEX}4b4e5820c3a900`, { dateTime, text: "KNX é" }),
  struct("268.1203", `${DATE_TIME_HEX}04`, { dateTime, value: 4, valueName: "open on PLC or Euridis command" }),
  struct("268.1204", `${DATE_TIME_HEX}02`, { dateTime, value: 2, valueName: "activated with security" }),
  struct("268.1205", `${DATE_TIME_HEX}01`, {
    dateTime,
    value: 1,
    valueName: "New / Lock (S-FSK) - Associated (G3-PLC)",
  }),
  struct("268.1206", `${DATE_TIME_HEX}01`, { dateTime, value: 1, valueName: "notice PE1 in progress" }),
  struct("269.1200", `${DATE_TIME_HEX}${ENERGY_HEX}`, { dateTime, ...energy }),
  struct("270.1200", `${DATE_TIME_HEX}3f800000c00000003f000000`, {
    dateTime,
    phase1: 1,
    phase2: -2,
    phase3: 0.5,
    unit: "A",
  }),
  struct("270.1201", `${DATE_TIME_HEX}43660000c00000003f000000`, {
    dateTime,
    phase1: 230,
    phase2: -2,
    phase3: 0.5,
    unit: "V",
  }),
  struct("270.1202", `${DATE_TIME_HEX}3f800000c00000003f000000`, {
    dateTime,
    phase1: 1,
    phase2: -2,
    phase3: 0.5,
    unit: "VA",
  }),
  struct("271.1200", "261e0028031621", {
    day: 1,
    dayName: "Monday",
    hour: 6,
    minutes: 30,
    seconds: 0,
    itemNumber: 2,
    totalNumberOfItems: 8,
    tariff: 3,
    dayProfile: 5,
    dryContact: 2,
    dryContactName: "open",
    virtualContacts: [true, false, false, false, false, true, false],
  }),
  struct("272.600", "0200641388ff0c", {
    infoValid: 2,
    infoValidName: "Converter information is invalid",
    lampEmergencyTime: 100,
    lampTotalOperationTime: 5000,
    emLevel: 255,
    daliShortAddress: 12,
  }),
  struct("273.001", "0f003ccc0c33879c", {
    delayTimeValid: true,
    probabilityValid: true,
    maximumValid: true,
    minimumValid: true,
    delayTime: 60,
    probability: 80,
    maximum: 21.5,
    minimum: -1,
    unit: "°C",
  }),
  ...(
    [
      ["273.002", "m/s"],
      ["273.003", "%"],
      ["273.004", "%"],
      ["273.005", "ppm"],
      ["273.006", "µg/m³"],
      ["273.007", "W/m²"],
    ] as const
  ).map(([dpt, unit]) =>
    struct(dpt, "0a003c000c337fff", {
      delayTimeValid: true,
      probabilityValid: false,
      maximumValid: true,
      minimumValid: false,
      delayTime: 60,
      probability: 0,
      maximum: 21.5,
      minimum: null,
      unit,
    }),
  ),
  struct("274.001", "0e003ccc3300", {
    delayTimeValid: true,
    probabilityValid: true,
    maximumValid: true,
    minimumValid: false,
    delayTime: 60,
    probability: 80,
    maximum: 72,
    minimum: 0,
    unit: "°",
  }),
  struct("276.1200", "3366ff0a", {
    dutyCycle1: 20,
    dutyCycle2: 40,
    dutyCycle3: 100,
    dutyCycleAlarm1: false,
    dutyCycleAlarm2: true,
    dutyCycleAlarm3: false,
    update: true,
    ticAlarm: false,
  }),
  struct("277.1200", `424153450000000000000000${registersHex(4)}`, { text: "BASE", registers: registers(4) }),
  struct("278.1200", `424153450000000000000000${registersHex(5)}`, { text: "BASE", registers: registers(5) }),
  struct("279.1200", `424153450000000000000000${registersHex(6)}`, { text: "BASE", registers: registers(6) }),
  struct("280.1200", `424153450000000000000000${registersHex(11)}`, { text: "BASE", registers: registers(11) }),
  struct("281.1200", `${DATE_TIME_HEX}424153450000000000000000${registersHex(4)}`, {
    dateTime,
    text: "BASE",
    registers: registers(4),
  }),
  struct("282.1200", `${DATE_TIME_HEX}424153450000000000000000${registersHex(5)}`, {
    dateTime,
    text: "BASE",
    registers: registers(5),
  }),
  struct("283.1200", `${DATE_TIME_HEX}424153450000000000000000${registersHex(6)}`, {
    dateTime,
    text: "BASE",
    registers: registers(6),
  }),
  struct("284.1200", `${DATE_TIME_HEX}424153450000000000000000${registersHex(11)}`, {
    dateTime,
    text: "BASE",
    registers: registers(11),
  }),
];

// #endregion

describe("DPT with a single value", () => {
  test.each(simpleExamples)("$dpt encodes $hex", ({ dpt, hex, data }) => {
    expect(KnxDataEncoder.encodeThis(dpt, data as never).toString("hex")).toBe(hex);
    expect(encodeMethod(dpt)?.(data).toString("hex")).toBe(hex);
    // Los datos también se pueden envolver en { value }, salvo los que ya son un objeto
    if (typeof data !== "object") {
      expect(KnxDataEncoder.encodeThis(dpt, { value: data } as never).toString("hex")).toBe(hex);
      expect(encodeMethod(dpt)?.({ value: data }).toString("hex")).toBe(hex);
    }
  });

  test.each(simpleExamples)("$dpt decodes $hex", ({ dpt, hex, decoded }) => {
    expect(KnxDataDecode.decodeThis(dpt, bytes(hex))).toEqual(decoded);
    // 16.001 se decodifica con el método de 16.000
    if (dpt !== "16.001") expect(decodeMethod(dpt)?.(bytes(hex))).toEqual(decoded);
  });
});

describe("DPT with several fields", () => {
  test.each(structExamples)("$dpt encodes $hex", ({ dpt, hex, data }) => {
    expect(KnxDataEncoder.encodeThis(dpt, data as never).toString("hex")).toBe(hex);
    expect(KnxDataEncoder.encodeThis(dpt, withoutOptional(data) as never).toString("hex")).toBe(hex);
    expect(encodeMethod(dpt)?.(data).toString("hex")).toBe(hex);
  });

  test.each(structExamples)("$dpt decodes $hex", ({ dpt, hex, data }) => {
    expect(KnxDataDecode.decodeThis(dpt, bytes(hex))).toEqual(data);
    expect(decodeMethod(dpt)?.(bytes(hex))).toEqual(data);
  });
});

describe("Coverage of the standard", () => {
  // Todos los DPT de la norma, salvo los marcados como "legacy"
  const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const standard: Record<number, number[]> = {
    1: [...numbers(1, 19), ...numbers(21, 24), 100, 1200, 1201],
    2: numbers(1, 12),
    3: [7, 8],
    4: [1, 2],
    5: [1, 3, 4, 5, 6, 10],
    6: [1, 10, 20],
    7: [...numbers(1, 7), ...numbers(10, 13), 600],
    8: [...numbers(1, 7), 10, 11, 12],
    9: [...numbers(1, 11), ...numbers(20, 30)],
    10: [1],
    11: [1],
    12: [1, 100, 101, 102, 1200, 1201],
    13: [1, 2, ...numbers(10, 16), 100, 1200, 1201],
    14: [...numbers(0, 80), 1200, 1201],
    15: [0],
    16: [0, 1],
    17: [1],
    18: [1],
    19: [1],
    20: [
      ...numbers(1, 8),
      ...numbers(11, 14),
      17,
      ...numbers(20, 22),
      ...numbers(100, 115),
      ...numbers(120, 122),
      ...numbers(600, 613),
      ...numbers(801, 804),
      ...numbers(1000, 1005),
      1200,
      ...numbers(1202, 1209),
    ],
    21: [1, 2, ...numbers(100, 106), 601, 1000, 1001, 1002, 1010, 1200, 1201],
    22: [100, 101, 1000, 1010],
    23: [1, 2, 3, 102],
    24: [1],
    25: [1000],
    26: [1],
    27: [1],
    28: [1],
    29: [10, 11, 12],
    30: [1010],
    31: [101],
    200: [100, 101],
    201: [100, 102, 104, 105, 107, 108, 109],
    202: [1, 2],
    203: [...numbers(2, 7), ...numbers(11, 15), 17, 100, 101, 102, 104],
    204: [1],
    205: [...numbers(2, 7), 17, ...numbers(100, 103)],
    206: [100, 102, 104, 105],
    207: [100, 101, 102, 104, 105, 600],
    209: numbers(100, 103),
    210: [100],
    211: [100],
    212: [100, 101],
    213: [100, 101, 102],
    214: [100, 101],
    215: [100, 101],
    216: [100],
    217: [1],
    218: [1, 2],
    219: [1],
    220: [100],
    221: [1],
    222: [100, 101],
    223: [100],
    224: [100],
    225: [1, 2, 3],
    229: [1],
    230: [1000],
    231: [1],
    232: [600],
    234: [1, 2],
    235: [1],
    236: [1],
    237: [600],
    238: [1, 600],
    239: [1],
    240: [800],
    241: [800],
    242: [600],
    243: [600],
    244: [600],
    245: [600],
    246: [600],
    247: [600],
    248: [600],
    249: [600],
    250: [600],
    251: [600],
    252: [600],
    253: [600],
    254: [600],
    255: [1],
    256: [1],
    257: [1200, 1201, 1202],
    265: [1, 5, 9, 11, 12, 1200, 1201],
    266: [27, 56, 80],
    267: [1],
    268: [1203, 1204, 1205, 1206],
    269: [1200],
    270: [1200, 1201, 1202],
    271: [1200],
    272: [600],
    273: numbers(1, 7),
    274: [1],
    276: [1200],
    277: [1200],
    278: [1200],
    279: [1200],
    280: [1200],
    281: [1200],
    282: [1200],
    283: [1200],
    284: [1200],
  };
  const ids = Object.entries(standard).flatMap(([main, subs]) =>
    subs.map((sub) => `${main}.${String(sub).padStart(3, "0")}`),
  );

  const errorOf = (action: () => unknown) => {
    try {
      action();
    } catch (error) {
      return error;
    }
    return undefined;
  };

  test("the standard has 454 DPT", () => {
    expect(new Set(ids).size).toBe(454);
  });

  test.each(ids)("%s can be encoded and decoded", (dpt) => {
    // A un DPT conocido un objeto vacío le parece un dato inválido
    expect(errorOf(() => KnxDataEncoder.encodeThis(dpt, {} as never))).toBeInstanceOf(InvalidParametersForDpt);
    expect(errorOf(() => KnxDataDecode.decodeThis(dpt, Buffer.alloc(14)))).not.toBeInstanceOf(DPTNotFound);
  });

  test("the DPT of the tables have a method in both classes and an example in this file", () => {
    const examples = new Set([...simpleExamples, ...structExamples].map(({ dpt }) => numberOf(dpt)));
    for (const dpt of [...DPT_ENUMERATION_IDS, ...DPT_LAYOUT_IDS]) {
      expect((KnxDataDecode as any)[`asDpt${dpt}`]).toBeInstanceOf(Function);
      expect((KnxDataEncoder as any)[`encodeDpt${dpt}`]).toBeInstanceOf(Function);
      expect(examples).toContain(dpt);
    }
  });

  test("dptEnum has no duplicates", () => {
    expect(new Set(KnxDataDecode.dptEnum).size).toBe(KnxDataDecode.dptEnum.length);
    expect(new Set(KnxDataEncoder.dptEnum).size).toBe(KnxDataEncoder.dptEnum.length);
  });
});

describe("DPT numbers", () => {
  test("subtypes of four digits have their own number", () => {
    expect(KnxDataEncoder.dptEnumStr("20.1001")).toBe(201001);
    expect(KnxDataDecode.decodeThis(201001, bytes("01"))).toBe("PL medium Domain Address");
    expect(KnxDataDecode.decodeThis("265.1200", bytes(`${DATE_TIME_HEX}01`))).toEqual({ dateTime, value: true });
    expect(KnxDataDecode.decodeThis(2651200, bytes(`${DATE_TIME_HEX}01`))).toEqual({ dateTime, value: true });
  });

  test("subtypes of four digits without their own treatment use their main type", () => {
    expect(KnxDataDecode.decodeThis("1.1200", bytes("01"))).toBe(true);
    expect(KnxDataEncoder.encodeThis("1.1201", true)).toEqual(bytes("01"));
    expect(KnxDataDecode.decodeThis("14.1200", bytes("43660000"))).toBe(230);
    expect(KnxDataEncoder.encodeThis("14.1201", 230)).toEqual(bytes("43660000"));
  });

  test.each(["201.001", "20.1100", "2.1001", "22.1001", "21.107", "9999.001", "x", "5.", ""])(
    "%p is not a DPT",
    (dpt) => {
      expect(() => KnxDataDecode.decodeThis(dpt, Buffer.alloc(8))).toThrow(DPTNotFound);
      expect(() => KnxDataEncoder.encodeThis(dpt, 1 as never)).toThrow(DPTNotFound);
    },
  );

  test("main types 12 and 13 work in both directions", () => {
    expect(KnxDataDecode.decodeThis("12", bytes("ffffffff"))).toBe(4294967295);
    expect(KnxDataEncoder.encodeThis("12", 4294967295)).toEqual(bytes("ffffffff"));
    expect(KnxDataDecode.decodeThis("13", bytes("fffffffe"))).toBe(-2);
    expect(KnxDataEncoder.encodeThis("13", -2)).toEqual(bytes("fffffffe"));
  });

  test("only the DPT of six bits or less travel in the APCI octet", () => {
    for (const dpt of ["1.001", "1.1200", "2.001", "3.007", "23.001", "31.101", 1, 11200, 23102]) {
      expect(KnxDataEncoder.isShortDpt(dpt)).toBe(true);
    }
    for (const dpt of ["4.001", "17.001", "20.102", "20.1001", "21.001", "200.100", "231.001", 201001, 2301000, null]) {
      expect(KnxDataEncoder.isShortDpt(dpt)).toBe(false);
    }
  });
});

describe("Decoding of unusual data", () => {
  test("reserved values of the enumerations", () => {
    expect(KnxDataDecode.asDpt20102(bytes("05"))).toBe("reserved");
    expect(KnxDataDecode.asDpt201100(bytes("0500"))).toMatchObject({ value: 5, valueName: "reserved" });
    // 12 es un modo en 20.105 y 201.104, pero en 211.100 está reservado
    expect(KnxDataDecode.asDpt20105(bytes("0c"))).toBe("Maximum Heating Mode");
    expect(KnxDataDecode.asDpt211100(bytes("000c"))).toMatchObject({ contrModeActName: "reserved" });
  });

  test("the short DPT ignore the bits of the octet that are not theirs", () => {
    expect(KnxDataDecode.asDpt23001(bytes("fe"))).toBe("off/on");
    expect(KnxDataDecode.asDpt31101(bytes("fe"))).toBe("Standby/Nothing");
  });

  test("the reserved bits are ignored", () => {
    expect(KnxDataDecode.asDpt18001(bytes("c5"))).toEqual({ learn: true, scene: 5 });
    expect(KnxDataDecode.asDpt26001(bytes("ca"))).toEqual({ inactive: true, scene: 10 });
    expect(KnxDataDecode.asDpt21002(bytes("fa"))).toEqual({ userStopped: false, ownIA: true, verifyMode: false });
  });

  test("the bytes after the DPT are ignored and the missing ones are an error", () => {
    expect(KnxDataDecode.asDpt217001(bytes("0883ff"))).toEqual({ magic: 1, version: 2, revision: 3 });
    expect(() => KnxDataDecode.decodeThis("213.100", bytes("041a03b60352"))).toThrow("Not enough data");
    expect(() => KnxDataDecode.decodeThis("19.001", bytes("7e0c106e1e0f40"))).toThrow("Not enough data");
  });

  test("special values", () => {
    // 7FFFh es "dato inválido" en 8.010
    expect(() => KnxDataDecode.asDpt8010(bytes("7fff"))).toThrow();
    // 255 está reservado en 5.006 y el mensaje se tiene que ignorar
    expect(() => KnxDataDecode.decodeThis("5.006", bytes("ff"))).toThrow();
    expect(KnxDataDecode.asDpt222100(bytes("7fff7fff7fff"))).toEqual({
      comfort: null,
      standby: null,
      economy: null,
      unit: "°C",
    });
  });

  test("the language and the region always have the same case", () => {
    expect(KnxDataDecode.asDpt234001(bytes("4445"))).toBe("de");
    expect(KnxDataDecode.asDpt234002(bytes("6465"))).toBe("DE");
    expect(KnxDataDecode.asDpt231001(bytes("44456465"))).toEqual({ language: "de", region: "DE" });
  });
});

describe("Validation of the data to encode", () => {
  const exampleOf = (dpt: string) => structExamples.find((example) => example.dpt === dpt)!.data as object;
  const invalid: [string, unknown][] = [
    // Valores reservados
    ["20.102", 5],
    ["20.101", 0],
    ["23.001", 4],
    ["211.100", { energyDem: 0, contrModeAct: 12 }],
    // Fuera de rango
    ["5.006", 255],
    ["8.010", 327.67],
    ["17.001", 64],
    ["17.001", 1.5],
    ["204.001", { value: 101, command: 0 }],
    ["209.100", { ...exampleOf("209.100"), tempFlowProdSegmH: -274 }],
    ["222.100", { ...exampleOf("222.100"), standby: -274 }],
    ["25.1000", { busy: 4, nak: 0 }],
    ["221.001", { manufacturerCode: 1.5, incrementedNumber: 0 }],
    ["237.600", { ...exampleOf("237.600"), address: 16 }],
    ["231.001", { language: "deu", region: "DE" }],
    ["234.001", "deu"],
    ["234.002", "D1"],
    // Campos que faltan o con otro tipo
    ["213.100", null],
    ["213.100", undefined],
    ["213.100", { comfort: 21, standby: 19, economy: 17 }],
    ["21.001", { ...noStatus, fault: 1 }],
    ["201.100", { value: "1", command: 0 }],
    // Listas con otra longitud
    ["21.1010", { channels: [true, false, false, false, false, false, false] }],
    [
      "271.1200",
      { ...exampleOf("271.1200"), virtualContacts: [true, false, false, false, false, false, false, false] },
    ],
    ["277.1200", { text: "BASE", registers: registers(3) }],
    // Textos
    ["24.001", "1 €"],
    ["277.1200", { text: "MORE THAN 12 ", registers: registers(4) }],
    // Reglas entre campos
    ["19.001", { ...dateTime, minutes: 30, hour: 24 }],
    ["19.001", { ...dateTime, month: 0 }],
    ["273.001", { ...exampleOf("273.001"), maximum: -1 }],
    ["273.001", { ...exampleOf("273.001"), delayTime: 0 }],
    ["273.001", { ...exampleOf("273.001"), minimum: null }],
    // Máximo y mínimo distintos, pero iguales una vez redondeados
    ["273.001", { ...exampleOf("273.001"), maximum: 20.001, minimum: 20 }],
    ["274.001", { ...exampleOf("274.001"), maximumValid: true, minimumValid: true, maximum: 100.5, minimum: 100 }],
    ["21.1000", { asynchronous: false, biBatMaster: true, biBatSlave: false }],
    ["210.100", { ...exampleOf("210.100"), dhwReq: false, dhwLegioReq: true }],
  ];

  test.each(invalid)("%s rejects %p", (dpt, data) => {
    expect(() => KnxDataEncoder.encodeThis(dpt, data as never)).toThrow(InvalidParametersForDpt);
    expect(() => KnxDataEncoder.encodeThisOnlyVerify(dpt, data as never)).toThrow(InvalidParametersForDpt);
  });

  test("the error says where the wrong field is", () => {
    const data = { text: "BASE", registers: registers(4) };
    data.registers[2].tariff = 300;
    expect(() => KnxDataEncoder.encodeThis("277.1200", data)).toThrow("registers[2].tariff");
  });

  test("the fields that the rules do not need are free", () => {
    expect(KnxDataEncoder.encodeThis("19.001", { ...dateTime, month: 0, dayOfMonth: 0, dateInvalid: true })).toEqual(
      bytes("7e00006e1e0f48c0"),
    );
    expect(
      KnxDataEncoder.encodeThis("273.001", { ...exampleOf("273.001"), delayTimeValid: false, delayTime: 0 } as never),
    ).toEqual(bytes("070000cc0c33879c"));
    expect(KnxDataEncoder.encodeThisOnlyVerify("213.100", exampleOf("213.100") as never)).toBe(exampleOf("213.100"));
  });

  test("Z8 takes the status or the command", () => {
    const fault = { ...noStatus, fault: true };
    expect(KnxDataEncoder.encodeThis("202.001", { value: 1, status: fault })).toEqual(bytes("0102"));
    expect(KnxDataEncoder.encodeThis("202.001", { value: 1, command: 2 })).toEqual(bytes("0102"));
    expect(KnxDataEncoder.encodeThis("202.001", { value: 1, status: fault, command: 2 })).toEqual(bytes("0102"));
    expect(() => KnxDataEncoder.encodeThis("202.001", { value: 1, status: fault, command: 0 })).toThrow(
      InvalidParametersForDpt,
    );
    expect(() => KnxDataEncoder.encodeThis("202.001", { value: 1 } as never)).toThrow(InvalidParametersForDpt);
    expect(() => KnxDataEncoder.encodeThis("202.001", { value: 1, command: 7 })).toThrow(InvalidParametersForDpt);
  });

  test("the physical quantities are rounded", () => {
    expect(KnxDataEncoder.encodeThis("203.003", { value: 12.344, command: 0 })).toEqual(bytes("04d200"));
    expect(KnxDataEncoder.encodeThis("5.003", 1)).toEqual(bytes("01"));
  });
});

describe("Main types", () => {
  test("11.001 leaves the reserved bits at 0", () => {
    // Ejemplo de la norma: 18/12/2006
    expect(KnxDataEncoder.encodeThis("11.001", { day: 18, month: 12, year: 2006 })).toEqual(bytes("120c06"));
    expect(KnxDataEncoder.encodeThis("11.001", { day: 31, month: 1, year: 1990 })).toEqual(bytes("1f015a"));
  });

  test("27.001 accepts every mask", () => {
    expect(KnxDataEncoder.encodeThis("27.001", { mask: 0xffff, status: 0x8001 })).toEqual(bytes("ffff8001"));
    expect(KnxDataEncoder.encodeThis("27.001", { mask: 0x8000, status: 0 })).toEqual(bytes("80000000"));
  });

  test("28.001 ends at the first NUL", () => {
    expect(KnxDataDecode.decodeThis("28.001", bytes("4b4e5820c3a900"))).toBe("KNX é");
    expect(KnxDataDecode.decodeThis("28.001", bytes("4b4e580000"))).toBe("KNX");
    expect(KnxDataDecode.decodeThis("28.001", bytes("4b4e58"))).toBe("KNX");
    expect(() => KnxDataEncoder.encodeThis("28.001", "KNX\0IP")).toThrow(InvalidParametersForDpt);
  });

  test("9.xxx rejects the values that do not fit", () => {
    expect(KnxDataEncoder.encodeThis("9.001", -671088.64)).toEqual(bytes("f800"));
    expect(KnxDataEncoder.encodeThis("9.001", 670433.28)).toEqual(bytes("7ffe"));
    for (const value of [-700000, -671088.65, 670433.29, 700000]) {
      expect(() => KnxDataEncoder.encodeThis("9.001", value)).toThrow(InvalidParametersForDpt);
      expect(() => KnxDataEncoder.encodeDpt9(value)).toThrow();
    }
  });

  test("245.600 takes the discharge time in minutes, up to 510", () => {
    const result = { LTRF: 1, LTRD: 2, LTRP: 3, SF: 1, SD: 2, SP: 1, LDTR: 510, LPDTR: 254 };
    expect(KnxDataEncoder.encodeThis("245.600", result)).toEqual(bytes("123064" + "01fe" + "fe"));
    expect(() => KnxDataEncoder.encodeThis("245.600", { ...result, LDTR: 511 })).toThrow(InvalidParametersForDpt);
  });

  test("the integers without scale are rounded", () => {
    expect(KnxDataEncoder.encodeThis("5.010", 10.6)).toEqual(bytes("0b"));
    expect(KnxDataEncoder.encodeThis("5.004", 10.4)).toEqual(bytes("0a"));
    expect(KnxDataEncoder.encodeThis("7.600", 2700.6)).toEqual(bytes("0a8d"));
    expect(KnxDataEncoder.encodeThis("8.011", -1.6)).toEqual(bytes("fffe"));
    expect(KnxDataEncoder.encodeThis("12.100", 59.5)).toEqual(bytes("0000003c"));
    expect(KnxDataEncoder.encodeThis("13.001", -2.6)).toEqual(bytes("fffffffd"));
  });
});

describe("DPT 29", () => {
  // 2^53 + 1 no se puede representar en number
  const big = bytes("0020000000000001");

  test("decodeThis gives a bigint, without loss of precision", () => {
    // Los tipos también: si decodeThis diera number, esto no compilaría
    const typed: bigint = KnxDataDecode.decodeThis("29.010", big);
    const typedNumber: number = KnxDataDecode.asDpt29010(big);
    expect(typeof typed).toBe("bigint");
    expect(typeof typedNumber).toBe("number");
    expect(KnxDataDecode.decodeThis("29.010", big)).toBe(9007199254740993n);
    expect(KnxDataDecode.decodeThis(29, bytes("8000000000000000"))).toBe(-9223372036854775808n);
    expect(KnxDataDecode.asDpt29012BigInt(big)).toBe(9007199254740993n);
  });

  test("the methods without BigInt give a number", () => {
    expect(KnxDataDecode.asDpt29(bytes("00000000000003e8"))).toBe(1000);
    expect(KnxDataDecode.asDpt29011(bytes("fffffffffffffffe"))).toBe(-2);
    expect(KnxDataDecode.asDpt29010(big)).toBe(9007199254740992);
  });
});

describe("Enumerations", () => {
  const enumerated = [...DPT_ENUMERATION_IDS, ...Object.keys(OWN_METHOD_ENUMERATIONS).map(Number)];

  test("every decoded text can be encoded again", () => {
    for (const dpt of enumerated as never[]) {
      const values = KnxDataDecode.enumerationOf(dpt)!;
      for (const code of Object.keys(values).map(Number)) {
        const text = KnxDataDecode.decodeThis(dpt, Buffer.from([code]));
        expect(text).toBe(values[code]);
        expect(KnxDataEncoder.encodeThis(dpt, text as never)).toEqual(Buffer.from([code]));
        expect(KnxDataEncoder.encodeThis(dpt, { value: text } as never)).toEqual(Buffer.from([code]));
        expect((KnxDataEncoder as any)[`encodeDpt${dpt}`](text)).toEqual(Buffer.from([code]));
      }
    }
  });

  test("the code and the text give the same bytes", () => {
    expect(KnxDataEncoder.encodeThis("20.102", "Comfort")).toEqual(KnxDataEncoder.encodeThis("20.102", 1));
    expect(KnxDataEncoder.encodeThis(20102, { value: "Comfort" })).toEqual(bytes("01"));
    expect(KnxDataEncoder.encodeDpt20102("Building Protection")).toEqual(bytes("04"));
    expect(KnxDataEncoder.encodeThis("20.001", "slave")).toEqual(bytes("01"));
    expect(KnxDataEncoder.encodeThis("23.001", "on/off")).toEqual(bytes("03"));
    expect(KnxDataEncoder.encodeThis("31.101", "Standby/Nothing")).toEqual(bytes("06"));
    expect(KnxDataEncoder.encodeThisOnlyVerify("20.102", "Comfort")).toBe("Comfort");
  });

  test.each([
    ["20.102", "comfort"],
    ["20.102", "Comfort "],
    ["20.102", "reserved"],
    ["20.005", "manufacturer specific"],
    ["20.007", "reserved"],
    ["23.001", "OFF"],
  ])("%s rejects the text %p", (dpt, text) => {
    expect(() => KnxDataEncoder.encodeThis(dpt, text as never)).toThrow(InvalidParametersForDpt);
    expect(() => KnxDataEncoder.encodeThisOnlyVerify(dpt, text as never)).toThrow(InvalidParametersForDpt);
  });

  test("the error lists the texts", () => {
    // @ts-expect-error "Nothing" no es un texto de 20.104
    expect(() => KnxDataEncoder.encodeThis("20.104", "Nothing")).toThrow(
      '"None", "Shift load priority", "Absolute load priority"',
    );
  });

  test("enumerationOf gives the codes and texts", () => {
    expect(KnxDataDecode.enumerationOf("20.102")).toEqual({
      0: "Auto",
      1: "Comfort",
      2: "Standby",
      3: "Economy",
      4: "Building Protection",
    });
    expect(KnxDataEncoder.enumerationOf(20102)).toEqual(KnxDataDecode.enumerationOf("20.102"));
    expect(KnxDataDecode.enumerationOf("20.1001")).toEqual(KnxDataDecode.enumerationOf(201001));
    expect(KnxDataDecode.enumerationOf("20.007")).toEqual({ 1: "simple alarm", 2: "basic alarm", 3: "extended alarm" });
  });

  test("enumerationOf finds the fields of the structured DPT", () => {
    expect(KnxDataDecode.enumerationOf("201.100", "value")).toEqual(KnxDataDecode.enumerationOf("20.102"));
    expect(KnxDataDecode.enumerationOf("219.001", "alarmPriority")).toEqual(KnxDataDecode.enumerationOf("20.004"));
    expect(KnxDataDecode.enumerationOf("200.100", "command")).toMatchObject({ 0: "NormalWrite", 6: "SetToDefault" });
    expect(KnxDataDecode.enumerationOf("19.001", "dayOfWeek")).toMatchObject({ 1: "Monday", 7: "Sunday" });
    expect(KnxDataDecode.enumerationOf("247.600", "startDateTime.dayOfWeek")).toMatchObject({ 3: "Wednesday" });
  });

  test("enumerationOf gives null when there is no enumeration", () => {
    expect(KnxDataDecode.enumerationOf("9.001")).toBeNull();
    expect(KnxDataDecode.enumerationOf("201.100")).toBeNull();
    // Los tipos ya rechazan estos campos: estas llamadas comprueban lo que pasa sin TypeScript
    // @ts-expect-error status no es una enumeración
    expect(KnxDataDecode.enumerationOf("201.100", "status")).toBeNull();
    // @ts-expect-error 201.100 no tiene ese campo
    expect(KnxDataDecode.enumerationOf("201.100", "nothing")).toBeNull();
    // @ts-expect-error dayOfWeek está dentro de startDateTime
    expect(KnxDataDecode.enumerationOf("247.600", "dayOfWeek")).toBeNull();
    // @ts-expect-error 20.102 no tiene campos
    expect(KnxDataDecode.enumerationOf("20.102", "value")).toBeNull();
    expect(() => KnxDataDecode.enumerationOf("x")).toThrow(DPTNotFound);
  });

  test("the tables cannot be changed from outside", () => {
    const values = KnxDataDecode.enumerationOf("20.102") as Record<number, string>;
    expect(() => {
      values[1] = "Other";
    }).toThrow(TypeError);
    expect(KnxDataDecode.decodeThis("20.102", bytes("01"))).toBe("Comfort");
  });

  test("the types come from the tables", () => {
    // Estas líneas solo compilan si los tipos son los esperados
    const decoded: "Auto" | "Comfort" | "Standby" | "Economy" | "Building Protection" | "reserved" =
      KnxDataDecode.decodeThis("20.102", bytes("01"));
    // 23.001 cubre sus 4 códigos: nunca da "reserved"
    const onOff: "off" | "on" | "off/on" | "on/off" = KnxDataDecode.decodeThis("23.001", bytes("03"));
    const fallback: "normal" | "presence simulation" | "night round" | "manufacturer specific" =
      KnxDataDecode.asDpt20005(bytes("09"));
    expect([decoded, onOff, fallback]).toEqual(["Comfort", "on/off", "manufacturer specific"]);

    // Lo decodificado se puede volver a codificar en cuanto se descarta "reserved"
    if (decoded !== "reserved") expect(KnxDataEncoder.encodeThis("20.102", decoded)).toEqual(bytes("01"));
    expect(KnxDataEncoder.encodeThis("20.102", { value: 4 })).toEqual(bytes("04"));
    // @ts-expect-error 5 está reservado en 20.102
    expect(() => KnxDataEncoder.encodeThis("20.102", 5)).toThrow(InvalidParametersForDpt);
    // @ts-expect-error el texto tiene que ser exacto
    expect(() => KnxDataEncoder.encodeDpt20102("comfort")).toThrow(InvalidParametersForDpt);
    // @ts-expect-error 3 está reservado en 20.001
    expect(() => KnxDataEncoder.encodeThis("20.001", 3)).toThrow(InvalidParametersForDpt);
    // @ts-expect-error 0 está reservado en 20.007
    expect(() => KnxDataEncoder.encodeThis("20.007", 0)).toThrow(InvalidParametersForDpt);

    const table = KnxDataDecode.enumerationOf("20.102");
    const comfort: "Comfort" = table[1];
    const sameTable: typeof table = KnxDataEncoder.enumerationOf(20102);
    const none: null = KnxDataDecode.enumerationOf("9.001");
    const field: Readonly<Record<number, string>> = KnxDataDecode.enumerationOf("247.600", "startDateTime.dayOfWeek");
    expect([comfort, sameTable, none, field[3]]).toEqual(["Comfort", table, null, "Wednesday"]);

    // Con un DPT que solo se conoce al ejecutar, el tipo es el general
    const dynamic: string = ["20.102", "9.001"][0];
    const dynamicTable: Readonly<Record<number, string>> | null = KnxDataDecode.enumerationOf(dynamic);
    const dynamicField: Readonly<Record<number, string>> | null = KnxDataDecode.enumerationOf(dynamic, "anything");
    expect([dynamicTable, dynamicField]).toEqual([table, null]);
  });
});

describe("DPT known only at runtime", () => {
  // Un DPT que llega en un string cualquiera (de una base de datos, de un proyecto ETS...): los tipos admiten los datos
  // de cualquier DPT y el codificador los valida al ejecutar. Estas líneas solo compilan si es así
  const dpt: string = ["20.102", "9.001"][0];

  test("encodeThis accepts the data of any DPT", () => {
    expect(KnxDataEncoder.encodeThis(dpt, 1)).toEqual(bytes("01"));
    expect(KnxDataEncoder.encodeThis(dpt, "Comfort")).toEqual(bytes("01"));
    expect(KnxDataEncoder.encodeThis(dpt, { value: 4 })).toEqual(bytes("04"));
    expect(() => KnxDataEncoder.encodeThis(dpt, { day: 1, hour: 2, minutes: 3, seconds: 4 })).toThrow(
      InvalidParametersForDpt,
    );
    expect(KnxDataEncoder.encodeThisOnlyVerify(dpt, "Economy")).toBe("Economy");
    // @ts-expect-error un símbolo no es el dato de ningún DPT
    expect(() => KnxDataEncoder.encodeThis(dpt, Symbol("x"))).toThrow();
    // @ts-expect-error un Buffer solo vale si el DPT puede ser null (datos ya codificados)
    expect(() => KnxDataEncoder.encodeThis(dpt, Buffer.from([1]))).toThrow();
  });

  test("KNXService.write accepts the data of any DPT", () => {
    // Solo se comprueba que compila: no hace falta una conexión
    const write = (service: KNXService) => [
      service.write("1/1/1", dpt, 21.5),
      service.write("1/1/1", dpt, "Comfort"),
      service.write("1/1/1", dpt as string | null, Buffer.from([1])),
    ];
    expect(write).toBeInstanceOf(Function);
  });

  test("a DPT written in the code keeps its exact types", () => {
    // @ts-expect-error 9.001 espera un número
    expect(() => KnxDataEncoder.encodeThis("9.001", "x")).toThrow();
  });
});
