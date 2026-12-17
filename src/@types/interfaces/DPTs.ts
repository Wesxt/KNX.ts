// #region Interfaces of DPTs
export interface DPT1Object {
  value: boolean;
}
export type DPT1 = DPT1Object | boolean;

export interface DPT2 {
  control: 0 | 1;
  value: 0 | 1;
}
export interface DPT3 {
  control: 0 | 1;
  stepCode: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
}
export interface DPT4 {
  char: string;
}
export interface DPT5Object {
  value: number; // 0-255
}
export type DPT5 = DPT5Object | number;

export interface DPT5001Object {
  value: number; // 0-100 (Percentage)
}
export type DPT5001 = DPT5001Object | number;

export interface DPT5002Object {
  value: number; // 0-360 (Angle)
}
export type DPT5002 = DPT5002Object | number;

export interface DPT6Object {
  value: number; // -128 to 127
}
export type DPT6 = DPT6Object | number;

export interface DPT6020 {
  status: 0 | 1; // 0-1 (1 bit)
  mode: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7; // 0-7 (3 bits)
}
export interface DPT7Object {
  value: number; // 0-65535
}
export type DPT7 = DPT7Object | number;

export interface DPT8Object {
  value: number;
}
export type DPT8 = DPT8Object | number;

export interface DPT9Object {
  value: number;
}
export type DPT9 = DPT9Object | number;

export interface DPT10001 {
  day: number;
  hour: number;
  minutes: number;
  seconds: number;
}
export interface DPT11001 {
  day: number;
  month: number;
  year: number;
}
export interface DPT12001Object {
  value: number;
}
export type DPT12001 = DPT12001Object | number;

export interface DPT13001Object {
  value: number;
}
export type DPT13001 = DPT13001Object | number;

export interface DPT14Object {
  value: number;
}
export type DPT14 = DPT14Object | number;

export interface DPT15 {
  D6: number; // 0-9
  D5: number; // 0-9
  D4: number; // 0-9
  D3: number; // 0-9
  D2: number; // 0-9
  D1: number; // 0-9
  E: 0 | 1;
  P: 0 | 1;
  D: 0 | 1;
  C: 0 | 1;
  index: number; // 0-15
}
export interface DPT16 {
  text: string;
}
export interface DPT16002 {
  hex: string; // Cadena hexadecimal (por ejemplo: "4A5F3C2E1AFF")
}
export interface DPT20Object {
  value: number;
}
export type DPT20 = DPT20Object | number;
/**
 * DPT de enumeración (20.xxx, 23.xxx, 31.101): el código, o su texto tal como lo da el decodificador
 * (ej: 1 o "Comfort" en 20.102). El texto tiene que ser exacto, mayúsculas incluidas
 */
export type DPTEnumerated = DPT20 | string | { value: number | string };

export interface DPT27001 {
  mask: number; // valor entre 0 y 65535
  status: number; // valor entre 0 y 65535
}
export interface DPT28001Object {
  value: string;
}
export type DPT28001 = DPT28001Object | string;

export interface DPT29Object {
  value: bigint;
}
export type DPT29 = DPT29Object | bigint;

export interface DPT238600 {
  BF: 0 | 1;
  LF: 0 | 1;
  Addr: number; // Debe estar entre 0 y 63
}
export interface DPT245600 {
  LTRF: number; // 4 bits, 0..15
  LTRD: number; // 4 bits, 0..15
  LTRP: number; // 4 bits, 0..15
  SF: number; // 2 bits, 0..3
  SD: number; // 2 bits, 0..3
  SP: number; // 2 bits, 0..3
  LDTR: number; // 16 bits, 0..65535 (en la práctica, 0..510 min, pero se codifica en 16 bits)
  LPDTR: number; // 8 bits, 0..255
}
export interface DPT250600 {
  /** Control de Colour Temperature: 0 = decrease, 1 = increase */
  cCT: 0 | 1;
  /**
   * Step Code para Colour Temperature:
   * - 0: Break
   * - 1..7: Número de intervalos (step)
   */
  stepCodeCT: number; // 0 a 7
  /** Control de Brightness: 0 = decrease, 1 = increase */
  cB: 0 | 1;
  /**
   * Step Code para Brightness:
   * - 0: Break
   * - 1..7: Número de intervalos (step)
   */
  stepCodeB: number; // 0 a 7
  /**
   * Validez de los campos de Colour Temperature (bit 1 del octeto LSB):
   * 0: inválido, 1: válido
   */
  validCT: 0 | 1;
  /**
   * Validez de los campos de Brightness (bit 0 del octeto LSB):
   * 0: inválido, 1: válido
   */
  validB: 0 | 1;
}
export interface DPT251600 {
  R: number; // Red, valor entre 0 y 255
  G: number; // Green, valor entre 0 y 255
  B: number; // Blue, valor entre 0 y 255
  W: number; // White, valor entre 0 y 255
  mR: 0 | 1; // Validez del canal Red
  mG: 0 | 1; // Validez del canal Green
  mB: 0 | 1; // Validez del canal Blue
  mW: 0 | 1; // Validez del canal White
}
// #endregion

// #region DPT estructurados
//
// La misma interfaz describe lo que devuelve el decodificador y lo que recibe el codificador. Los campos opcionales
// (`unit` y los `...Name` con el texto de una enumeración) solo los rellena el decodificador: al codificar se ignoran.
// Los nombres son los de la especificación y en los campos booleanos true es siempre el bit a 1.

/**
 * Resultado de decodificar un DPT: lo mismo que se codifica, con los campos opcionales ya rellenos.
 */
export type DecodedDpt<T> = { [K in keyof T]-?: DecodedDpt<T[K]> };

export interface DPT17001Object {
  value: number; // Escena, 0-63 (ETS y los mandos la muestran sumando 1)
}
export type DPT17001 = DPT17001Object | number;

export interface DPT18001 {
  /** false: activar la escena. true: memorizar en ella el estado actual */
  learn: boolean;
  /** 0-63 (ETS y los mandos la muestran sumando 1) */
  scene: number;
}

/** Fecha y hora. También es un campo de los DPT 247, 256, 265 a 270 y 281 a 284 */
export interface DPT19001 {
  year: number; // 1900-2155
  month: number; // 1-12. Solo puede ser 0 con dateInvalid
  dayOfMonth: number; // 1-31. Solo puede ser 0 con dateInvalid
  dayOfWeek: number; // 0 cualquier día, 1 lunes ... 7 domingo
  dayOfWeekName?: string;
  hour: number; // 0-24. El 24 (fin del día) exige minutes y seconds a 0
  minutes: number; // 0-59
  seconds: number; // 0-59
  /** F: la información del reloj no es fiable (p. ej. tras un corte sin batería) */
  fault: boolean;
  /** WD: día laborable */
  workingDay: boolean;
  /** NWD: no se informa de workingDay */
  workingDayInvalid: boolean;
  /** NY: no se informa del año */
  yearInvalid: boolean;
  /** ND: no se informa del mes ni del día del mes */
  dateInvalid: boolean;
  /** NDoW: no se informa del día de la semana */
  dayOfWeekInvalid: boolean;
  /** NT: no se informa de la hora */
  timeInvalid: boolean;
  /** SUTI: horario de verano (la hora ya lo incluye) */
  summerTime: boolean;
  /** CLQ: reloj con señal de sincronización externa */
  externalSync: boolean;
  /** SRC: la fuente de sincronización es fiable (radio, Internet) */
  reliableSource: boolean;
}

/** Estado general. Es también el estado que lleva el octeto Z8 de los DPT de HVAC */
export interface DPT21001 {
  outOfService: boolean;
  fault: boolean;
  overridden: boolean;
  inAlarm: boolean;
  alarmUnAck: boolean;
}
export interface DPT21002 {
  userStopped: boolean;
  /** Se ha recibido un telegrama cuyo origen es la propia dirección individual */
  ownIA: boolean;
  verifyMode: boolean;
}
export interface DPT21100 {
  /** Validez del resto de los campos */
  forceRequest: boolean;
  protection: boolean;
  oversupply: boolean;
  overrun: boolean;
  dhwNorm: boolean;
  dhwLegio: boolean;
  roomHComf: boolean;
  roomHMax: boolean;
}
export interface DPT21101 {
  forceRequest: boolean;
}
export interface DPT21102 {
  fault: boolean;
  statusEco: boolean;
  tempFlowLimit: boolean;
  tempReturnLimit: boolean;
  statusMorningBoost: boolean;
  statusStartOptim: boolean;
  statusStopOptim: boolean;
  summerMode: boolean;
}
export interface DPT21103 {
  fault: boolean;
  sdhwLoadActive: boolean;
  solarLoadSufficient: boolean;
}
export interface DPT21104 {
  oil: boolean;
  gas: boolean;
  solidState: boolean;
}
export interface DPT21105 {
  fault: boolean;
}
export interface DPT21106 {
  fault: boolean;
  fanActive: boolean;
  heat: boolean;
  cool: boolean;
}
export interface DPT21601 {
  loadDetectionError: boolean;
  undervoltage: boolean;
  overcurrent: boolean;
  underload: boolean;
  defectiveLoad: boolean;
  lampFailure: boolean;
  overheat: boolean;
}
export interface DPT211000 {
  /** Siempre true: la norma no permite 0 */
  asynchronous: boolean;
  biBatMaster: boolean;
  biBatSlave: boolean;
}
export interface DPT211001 {
  domainAddress: boolean;
  serialNumber: boolean;
  domainAddressAndSerialNumber: boolean;
}
export interface DPT211002 {
  securityFailure: boolean;
}

/** Canales activos de 21.1010 (8 canales), 22.1010 (16) y 30.1010 (24) */
export interface DPTChannelActivation {
  /** Un booleano por canal: channels[0] es el canal 1 (b0) */
  channels: boolean[];
}
export interface DPT211200 {
  /** Ocho contactos secos virtuales: contacts[0] es b0. true: cerrado */
  contacts: boolean[];
}
export interface DPT211201 {
  /** Las tres fases: phases[0] es b0. true: fase presente */
  phases: boolean[];
}

export interface DPT22100 {
  fault: boolean;
  dhwLoadActive: boolean;
  legioProtActive: boolean;
  dhwPushActive: boolean;
  otherEnergySourceActive: boolean;
  solarEnergyOnly: boolean;
  solarEnergySupport: boolean;
  tempOptimShiftActive: boolean;
}
export interface DPT22101 {
  fault: boolean;
  statusEcoH: boolean;
  tempFlowLimit: boolean;
  tempReturnLimit: boolean;
  statusMorningBoostH: boolean;
  statusStartOptim: boolean;
  statusStopOptim: boolean;
  heatingDisabled: boolean;
  /** HeatCoolMode. true: calefacción. false: refrigeración */
  heating: boolean;
  statusEcoC: boolean;
  statusPreCool: boolean;
  coolingDisabled: boolean;
  /** true: alarma de punto de rocío */
  dewPointStatus: boolean;
  frostAlarm: boolean;
  overheatAlarm: boolean;
}
export interface DPT221000 {
  tp1: boolean;
  pl110: boolean;
  rf: boolean;
  knxIp: boolean;
}
export interface DPT251000 {
  busy: number; // Repeticiones por BUSY, 0-3
  nak: number; // Repeticiones por NAK, 0-3
}
export interface DPT26001 {
  /** Al revés que en 1.011: true es escena inactiva */
  inactive: boolean;
  /** 0-63 (ETS y los mandos la muestran sumando 1) */
  scene: number;
}

/**
 * Octeto Z8 que acompaña al valor en los DPT de HVAC acabados en `_Z`. En una respuesta o un informe es un estado y en
 * una escritura es una orden, y el dato no dice cuál de los dos es: el decodificador da ambas lecturas y quien conozca
 * el servicio usa la suya. Al codificar hay que dar una de las dos.
 */
export interface DPTStatusCommand {
  /**
   * Si `fault` es true y `overridden` false, el valor sin escalar es el motivo: 0 general, 1 sensor abierto, 2 sensor en
   * cortocircuito. Con `overridden` true el valor es válido
   */
  status?: DPT21001;
  /** 0 NormalWrite, 1 Override, 2 Release, 3 SetOSV, 4 ResetOSV, 5 AlarmAck, 6 SetToDefault */
  command?: number;
  commandName?: string;
}
/** 200.100 (true: calefacción) y 200.101 (true: alto) */
export interface DPT200 extends DPTStatusCommand {
  value: boolean;
}
/** 201.xxx: el valor es una enumeración */
export interface DPT201 extends DPTStatusCommand {
  value: number;
  valueName?: string;
}
/** 202.xxx, 203.xxx, 204.001, 205.xxx y 218.xxx: el valor es una medida, ya escalada a `unit` */
export interface DPT202 extends DPTStatusCommand {
  value: number;
  unit?: string;
}

/**
 * Modo que se activará dentro de un tiempo: 206.100, 206.102, 206.104 y 206.105. En 206.100 y 206.102 también puede
 * ser el modo activo, que seguirá así durante ese tiempo
 */
export interface DPT206 {
  /** Minutos que faltan, 0-65535. 0: sin definir (206.100 y 206.102) o sin próximo modo (206.104 y 206.105) */
  delayTime: number;
  mode: number;
  modeName?: string;
}
export interface DPT207100 {
  prelBurner: number; // 0-100 %
  prelBurnerValid: boolean;
  fault: boolean;
  statusStage1: boolean;
  statusStage2: boolean;
}
export interface DPT207101 {
  pwrReduction: number; // 0-100 %
  lockRequest: boolean;
  /** Type. true: la sobrecarga es crítica */
  critical: boolean;
}
export interface DPT207102 {
  relBurnerDem: number; // 0-100 %
  stage1Control: boolean;
  stage2Control: boolean;
}
export interface DPT207104 {
  actPosDemAbs: number; // 0-100 %
  demValid: boolean;
  absLoadPriority: boolean;
  shiftLoadPriority: boolean;
  emergDem: boolean;
}
export interface DPT207105 {
  actPos: number; // 0-100 %
  failure: boolean;
  manualOverride: boolean;
  calibrationMode: boolean;
  valveKick: boolean;
  synchronizationMode: boolean;
}
export interface DPT207600 {
  actualValue: number; // 0-100 %
  validActualValue: boolean;
  locked: boolean;
  forced: boolean;
  nightModeActive: boolean;
  staircaseLightingFunction: boolean;
  dimming: boolean;
  localOverride: boolean;
  failure: boolean;
}

export interface DPT209100 {
  tempFlowProdSegmH: number; // °C
  tempFlowValid: boolean;
  fault: boolean;
  summerMode: boolean;
  offPerm: boolean;
  noHeatAvailable: boolean;
}
export interface DPT209101 {
  tempRoomDem: number; // °C
  demValid: boolean;
  absLoadPriority: boolean;
  shiftLoadPriority: boolean;
  emergDem: boolean;
}
export interface DPT209102 {
  tempFlowProdSegmC: number; // °C
  tempFlowValid: boolean;
  fault: boolean;
  offPerm: boolean;
  noCoolAvailable: boolean;
}
export interface DPT209103 {
  tempWater: number; // °C
  tempWaterValid: boolean;
  fault: boolean;
  /** true: el controlador está en marcha */
  ctrlStatus: boolean;
}
export interface DPT210100 {
  tempFlowDem: number; // °C
  demValid: boolean;
  absLoadPriority: boolean;
  shiftLoadPriority: boolean;
  maxTempLimit: boolean;
  minTempLimit: boolean;
  dhwReq: boolean;
  roomCtrlReq: boolean;
  ventReq: boolean;
  auxAllSeasonReq: boolean;
  systemPumpReq: boolean;
  emergDem: boolean;
  /** Solo puede ser true con `dhwReq` true */
  dhwLegioReq: boolean;
}
export interface DPT211100 {
  energyDem: number; // 0-100 %
  contrModeAct: number; // Como 20.105, pero solo 0-11 y 20
  contrModeActName?: string;
}
/** Tres consignas: 212.100 y 222.101 (desplazamientos en K), 212.101 y 222.100 (temperaturas en °C) */
export interface DPT212 {
  comfort: number;
  standby: number;
  economy: number;
  unit?: string;
}
/** Cuatro consignas: 213.100 (temperaturas en °C) y 213.102 (desplazamientos en K) */
export interface DPT213 extends DPT212 {
  buildingProtection: number;
}
export interface DPT213101 {
  legioProtect: number;
  normal: number;
  reduced: number;
  offFrostProtect: number;
  unit?: string;
}
export interface DPT214100 {
  tempFlowDem: number; // °C
  relDemLimit: number; // 0-100 %
  tempFlowDemValid: boolean;
  stage1Enabled: boolean;
  stage1Forced: boolean;
  stage2Enable: boolean;
  stage2Forced: boolean;
  boilerEnable: boolean;
}
export interface DPT214101 {
  tempFlowDem: number; // °C
  relDemLimit: number; // 0-100 %
  tempFlowDemValid: boolean;
  relDemLimitValid: boolean;
  chillerEnable: boolean;
}
export interface DPT215100 {
  tempBoiler: number; // °C
  prelBurner: number; // 0-100 %
  tempBoilerValid: boolean;
  prelBurnerValid: boolean;
  fault: boolean;
  summerMode: boolean;
  offPerm: boolean;
  noHeatAvailable: boolean;
  statusBurnerStage1Enable: boolean;
  statusBurnerStage2Enable: boolean;
  reqNextStage: boolean;
  reqNextBoiler: boolean;
  reducedAvailability: boolean;
  chimneySweep: boolean;
}
export interface DPT215101 {
  tempChiller: number; // °C
  prelChiller: number; // 0-100 %
  tempChillerValid: boolean;
  prelChillerValid: boolean;
  /** true: la enfriadora está en marcha */
  status: boolean;
  fault: boolean;
  offPerm: boolean;
  reqNextStage: boolean;
  reqNextChiller: boolean;
  reducedAvailability: boolean;
}
export interface DPT216100 {
  pnom: number; // kW
  bstageLimit: number; // 0-100 %
  burnerType: number; // Como 20.101
  burnerTypeName?: string;
  oil: boolean;
  gas: boolean;
  solidState: boolean;
}
/** Una versión desconocida se indica con los tres campos al máximo: 31.31.63 */
export interface DPT217001 {
  magic: number; // 0-31
  version: number; // 0-31
  revision: number; // 0-63
}
export interface DPT219001 {
  logNumber: number; // 0-255
  alarmPriority: number; // Como 20.004
  alarmPriorityName?: string;
  applicationArea: number; // Como 20.006
  applicationAreaName?: string;
  /** Su significado depende de applicationArea: en las de HVAC (10-14) es como 20.012 y en la 1 (sistema), otra lista */
  errorClass: number; // 0-255
  ackSup: boolean;
  timeStampSup: boolean;
  alarmTextSup: boolean;
  errorCodeSup: boolean;
  inAlarm: boolean;
  alarmUnAck: boolean;
  locked: boolean;
}
export interface DPT220100 {
  delayTime: number; // min. 0: no hay próxima temperatura
  temp: number; // °C
}
export interface DPT221001 {
  manufacturerCode: number; // 0-65535
  incrementedNumber: number; // 0-4294967295
}
/** Como DPT212, pero en coma flotante y con null en las consignas no válidas (7FFFh) */
export interface DPT222 {
  comfort: number | null;
  standby: number | null;
  economy: number | null;
  unit?: string;
}
export interface DPT223100 {
  energyDem: number; // De -100 % (toda la calefacción) a 100 % (toda la refrigeración)
  contrModeAct: number; // Como 20.105, pero solo 0-11 y 20
  contrModeActName?: string;
  hvacEmergMode: number; // Como 20.106
  hvacEmergModeName?: string;
}
export interface DPT224100 {
  tempSetpCooling: number; // °C
  tempSetpHeating: number; // °C
  contrModeAct: number; // Como 20.105, pero solo 0-11 y 20
  contrModeActName?: string;
  hvacEmergMode: number; // Como 20.106
  hvacEmergModeName?: string;
}
export interface DPT225001 {
  timePeriod: number; // Segundos, 0.1-6553.5
  percent: number; // 0.4-100 %
}
export interface DPT225002 {
  timePeriod: number; // Milisegundos por paso de 1/255, 1-65535
  percent: number; // 0.4-100 %
}
export interface DPT225003 {
  delayTime: number; // Minutos. 0: sin definir. Con la tarifa también a 0, el próximo cambio de tarifa no se conoce
  tariff: number; // 0-254, como 5.006
}
export interface DPT229001 extends DPTStatusCommand {
  /** Contador en la resolución y unidad que indica valInfField */
  countVal: number;
  valInfField: number; // Código M-Bus de resolución y unidad
  /** Resolución y unidad, p. ej. "0.001 Wh" */
  valInfFieldName?: string;
}
export interface DPT2301000 {
  manufactId: number; // Código de fabricante de M-Bus, 0-65535
  identNumber: number; // 0-4294967295
  version: number; // 0-255
  medium: number; // Medio de M-Bus (EN 13757-3), 0-255
}
export interface DPT231001 {
  language: string; // ISO 639-1, p. ej. "de"
  region: string; // ISO 3166-1, p. ej. "DE". "ZZ": sin región
}
export interface DPT232600 {
  R: number; // 0-255
  G: number; // 0-255
  B: number; // 0-255
}
export interface DPT234001Object {
  value: string; // Dos letras: idioma ISO 639-1 (234.001) o región ISO 3166-1 (234.002)
}
export type DPT234001 = DPT234001Object | string;

export interface DPT235001 {
  activeElectricalEnergy: number; // Wh
  tariff: number; // 0-254, como 5.006
  tariffInvalid: boolean;
  energyInvalid: boolean;
}
export interface DPT236001 {
  /** d. true: deja de mandar en esta prioridad */
  deactivation: boolean;
  priority: number; // p, 0-7
  mode: number; // m, 0-15
}
export interface DPT237600 {
  address: number; // 0-63, o 0-15 si es un grupo
  /** AI. true: address es un grupo DALI. false: un equipo */
  group: boolean;
  /** RR. true: es una petición de lectura. false: una respuesta o un envío espontáneo */
  read: boolean;
  lampFailure: boolean;
  ballastFailure: boolean;
  convertorError: boolean;
}
export interface DPT238001 {
  /** S. Al revés que en 1.003: true impide memorizar la escena */
  storageDisabled: boolean;
  /** SA. Al revés que en 1.011: true es escena inactiva */
  inactive: boolean;
  /** 0-63 (ETS y los mandos la muestran sumando 1) */
  scene: number;
}
export interface DPT239001 {
  setValue: number; // 0-100 %
  channelActive: boolean;
}
export interface DPT240800 {
  heightPosition: number; // 0-100 %
  slatsPosition: number; // 0-100 %
  validHeightPos: boolean;
  validSlatsPos: boolean;
}
export interface DPT241800 {
  heightPosition: number; // 0-100 %
  slatsPosition: number; // 0-100 %
  upperEndPos: boolean;
  lowerEndPos: boolean;
  lowerPredefPos: boolean;
  /** DriveState. true: posición alcanzada. false: en movimiento */
  targetReached: boolean;
  targetHPosRestrict: boolean;
  targetSPosRestrict: boolean;
  weatherAlarm: boolean;
  forced: boolean;
  locked: boolean;
  localOverride: boolean;
  failure: boolean;
  validHeightPos: boolean;
  validSlatsPos: boolean;
}
export interface DPT242600 {
  x: number; // 0-1
  y: number; // 0-1
  brightness: number; // 0-100 %
  /** C: validez de x e y */
  colourValid: boolean;
  /** B: validez de brightness */
  brightnessValid: boolean;
}
export interface DPT243600 extends DPT242600 {
  timePeriod: number; // Segundos que dura la transición, 0-6553.5
}
export interface DPT244600 {
  converterMode: number; // 0-9
  converterModeName?: string;
  hardwiredInhibitActive: boolean;
  hardwiredSwitchOn: boolean;
  functionTestPending: number; // 0 desconocido, 1 no, 2 sí
  functionTestPendingName?: string;
  durationTestPending: number; // 0 desconocido, 1 no, 2 sí
  durationTestPendingName?: string;
  partialDurationTestPending: number; // 0 desconocido, 1 no, 2 sí
  partialDurationTestPendingName?: string;
  converterFailure: number; // 0 desconocido, 1 no, 2 sí
  converterFailureName?: string;
}
export interface DPT246600 {
  batteryFailure: boolean;
  batteryDurationFailure: boolean;
  batteryFullyCharged: boolean;
  batteryChargeLevel: number; // De 0 (descarga profunda) a 254 (carga completa). 255: desconocido
}
export interface DPT247600 {
  /** Inicio de la última prueba */
  startDateTime: DPT19001;
  autoTestInterval: number; // TimePeriod1: horas entre pruebas automáticas. 0: no hay
  lastTestDuration: number; // TimePeriod2: segundos que duró la última prueba
}
export interface DPT248600 {
  infoValid: number; // 0 sin información, 1 válida, 2 no válida
  infoValidName?: string;
  emMinLevel: number; // 0-254. 255: desconocido
  emMaxLevel: number; // 0-254. 255: desconocido
  ratedDur: number; // Duración nominal de la luz de emergencia (orden DALI 249), 0-255
  integralEmergencyControlGear: boolean;
  maintainedControlGear: boolean;
  switchedMaintainedControlGear: boolean;
  autoTestCapability: boolean;
  adjustableEmergencyLevel: boolean;
  hardwiredInhibitSupported: boolean;
  physicalSelectionSupported: boolean;
  relightInRestModeSupported: boolean;
}
export interface DPT249600 {
  timePeriod: number; // Segundos que dura la transición, 0-6553.5
  colourTemperature: number; // K, 0-65535
  brightness: number; // 0-100 %
  timePeriodValid: boolean;
  colourTemperatureValid: boolean;
  brightnessValid: boolean;
}
/** Regulación relativa: en cada color, `increase` es el sentido y `step` el paso (1-7, o 0 para parar) */
export interface DPT254600 {
  increaseR: boolean;
  stepR: number;
  increaseG: boolean;
  stepG: number;
  increaseB: boolean;
  stepB: number;
}
export interface DPT252600 extends DPT254600 {
  increaseW: boolean;
  stepW: number;
  validR: boolean;
  validG: boolean;
  validB: boolean;
  validW: boolean;
}
export interface DPT253600 {
  /** true: alejarse del punto blanco */
  increaseSaturation: boolean;
  stepSaturation: number; // 1-7, o 0 para parar
  /** true: aumentar la longitud de onda */
  increaseColour: boolean;
  stepColour: number; // 1-7, o 0 para parar
  increaseBrightness: boolean;
  stepBrightness: number; // 1-7, o 0 para parar
  validSaturation: boolean;
  validColour: boolean;
  validBrightness: boolean;
}
export interface DPT255001 {
  longitude: number; // °
  latitude: number; // °
}
export interface DPT256001 {
  start: DPT19001;
  stop: DPT19001;
}
/** Una medida por fase: 257.1200 (A), 257.1201 (V) y 257.1202 (VA) */
export interface DPT257 {
  phase1: number;
  phase2: number;
  phase3: number;
  unit?: string;
}
/** 265.xxx: un DPT 1.xxx con fecha y hora */
export interface DPT265 {
  dateTime: DPT19001;
  value: boolean;
}
/** 266.027 (V), 266.056 (W) y 266.080 (VA) */
export interface DPT266 {
  dateTime: DPT19001;
  value: number;
  unit?: string;
}
export interface DPT267001 {
  dateTime: DPT19001;
  text: string;
}
/** 268.xxxx: el valor es la enumeración de 20.1203 a 20.1206 */
export interface DPT268 {
  dateTime: DPT19001;
  value: number;
  valueName?: string;
}
export interface DPT2691200 extends DPT235001 {
  dateTime: DPT19001;
}
/** Como DPT257, con fecha y hora: 270.1200 (A), 270.1201 (V) y 270.1202 (VA) */
export interface DPT270 extends DPT257 {
  dateTime: DPT19001;
}
/** Un tramo del perfil diario de tarifas. day, hour, minutes y seconds son como en 10.001 */
export interface DPT2711200 extends DPT10001 {
  dayName?: string;
  itemNumber: number; // 0-15
  totalNumberOfItems: number; // 0-15
  tariff: number; // 0-254, como 5.006
  dayProfile: number; // 0-63
  dryContact: number; // 0 sin cambio, 1 según la configuración Tempo, 2 abrir, 3 cerrar
  dryContactName?: string;
  /** Siete contactos virtuales: virtualContacts[0] es VC1. true: cerrado */
  virtualContacts: boolean[];
}
export interface DPT272600 {
  infoValid: number; // 0 sin información, 1 válida, 2 no válida
  infoValidName?: string;
  lampEmergencyTime: number; // Horas de lámpara con batería
  lampTotalOperationTime: number; // Horas totales de lámpara
  emLevel: number; // 0-254. 255: desconocido
  daliShortAddress: number; // 0-63
}
/** Previsión meteorológica: 273.001 a 273.007 */
export interface DPT273 {
  minimumValid: boolean;
  maximumValid: boolean;
  probabilityValid: boolean;
  delayTimeValid: boolean;
  delayTime: number; // Minutos hasta que se aplica la previsión, 1-65535. Solo puede ser 0 si no es válido
  probability: number; // 0-100 %
  /** null: valor no válido (7FFFh). Si llegan los dos válidos y no es mayor que minimum, hay que ignorar el mensaje */
  maximum: number | null;
  /** null: valor no válido (7FFFh) */
  minimum: number | null;
  unit?: string;
}
/** Previsión de la dirección del viento: como DPT273, pero con ángulos (0° es el norte y 270°, el oeste) */
export interface DPT274001 extends DPT273 {
  maximum: number;
  minimum: number;
}
export interface DPT2761200 {
  dutyCycle1: number; // 0-100 %
  dutyCycle2: number; // 0-100 %
  dutyCycle3: number; // 0-100 %
  dutyCycleAlarm1: boolean;
  dutyCycleAlarm2: boolean;
  dutyCycleAlarm3: boolean;
  /** Actualización de software en curso */
  update: boolean;
  ticAlarm: boolean;
}
/**
 * Registros de energía de un contador: 4 en 277.1200, 5 en 278.1200, 6 en 279.1200 y 11 en 280.1200. Cada registro es como un 235.001, pero puede
 * contar energía reactiva o no estar ligado a una tarifa
 */
export interface DPT277 {
  text: string; // Hasta 11 octetos en UTF-8
  registers: DPT235001[];
}
/** Como DPT277, con fecha y hora: de 281.1200 a 284.1200 */
export interface DPT281 extends DPT277 {
  dateTime: DPT19001;
}
// #endregion
