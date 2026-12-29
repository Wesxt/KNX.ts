import { DescribeEstructure, ServiceMessage } from "../@types/interfaces/ServiceMessage";
import { KNXHelper } from "../utils/KNXHelper";
import { ControlField } from "./ControlField";
import { ExtendedControlField } from "./ControlFieldExtended";
import {
  AddInfoBase,
  BiBatInformation,
  BusmonitorStatusInfo,
  ExtendedRelativeTimestamp,
  ManufacturerSpecificData,
  PLMediumInfo,
  PreambleAndPostamble,
  RFFastACKInformation,
  RFMediumInformation,
  RFMultiInformation,
  TimeDelayUntilSending,
  TimestampRelative,
} from "./KNXAddInfoTypes";
import { MESSAGE_CODE_FIELD } from "./MessageCodeField";
import { ErrorCodeSet } from "./enum/ErrorCodeSet";
import { TPDU } from "./layers/data/TPDU";

/**
 * Enum for Additional Information Types (PDF Section 4.1.4.3.1)
 */
export enum CEMIAddInfoType {
  PL_MEDIUM_INFO = 0x01,
  RF_MEDIUM_INFO = 0x02,
  BUSMONITOR_STATUS_INFO = 0x03,
  TIMESTAMP_RELATIVE = 0x04,
  TIME_DELAY_UNTIL_SENDING = 0x05,
  EXTENDED_RELATIVE_TIMESTAMP = 0x06,
  BIBAT_INFO = 0x07,
  RF_MULTI_INFO = 0x08,
  PREAMBLE_POSTAMBLE = 0x09,
  RF_FAST_ACK_INFO = 0x0a,
  MANUFACTURER_SPECIFIC = 0xfe,
}

const EMPTY_BUFFER = Buffer.alloc(0);

export class AdditionalInformationField implements DescribeEstructure {
  private _items: AddInfoBase[];

  constructor(items: AddInfoBase[] = []) {
    this._items = items;
  }

  /**
   * Obtiene la lista completa de informaciones adicionales parseadas.
   */
  public get items(): AddInfoBase[] {
    return this._items;
  }

  /**
   * Añade una nueva pieza de información adicional.
   */
  public add(item: AddInfoBase): void {
    this._items.push(item);
  }

  /**
   * Calcula la longitud total en bytes de este campo (suma de todas las partes).
   * Ojo: Esto es lo que va en el byte "Additional Info Length" del frame cEMI.
   */
  public get length(): number {
    let total = 0;
    const items = this._items;
    for (let i = 0; i < items.length; i++) {
      total += items[i].totalLength;
    }
    return total;
  }

  /**
   * Escribe todas las piezas de información adicional directamente en `target` desde `offset`.
   */
  public writeTo(target: Buffer, offset: number): number {
    let pos = offset;
    const items = this._items;
    for (let i = 0; i < items.length; i++) {
      pos += items[i].writeTo(target, pos);
    }
    return pos - offset;
  }

  /**
   * Genera el buffer concatenado de todos los elementos.
   */
  public toBuffer(): Buffer {
    const len = this.length;
    if (len === 0) return EMPTY_BUFFER;
    const buffer = Buffer.alloc(len);
    this.writeTo(buffer, 0);
    return buffer;
  }

  /**
   * Parsea el bloque de "Additional Information" completo.
   * @param buffer El buffer que contiene SOLO la parte de Additional Info (sin el byte de longitud previo).
   */
  static fromBuffer(buffer: Buffer): AdditionalInformationField {
    const items: AddInfoBase[] = [];
    let offset = 0;

    // Iteramos mientras haya datos por leer en el buffer asignado
    while (offset < buffer.length) {
      // 1. Validar que al menos podemos leer Type ID y Length (2 bytes mínimo)
      if (offset + 2 > buffer.length) {
        throw new Error("AddInfo invalid, the length is too short");
      }

      const typeId = buffer[offset];
      const len = buffer[offset + 1]; // Longitud de la DATA, no del bloque entero

      const totalBlockSize = 2 + len; // Type(1) + Len(1) + Data(len)

      // 2. Validar que el bloque completo cabe en el buffer
      if (offset + totalBlockSize > buffer.length) {
        throw new Error(
          `[AdditionalInformationField] Bloque incompleto para TypeID 0x${typeId.toString(16)}. Se esperaban ${totalBlockSize} bytes, quedan ${buffer.length - offset}.`,
        );
      }

      // 3. Extract the complete block (Type + Len + Data) for the specific AddInfo constructors
      const blockSubset = buffer.subarray(offset, offset + totalBlockSize);

      let item: AddInfoBase | null = null;

      try {
        switch (typeId) {
          case CEMIAddInfoType.PL_MEDIUM_INFO:
            item = new PLMediumInfo(blockSubset);
            break;
          case CEMIAddInfoType.RF_MEDIUM_INFO:
            item = new RFMediumInformation(blockSubset);
            break;
          case CEMIAddInfoType.BUSMONITOR_STATUS_INFO:
            item = new BusmonitorStatusInfo(blockSubset);
            break;
          case CEMIAddInfoType.TIMESTAMP_RELATIVE:
            item = new TimestampRelative(blockSubset);
            break;
          case CEMIAddInfoType.TIME_DELAY_UNTIL_SENDING:
            item = new TimeDelayUntilSending(blockSubset);
            break;
          case CEMIAddInfoType.EXTENDED_RELATIVE_TIMESTAMP:
            item = new ExtendedRelativeTimestamp(blockSubset);
            break;
          case CEMIAddInfoType.BIBAT_INFO:
            item = new BiBatInformation(blockSubset);
            break;
          case CEMIAddInfoType.RF_MULTI_INFO:
            item = new RFMultiInformation(blockSubset);
            break;
          case CEMIAddInfoType.PREAMBLE_POSTAMBLE:
            item = new PreambleAndPostamble(blockSubset);
            break;
          case CEMIAddInfoType.RF_FAST_ACK_INFO:
            item = new RFFastACKInformation(blockSubset);
            break;
          case CEMIAddInfoType.MANUFACTURER_SPECIFIC:
            item = new ManufacturerSpecificData(blockSubset);
            break;
          default:
            // Si el tipo es desconocido, decidimos si ignorarlo o guardarlo como genérico.
            // Para depuración, es útil saber que llegó algo raro.
            console.warn(`[AdditionalInformationField] TypeID desconocido: 0x${typeId.toString(16)}`);
            break;
        }
      } catch (err) {
        console.error(`Error parseando AddInfo Type 0x${typeId.toString(16)}:`, err);
      }

      if (item) {
        items.push(item);
      }

      // Avanzamos el offset
      offset += totalBlockSize;
    }

    return new AdditionalInformationField(items);
  }

  describe() {
    return {
      obj: this.constructor.name,
      items: this._items.map((item) => item.describe()),
    };
  }
}

export class CEMI {
  private static readonly _fromBufferTable: Array<((buffer: Buffer) => CEMIInstance) | undefined> = new Array(256).fill(
    undefined,
  );

  constructor() {
    throw new Error("This class is static");
  }

  static fromBuffer(buffer: Buffer): CEMIInstance {
    const messageCode = buffer.length > 0 ? buffer[0] : buffer.readUInt8(0);
    const parser = CEMI._fromBufferTable[messageCode];
    if (parser !== undefined) {
      return parser(buffer);
    }

    throw new Error(`Unknown CEMI message code: 0x${messageCode.toString(16)}`);
  }

  static DataLinkLayerCEMI = {
    "L_Data.req": class L_Data_req implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["L_Data.req"].CEMI.value;
      additionalInfo: AdditionalInformationField;
      controlField1: ControlField;
      controlField2: ExtendedControlField;
      sourceAddress: string;
      destinationAddress: string;
      length: number;
      TPDU: TPDU;

      constructor(
        additionalInfo: AddInfoBase[] | null = null,
        controlField1: ControlField,
        controlField2: ExtendedControlField,
        sourceAddress: string,
        destinationAddress: string,
        TPDU: TPDU,
      ) {
        this.additionalInfo = additionalInfo
          ? new AdditionalInformationField(additionalInfo)
          : new AdditionalInformationField();
        this.controlField1 = controlField1;
        this.controlField2 = controlField2;
        this.sourceAddress = sourceAddress;
        this.destinationAddress = destinationAddress;
        this.TPDU = TPDU;
        this.length = TPDU.apdu.length;
      }

      toBuffer(): Buffer {
        const addInfoLen = this.additionalInfo.length;
        const baseOffset = 2 + addInfoLen;
        const tpduLen = this.TPDU.length;
        const buffer = Buffer.alloc(baseOffset + 7 + tpduLen);

        buffer[0] = this.messageCode;
        buffer[1] = addInfoLen;

        if (addInfoLen > 0) {
          this.additionalInfo.writeTo(buffer, 2);
        }

        buffer[baseOffset] = this.controlField1.value;
        buffer[baseOffset + 1] = this.controlField2.toNumber();
        buffer.writeUInt16BE(KNXHelper.addressToUint16(this.sourceAddress), baseOffset + 2);
        buffer.writeUInt16BE(KNXHelper.addressToUint16(this.destinationAddress), baseOffset + 4);
        buffer[baseOffset + 6] = this.length;
        this.TPDU.writeTo(buffer, baseOffset + 7);

        return buffer;
      }

      static fromBuffer(buffer: Buffer): L_Data_req {
        const msgCode = buffer.length > 0 ? buffer[0] : buffer.readUInt8(0);
        if (msgCode !== MESSAGE_CODE_FIELD["L_Data.req"].CEMI.value) {
          throw new Error(`Invalid Message Code for L_Data.req: expected 0x11, got 0x${msgCode.toString(16)}`);
        }

        const addInfoLength = buffer.length > 1 ? buffer[1] : buffer.readUInt8(1);
        const baseOffset = 2 + addInfoLength;
        if (buffer.length < baseOffset + 7) {
          buffer.readUInt8(baseOffset + 6);
        }

        let addInfoData: AddInfoBase[] | null = null;
        if (addInfoLength > 0) {
          addInfoData = AdditionalInformationField.fromBuffer(buffer.subarray(2, baseOffset)).items;
        }

        const controlField1 = new ControlField(buffer[baseOffset]);
        const controlField2 = new ExtendedControlField(buffer[baseOffset + 1]);

        const sourceAddress = KNXHelper.GetAddress(buffer.readUInt16BE(baseOffset + 2), ".");
        const destinationAddress = KNXHelper.GetAddress(
          buffer.readUInt16BE(baseOffset + 4),
          controlField2.addressType ? "/" : ".",
        );

        const length = buffer[baseOffset + 6];
        const tpdu = TPDU.fromBuffer(buffer.subarray(baseOffset + 7, baseOffset + 7 + length + 1));

        return new L_Data_req(addInfoData, controlField1, controlField2, sourceAddress, destinationAddress, tpdu);
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          additionalInfo: this.additionalInfo.describe(),
          controlField1: this.controlField1.describe(),
          controlField2: this.controlField2.describe(),
          sourceAddress: this.sourceAddress,
          destinationAddress: this.destinationAddress,
          TPDU: this.TPDU.describe(),
        };
      }
    },
    "L_Data.con": class L_Data_con implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["L_Data.con"].CEMI.value;
      additionalInfo: AdditionalInformationField;
      controlField1: ControlField;
      controlField2: ExtendedControlField;
      sourceAddress: string;
      destinationAddress: string;
      length: number;
      TPDU: TPDU;

      constructor(
        additionalInfo: AddInfoBase[] | null = null,
        controlField1: ControlField,
        controlField2: ExtendedControlField,
        sourceAddress: string,
        destinationAddress: string,
        TPDU: TPDU,
      ) {
        this.additionalInfo = additionalInfo
          ? new AdditionalInformationField(additionalInfo)
          : new AdditionalInformationField();
        this.controlField1 = controlField1;
        this.controlField2 = controlField2;
        this.sourceAddress = sourceAddress;
        this.destinationAddress = destinationAddress;
        this.TPDU = TPDU;
        this.length = TPDU.apdu.length;
      }

      toBuffer(): Buffer {
        const addInfoLen = this.additionalInfo.length;
        const baseOffset = 2 + addInfoLen;
        const tpduLen = this.TPDU.length;
        const buffer = Buffer.alloc(baseOffset + 7 + tpduLen);

        buffer[0] = this.messageCode;
        buffer[1] = addInfoLen;

        if (addInfoLen > 0) {
          this.additionalInfo.writeTo(buffer, 2);
        }

        buffer[baseOffset] = this.controlField1.value;
        buffer[baseOffset + 1] = this.controlField2.toNumber();
        buffer.writeUInt16BE(KNXHelper.addressToUint16(this.sourceAddress), baseOffset + 2);
        buffer.writeUInt16BE(KNXHelper.addressToUint16(this.destinationAddress), baseOffset + 4);
        buffer[baseOffset + 6] = this.length;
        this.TPDU.writeTo(buffer, baseOffset + 7);

        return buffer;
      }

      static fromBuffer(buffer: Buffer): L_Data_con {
        const msgCode = buffer.length > 0 ? buffer[0] : buffer.readUInt8(0);
        if (msgCode !== MESSAGE_CODE_FIELD["L_Data.con"].CEMI.value) {
          throw new Error(`Invalid Message Code for L_Data.con: expected 0x2E, got 0x${msgCode.toString(16)}`);
        }

        const addInfoLength = buffer.length > 1 ? buffer[1] : buffer.readUInt8(1);
        const baseOffset = 2 + addInfoLength;
        if (buffer.length < baseOffset + 7) {
          buffer.readUInt8(baseOffset + 6);
        }

        let addInfoData: AddInfoBase[] | null = null;
        if (addInfoLength > 0) {
          addInfoData = AdditionalInformationField.fromBuffer(buffer.subarray(2, baseOffset)).items;
        }

        const controlField1 = new ControlField(buffer[baseOffset]);
        const controlField2 = new ExtendedControlField(buffer[baseOffset + 1]);

        const sourceAddress = KNXHelper.GetAddress(buffer.readUInt16BE(baseOffset + 2), ".");
        const destinationAddress = KNXHelper.GetAddress(
          buffer.readUInt16BE(baseOffset + 4),
          controlField2.addressType ? "/" : ".",
        );

        const length = buffer[baseOffset + 6];
        const tpdu = TPDU.fromBuffer(buffer.subarray(baseOffset + 7, baseOffset + 7 + length + 1));

        return new L_Data_con(addInfoData, controlField1, controlField2, sourceAddress, destinationAddress, tpdu);
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          additionalInfo: this.additionalInfo.describe(),
          controlField1: this.controlField1.describe(),
          controlField2: this.controlField2.describe(),
          sourceAddress: this.sourceAddress,
          destinationAddress: this.destinationAddress,
          TPDU: this.TPDU.describe(),
        };
      }
    },
    "L_Data.ind": class L_Data_ind implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["L_Data.ind"].CEMI.value;
      additionalInfo: AdditionalInformationField;
      controlField1: ControlField;
      controlField2: ExtendedControlField;
      sourceAddress: string;
      destinationAddress: string;
      length: number;
      TPDU: TPDU;

      constructor(
        additionalInfo: AddInfoBase[] | null = null,
        controlField1: ControlField,
        controlField2: ExtendedControlField,
        sourceAddress: string,
        destinationAddress: string,
        TPDU: TPDU,
      ) {
        this.additionalInfo = additionalInfo
          ? new AdditionalInformationField(additionalInfo)
          : new AdditionalInformationField();
        this.controlField1 = controlField1;
        this.controlField2 = controlField2;
        this.sourceAddress = sourceAddress;
        this.destinationAddress = destinationAddress;
        this.TPDU = TPDU;
        this.length = TPDU.apdu.length;
      }

      toBuffer(): Buffer {
        const addInfoLen = this.additionalInfo.length;
        const baseOffset = 2 + addInfoLen;
        const tpduLen = this.TPDU.length;
        const buffer = Buffer.alloc(baseOffset + 7 + tpduLen);

        buffer[0] = this.messageCode;
        buffer[1] = addInfoLen;

        if (addInfoLen > 0) {
          this.additionalInfo.writeTo(buffer, 2);
        }

        buffer[baseOffset] = this.controlField1.value;
        buffer[baseOffset + 1] = this.controlField2.toNumber();
        buffer.writeUInt16BE(KNXHelper.addressToUint16(this.sourceAddress), baseOffset + 2);
        buffer.writeUInt16BE(KNXHelper.addressToUint16(this.destinationAddress), baseOffset + 4);
        buffer[baseOffset + 6] = this.length;
        this.TPDU.writeTo(buffer, baseOffset + 7);

        return buffer;
      }

      static fromBuffer(buffer: Buffer): L_Data_ind {
        const msgCode = buffer.length > 0 ? buffer[0] : buffer.readUInt8(0);
        if (msgCode !== MESSAGE_CODE_FIELD["L_Data.ind"].CEMI.value) {
          throw new Error(`Invalid Message Code for L_Data.ind: expected 0x29, got 0x${msgCode.toString(16)}`);
        }

        const addInfoLength = buffer.length > 1 ? buffer[1] : buffer.readUInt8(1);
        const baseOffset = 2 + addInfoLength;
        if (buffer.length < baseOffset + 7) {
          buffer.readUInt8(baseOffset + 6);
        }

        let addInfoData: AddInfoBase[] | null = null;
        if (addInfoLength > 0) {
          addInfoData = AdditionalInformationField.fromBuffer(buffer.subarray(2, baseOffset)).items;
        }

        const controlField1 = new ControlField(buffer[baseOffset]);
        const controlField2 = new ExtendedControlField(buffer[baseOffset + 1]);

        const sourceAddress = KNXHelper.GetAddress(buffer.readUInt16BE(baseOffset + 2), ".");
        const destinationAddress = KNXHelper.GetAddress(
          buffer.readUInt16BE(baseOffset + 4),
          controlField2.addressType ? "/" : ".",
        );

        const length = buffer[baseOffset + 6];
        const tpdu = TPDU.fromBuffer(buffer.subarray(baseOffset + 7, baseOffset + 7 + length + 1));

        return new L_Data_ind(addInfoData, controlField1, controlField2, sourceAddress, destinationAddress, tpdu);
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          additionalInfo: this.additionalInfo.describe(),
          controlField1: this.controlField1.describe(),
          controlField2: this.controlField2.describe(),
          sourceAddress: this.sourceAddress,
          destinationAddress: this.destinationAddress,
          TPDU: this.TPDU.describe(),
        };
      }
    },
    "L_Poll_Data.req": class L_Poll_Data_req implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["L_Poll_Data.req"].CEMI.value;
      additionalInfo: AdditionalInformationField;
      controlField1: ControlField;
      controlField2: ExtendedControlField;
      sourceAddress: string;
      destinationAddress: string;
      numOfSlots: number;

      constructor(
        additionalInfo: AddInfoBase[] | null = null,
        controlField1: ControlField,
        controlField2: ExtendedControlField,
        sourceAddress: string,
        destinationAddress: string,
        numOfSlots: number,
      ) {
        this.additionalInfo = additionalInfo
          ? new AdditionalInformationField(additionalInfo)
          : new AdditionalInformationField();
        this.controlField1 = controlField1;
        this.controlField2 = controlField2;
        this.sourceAddress = sourceAddress;
        this.destinationAddress = destinationAddress;
        if (numOfSlots > 15) throw new Error("The numOfSLots is under of 15 (4 bits)");
        this.numOfSlots = numOfSlots;
      }

      toBuffer(): Buffer {
        const addInfoLen = this.additionalInfo.length;
        const baseOffset = 2 + addInfoLen;
        const buffer = Buffer.alloc(baseOffset + 8);

        buffer[0] = this.messageCode;
        buffer[1] = addInfoLen;

        if (addInfoLen > 0) {
          this.additionalInfo.writeTo(buffer, 2);
        }

        buffer[baseOffset] = this.controlField1.value;
        buffer[baseOffset + 1] = this.controlField2.toNumber();
        buffer.writeUInt16BE(KNXHelper.addressToUint16(this.sourceAddress), baseOffset + 2);
        buffer.writeUInt16BE(KNXHelper.addressToUint16(this.destinationAddress), baseOffset + 4);
        buffer[baseOffset + 6] = this.numOfSlots & 0xff;
        buffer[baseOffset + 7] = 0;

        return buffer;
      }

      static fromBuffer(buffer: Buffer): L_Poll_Data_req {
        const msgCode = buffer.length > 0 ? buffer[0] : buffer.readUInt8(0);
        if (msgCode !== MESSAGE_CODE_FIELD["L_Poll_Data.req"].CEMI.value) {
          throw new Error(`Invalid Message Code for L_Poll_Data.req: expected 0x13, got 0x${msgCode.toString(16)}`);
        }

        const addInfoLength = buffer.length > 1 ? buffer[1] : buffer.readUInt8(1);
        const baseOffset = 2 + addInfoLength;
        if (buffer.length < baseOffset + 7) {
          buffer.readUInt8(baseOffset + 6);
        }

        let addInfoData: AddInfoBase[] | null = null;
        if (addInfoLength > 0) {
          addInfoData = AdditionalInformationField.fromBuffer(buffer.subarray(2, baseOffset)).items;
        }

        const controlField1 = new ControlField(buffer[baseOffset]);
        const controlField2 = new ExtendedControlField(buffer[baseOffset + 1]);

        const sourceAddress = KNXHelper.GetAddress(buffer.readUInt16BE(baseOffset + 2), ".");
        const destinationAddress = KNXHelper.GetAddress(
          buffer.readUInt16BE(baseOffset + 4),
          controlField2.addressType ? "/" : ".",
        );

        const numOfSlots = buffer[baseOffset + 6] & 0x0f;

        return new L_Poll_Data_req(
          addInfoData,
          controlField1,
          controlField2,
          sourceAddress,
          destinationAddress,
          numOfSlots,
        );
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          additionalInfo: this.additionalInfo.describe(),
          controlField1: this.controlField1.describe(),
          controlField2: this.controlField2.describe(),
          sourceAddress: this.sourceAddress,
          destinationAddress: this.destinationAddress,
        };
      }
    },
    "L_Poll_Data.con": class L_Poll_Data_con implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["L_Data.ind"].CEMI.value;
      additionalInfo: AdditionalInformationField;
      controlField1: ControlField;
      controlField2: ExtendedControlField;
      sourceAddress: string;
      destinationAddress: string;
      numOfSlots: number;
      pollData: Buffer;

      constructor(
        additionalInfo: AddInfoBase[] | null = null,
        controlField1: ControlField,
        controlField2: ExtendedControlField,
        sourceAddress: string,
        destinationAddress: string,
        numOfSlots: number,
        pollData: Buffer,
      ) {
        this.additionalInfo = additionalInfo
          ? new AdditionalInformationField(additionalInfo)
          : new AdditionalInformationField();
        this.controlField1 = controlField1;
        this.controlField2 = controlField2;
        this.sourceAddress = sourceAddress;
        this.destinationAddress = destinationAddress;
        if (numOfSlots > 15) throw new Error("The numOfSLots is under of 15 (4 bits)");
        this.numOfSlots = numOfSlots;
        this.pollData = pollData;
      }

      toBuffer(): Buffer {
        const addInfoLen = this.additionalInfo.length;
        const baseOffset = 2 + addInfoLen;
        const buffer = Buffer.alloc(baseOffset + 8);

        buffer[0] = this.messageCode;
        buffer[1] = addInfoLen;

        if (addInfoLen > 0) {
          this.additionalInfo.writeTo(buffer, 2);
        }

        buffer[baseOffset] = this.controlField1.value;
        buffer[baseOffset + 1] = this.controlField2.toNumber();
        buffer.writeUInt16BE(KNXHelper.addressToUint16(this.sourceAddress), baseOffset + 2);
        buffer.writeUInt16BE(KNXHelper.addressToUint16(this.destinationAddress), baseOffset + 4);
        buffer[baseOffset + 6] = this.numOfSlots & 0xff;
        this.pollData.copy(buffer, 7 + baseOffset);

        return buffer;
      }

      static fromBuffer(buffer: Buffer): L_Poll_Data_con {
        const msgCode = buffer.length > 0 ? buffer[0] : buffer.readUInt8(0);
        if (msgCode !== MESSAGE_CODE_FIELD["L_Poll_Data.con"].CEMI.value) {
          throw new Error(`Invalid Message Code for L_Poll_Data.con: expected 0x25, got 0x${msgCode.toString(16)}`);
        }

        const addInfoLength = buffer.length > 1 ? buffer[1] : buffer.readUInt8(1);
        const baseOffset = 2 + addInfoLength;
        if (buffer.length < baseOffset + 7) {
          buffer.readUInt8(baseOffset + 6);
        }

        let addInfoData: AddInfoBase[] | null = null;
        if (addInfoLength > 0) {
          addInfoData = AdditionalInformationField.fromBuffer(buffer.subarray(2, baseOffset)).items;
        }

        const controlField1 = new ControlField(buffer[baseOffset]);
        const controlField2 = new ExtendedControlField(buffer[baseOffset + 1]);

        const sourceAddress = KNXHelper.GetAddress(buffer.readUInt16BE(baseOffset + 2), ".");
        const destinationAddress = KNXHelper.GetAddress(
          buffer.readUInt16BE(baseOffset + 4),
          controlField2.addressType ? "/" : ".",
        );

        const numOfSlots = buffer[baseOffset + 6] & 0x0f;
        const pollData = buffer.subarray(7 + baseOffset);

        return new L_Poll_Data_con(
          addInfoData,
          controlField1,
          controlField2,
          sourceAddress,
          destinationAddress,
          numOfSlots,
          pollData,
        );
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          additionalInfo: this.additionalInfo.describe(),
          controlField1: this.controlField1.describe(),
          controlField2: this.controlField2.describe(),
          sourceAddress: this.sourceAddress,
          destinationAddress: this.destinationAddress,
        };
      }
    },
    "L_Raw.req": class L_Raw_req implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["L_Raw.req"].CEMI.value;
      additionalInfo: AdditionalInformationField;
      data: Buffer;

      constructor(additionalInfo: AddInfoBase[] | null = null, data: Buffer) {
        this.additionalInfo = additionalInfo
          ? new AdditionalInformationField(additionalInfo)
          : new AdditionalInformationField();
        this.data = data;
      }

      toBuffer(): Buffer {
        const addInfoLen = this.additionalInfo.length;
        const baseOffset = 2 + addInfoLen;
        const buffer = Buffer.alloc(baseOffset + this.data.length);
        buffer[0] = this.messageCode;
        buffer[1] = addInfoLen;
        if (addInfoLen > 0) {
          this.additionalInfo.writeTo(buffer, 2);
        }
        this.data.copy(buffer, baseOffset);
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          additionalInfo: this.additionalInfo.describe(),
          data: this.data,
        };
      }

      static fromBuffer(buffer: Buffer) {
        const messageCode = buffer.length > 0 ? buffer[0] : buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["L_Raw.req"].CEMI.value)
          throw new Error(`Invalid Message Code for L_Raw.req: expected 0x10, got 0x${messageCode.toString(16)}`);
        const addInfoLength = buffer.length > 1 ? buffer[1] : buffer.readUInt8(1);
        const baseOffset = 2 + addInfoLength;
        let addInfoData: AddInfoBase[] | null = null;
        if (addInfoLength > 0) {
          addInfoData = AdditionalInformationField.fromBuffer(buffer.subarray(2, baseOffset)).items;
        }
        const data = buffer.subarray(baseOffset + 1);
        return new L_Raw_req(addInfoData, data);
      }
    },
    "L_Raw.con": class L_Raw_con implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["L_Raw.con"].CEMI.value;
      additionalInfo: AdditionalInformationField;
      data: Buffer;

      constructor(additionalInfo: AddInfoBase[] | null = null, data: Buffer) {
        this.additionalInfo = additionalInfo
          ? new AdditionalInformationField(additionalInfo)
          : new AdditionalInformationField();
        this.data = data;
      }

      toBuffer(): Buffer {
        const addInfoLen = this.additionalInfo.length;
        const baseOffset = 2 + addInfoLen;
        const buffer = Buffer.alloc(baseOffset + this.data.length);
        buffer[0] = this.messageCode;
        buffer[1] = addInfoLen;
        if (addInfoLen > 0) {
          this.additionalInfo.writeTo(buffer, 2);
        }
        this.data.copy(buffer, baseOffset);
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          additionalInfo: this.additionalInfo.describe(),
          data: this.data,
        };
      }

      static fromBuffer(buffer: Buffer) {
        const messageCode = buffer.length > 0 ? buffer[0] : buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["L_Raw.con"].CEMI.value)
          throw new Error(`Invalid Message Code for L_Raw.con: expected 0x2f, got 0x${messageCode.toString(16)}`);
        const addInfoLength = buffer.length > 1 ? buffer[1] : buffer.readUInt8(1);
        const baseOffset = 2 + addInfoLength;
        let addInfoData: AddInfoBase[] | null = null;
        if (addInfoLength > 0) {
          addInfoData = AdditionalInformationField.fromBuffer(buffer.subarray(2, baseOffset)).items;
        }
        const data = buffer.subarray(baseOffset + 1);
        return new L_Raw_con(addInfoData, data);
      }
    },
    "L_Raw.ind": class L_Raw_ind implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["L_Raw.ind"].CEMI.value;
      additionalInfo: AdditionalInformationField;
      data: Buffer;

      constructor(additionalInfo: AddInfoBase[] | null = null, data: Buffer) {
        this.additionalInfo = additionalInfo
          ? new AdditionalInformationField(additionalInfo)
          : new AdditionalInformationField();
        this.data = data;
      }

      toBuffer(): Buffer {
        const addInfoLen = this.additionalInfo.length;
        const baseOffset = 2 + addInfoLen;
        const buffer = Buffer.alloc(baseOffset + this.data.length);
        buffer[0] = this.messageCode;
        buffer[1] = addInfoLen;
        if (addInfoLen > 0) {
          this.additionalInfo.writeTo(buffer, 2);
        }
        this.data.copy(buffer, baseOffset);
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          additionalInfo: this.additionalInfo.describe(),
          data: this.data,
        };
      }

      static fromBuffer(buffer: Buffer) {
        const messageCode = buffer.length > 0 ? buffer[0] : buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["L_Raw.ind"].CEMI.value)
          throw new Error(`Invalid Message Code for L_Raw.ind: expected 0x2D, got 0x${messageCode.toString(16)}`);
        const addInfoLength = buffer.length > 1 ? buffer[1] : buffer.readUInt8(1);
        const baseOffset = 2 + addInfoLength;
        let addInfoData: AddInfoBase[] | null = null;
        if (addInfoLength > 0) {
          addInfoData = AdditionalInformationField.fromBuffer(buffer.subarray(2, baseOffset)).items;
        }
        const data = buffer.subarray(baseOffset + 1);
        return new L_Raw_ind(addInfoData, data);
      }
    },
    "L_Busmon.ind": class L_Busmon_ind implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["L_Busmon.ind"].CEMI.value;
      additionalInfo: AdditionalInformationField;
      data: Buffer;

      constructor(additionalInfo: AddInfoBase[] | null, data: Buffer) {
        this.data = data;
        this.additionalInfo = additionalInfo
          ? new AdditionalInformationField(additionalInfo)
          : new AdditionalInformationField([new BusmonitorStatusInfo(), new TimestampRelative()]);
      }

      toBuffer(): Buffer {
        const addInfoLen = this.additionalInfo.length;
        const baseOffset = 2 + addInfoLen;
        const buffer = Buffer.alloc(baseOffset + this.data.length);

        buffer[0] = this.messageCode;
        buffer[1] = addInfoLen;

        if (addInfoLen > 0) {
          this.additionalInfo.writeTo(buffer, 2);
        }

        this.data.copy(buffer, baseOffset);

        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          additionalInfo: this.additionalInfo.describe(),
          data: this.data,
        };
      }

      static fromBuffer(buffer: Buffer) {
        const messageCode = buffer.length > 0 ? buffer[0] : buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["L_Busmon.ind"].CEMI.value)
          throw new Error(`Invalid Message Code for L_Busmon.ind: expected 0x2B, got 0x${messageCode.toString(16)}`);
        const addInfoLength = buffer.length > 1 ? buffer[1] : buffer.readUInt8(1);
        const baseOffset = 2 + addInfoLength;
        let addInfoData: AddInfoBase[] | null = null;
        if (addInfoLength > 0) {
          addInfoData = AdditionalInformationField.fromBuffer(buffer.subarray(2, baseOffset)).items;
        }
        const data = buffer.subarray(baseOffset);
        return new L_Busmon_ind(addInfoData, data);
      }
    },
  } as const;

  static TransportLayerCEMI = {
    "T_Data_Connected.req": class T_Data_Connected_ind implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["T_Data_Connected.req"].CEMI.value;
      additionalInfo: AdditionalInformationField;
      TPDU: TPDU;

      constructor(addInfo: AddInfoBase[] | null, TPDU: TPDU) {
        this.additionalInfo = addInfo ? new AdditionalInformationField(addInfo) : new AdditionalInformationField();
        this.TPDU = TPDU;
      }

      toBuffer(): Buffer {
        const addInfoLen = this.additionalInfo.length;
        const baseOffset = 2 + addInfoLen;
        const tpduLen = this.TPDU.length;
        const buffer = Buffer.alloc(baseOffset + 6 + 1 + tpduLen);
        buffer[0] = this.messageCode;
        buffer[1] = addInfoLen;
        if (addInfoLen > 0) {
          this.additionalInfo.writeTo(buffer, 2);
        }
        buffer[baseOffset + 6] = this.TPDU.apdu.length;
        this.TPDU.writeTo(buffer, baseOffset + 7);
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          additionalInfo: this.additionalInfo.describe(),
          TPDU: this.TPDU.describe(),
        };
      }

      static fromBuffer(buffer: Buffer) {
        const messageCode = MESSAGE_CODE_FIELD["T_Data_Connected.req"].CEMI.value;
        if (messageCode !== (buffer.length > 0 ? buffer[0] : buffer.readUint8(0))) {
          throw new Error(
            `Invalid Message Code for T_Data_Connected.ind: expected 0x41, got 0x${messageCode.toString(16)}`,
          );
        }
        const addInfoLength = buffer.length > 1 ? buffer[1] : buffer.readUInt8(1);
        const baseOffset = 2 + addInfoLength;
        let addInfoData: AddInfoBase[] | null = null;
        if (addInfoLength > 0) {
          addInfoData = AdditionalInformationField.fromBuffer(buffer.subarray(2, baseOffset)).items;
        }
        const tpdu = TPDU.fromBuffer(buffer.subarray(7 + baseOffset));
        return new T_Data_Connected_ind(addInfoData, tpdu);
      }
    },
    "T_Data_Connected.ind": class T_Data_Connected_ind implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["T_Data_Connected.ind"].CEMI.value;
      additionalInfo: AdditionalInformationField;
      TPDU: TPDU;

      constructor(addInfo: AddInfoBase[] | null, TPDU: TPDU) {
        this.additionalInfo = addInfo ? new AdditionalInformationField(addInfo) : new AdditionalInformationField();
        this.TPDU = TPDU;
      }

      toBuffer(): Buffer {
        const addInfoLen = this.additionalInfo.length;
        const baseOffset = 2 + addInfoLen;
        const tpduLen = this.TPDU.length;
        const buffer = Buffer.alloc(baseOffset + 6 + 1 + tpduLen);
        buffer[0] = this.messageCode;
        buffer[1] = addInfoLen;
        if (addInfoLen > 0) {
          this.additionalInfo.writeTo(buffer, 2);
        }
        buffer[baseOffset + 6] = this.TPDU.apdu.length;
        this.TPDU.writeTo(buffer, baseOffset + 7);
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          additionalInfo: this.additionalInfo.describe(),
          TPDU: this.TPDU.describe(),
        };
      }

      static fromBuffer(buffer: Buffer) {
        const messageCode = MESSAGE_CODE_FIELD["T_Data_Connected.ind"].CEMI.value;
        if (messageCode !== (buffer.length > 0 ? buffer[0] : buffer.readUint8(0))) {
          throw new Error(
            `Invalid Message Code for T_Data_Connected.ind: expected 0x89, got 0x${messageCode.toString(16)}`,
          );
        }
        const addInfoLength = buffer.length > 1 ? buffer[1] : buffer.readUInt8(1);
        const baseOffset = 2 + addInfoLength;
        let addInfoData: AddInfoBase[] | null = null;
        if (addInfoLength > 0) {
          addInfoData = AdditionalInformationField.fromBuffer(buffer.subarray(2, baseOffset)).items;
        }
        const tpdu = TPDU.fromBuffer(buffer.subarray(7 + baseOffset));
        return new T_Data_Connected_ind(addInfoData, tpdu);
      }
    },
  } as const;

  static ManagementCEMI = {
    // ---------------------------------------------------------------------
    // M_PropRead
    // ---------------------------------------------------------------------
    "M_PropRead.req": class M_PropRead_req implements ServiceMessage {
      constructor(
        interfaceObjectType: number,
        objectInstance: number,
        propertyId: number,
        numberOfElements: number,
        startIndex: number,
      ) {
        this.interfaceObjectType = interfaceObjectType;
        this.objectInstance = objectInstance;
        this.propertyId = propertyId;
        this.numberOfElements = numberOfElements;
        this.startIndex = startIndex;
      }

      messageCode = MESSAGE_CODE_FIELD["M_PropRead.req"].CEMI.value; // 0xFC
      interfaceObjectType: number = 0;
      objectInstance: number = 0;
      propertyId: number = 0;
      numberOfElements: number = 1;
      startIndex: number = 1;

      toBuffer(): Buffer {
        const buffer = Buffer.alloc(7);
        buffer.writeUInt8(this.messageCode, 0);
        buffer.writeUInt16BE(this.interfaceObjectType, 1);
        buffer.writeUInt8(this.objectInstance, 3);
        buffer.writeUInt8(this.propertyId, 4);
        buffer.writeUInt16BE((this.startIndex & 0x0fff) | ((this.numberOfElements & 0x0f) << 12), 5);
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          interfaceObjectType: this.interfaceObjectType,
          objectInstance: this.objectInstance,
          propertyId: this.propertyId,
          numberOfElements: this.numberOfElements,
          startIndex: this.startIndex,
        };
      }

      static fromBuffer(buffer: Buffer): M_PropRead_req {
        if (buffer.length < 7) throw new Error("Buffer too short for M_PropRead.req");
        const messageCode = buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["M_PropRead.req"].CEMI.value)
          throw new Error(`Invalid Message Code for M_PropRead.req: expected 0xFC, got 0x${messageCode.toString(16)}`);

        const interfaceObjectType = buffer.readUInt16BE(1);
        const objectInstance = buffer.readUInt8(3);
        const propertyId = buffer.readUInt8(4);
        const byte5 = buffer.readUInt16BE(5);
        const startIndex = byte5 & 0x0fff;
        const numberOfElements = (byte5 >> 12) & 0x0f;

        return new M_PropRead_req(interfaceObjectType, objectInstance, propertyId, numberOfElements, startIndex);
      }
    },
    "M_PropRead.con": class M_PropRead_con implements ServiceMessage {
      constructor(
        interfaceObjectType: number,
        objectInstance: number,
        propertyId: number,
        numberOfElements: number,
        startIndex: number,
        data: Buffer,
      ) {
        this.interfaceObjectType = interfaceObjectType;
        this.objectInstance = objectInstance;
        this.propertyId = propertyId;
        this.numberOfElements = numberOfElements;
        this.startIndex = startIndex;
        this.data = data;
      }

      messageCode = MESSAGE_CODE_FIELD["M_PropRead.con"].CEMI.value; // 0xFB
      interfaceObjectType: number = 0;
      objectInstance: number = 0;
      propertyId: number = 0;
      numberOfElements: number = 1;
      startIndex: number = 1;
      data: Buffer = Buffer.alloc(0);

      toBuffer(): Buffer {
        const buffer = Buffer.alloc(7 + this.data.length);
        buffer.writeUInt8(this.messageCode, 0);
        buffer.writeUInt16BE(this.interfaceObjectType, 1);
        buffer.writeUInt8(this.objectInstance, 3);
        buffer.writeUInt8(this.propertyId, 4);
        buffer.writeUInt16BE((this.startIndex & 0x0fff) | ((this.numberOfElements & 0x0f) << 12), 5);
        this.data.copy(buffer, 7);
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          interfaceObjectType: this.interfaceObjectType,
          objectInstance: this.objectInstance,
          propertyId: this.propertyId,
          numberOfElements: this.numberOfElements,
          startIndex: this.startIndex,
        };
      }

      static fromBuffer(buffer: Buffer): M_PropRead_con {
        if (buffer.length < 7) throw new Error("Buffer too short for M_PropRead.con");
        const messageCode = buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["M_PropRead.con"].CEMI.value)
          throw new Error(`Invalid Message Code for M_PropRead.con: expected 0xFB, got 0x${messageCode.toString(16)}`);

        const interfaceObjectType = buffer.readUInt16BE(1);
        const objectInstance = buffer.readUInt8(3);
        const propertyId = buffer.readUInt8(4);
        const byte5 = buffer.readUInt16BE(5);
        const startIndex = byte5 & 0x0fff;
        const numberOfElements = (byte5 >> 12) & 0x0f;
        const data = buffer.subarray(7);

        return new M_PropRead_con(interfaceObjectType, objectInstance, propertyId, numberOfElements, startIndex, data);
      }
    },

    // ---------------------------------------------------------------------
    // M_PropWrite
    // ---------------------------------------------------------------------
    "M_PropWrite.req": class M_PropWrite_req implements ServiceMessage {
      constructor(
        interfaceObjectType: number,
        objectInstance: number,
        propertyId: number,
        numberOfElements: number,
        startIndex: number,
        data: Buffer,
      ) {
        this.interfaceObjectType = interfaceObjectType;
        this.objectInstance = objectInstance;
        this.propertyId = propertyId;
        this.numberOfElements = numberOfElements;
        this.startIndex = startIndex;
        this.data = data;
      }

      messageCode = MESSAGE_CODE_FIELD["M_PropWrite.req"].CEMI.value; // 0xF6
      interfaceObjectType: number = 0;
      objectInstance: number = 0;
      propertyId: number = 0;
      numberOfElements: number = 1;
      startIndex: number = 1;
      data: Buffer = Buffer.alloc(0);

      toBuffer(): Buffer {
        const buffer = Buffer.alloc(7 + this.data.length);
        buffer.writeUInt8(this.messageCode, 0);
        buffer.writeUInt16BE(this.interfaceObjectType, 1);
        buffer.writeUInt8(this.objectInstance, 3);
        buffer.writeUInt8(this.propertyId, 4);
        buffer.writeUInt16BE((this.startIndex & 0x0fff) | ((this.numberOfElements & 0x0f) << 12), 5);
        this.data.copy(buffer, 7);
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          interfaceObjectType: this.interfaceObjectType,
          objectInstance: this.objectInstance,
          propertyId: this.propertyId,
          numberOfElements: this.numberOfElements,
          startIndex: this.startIndex,
        };
      }

      static fromBuffer(buffer: Buffer): M_PropWrite_req {
        if (buffer.length < 7) throw new Error("Buffer too short for M_PropWrite.req");
        const messageCode = buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["M_PropWrite.req"].CEMI.value)
          throw new Error(`Invalid Message Code for M_PropWrite.req: expected 0xF6, got 0x${messageCode.toString(16)}`);

        const interfaceObjectType = buffer.readUInt16BE(1);
        const objectInstance = buffer.readUInt8(3);
        const propertyId = buffer.readUInt8(4);
        const byte5 = buffer.readUInt16BE(5);
        const startIndex = byte5 & 0x0fff;
        const numberOfElements = (byte5 >> 12) & 0x0f;
        const data = buffer.subarray(7);

        return new M_PropWrite_req(interfaceObjectType, objectInstance, propertyId, numberOfElements, startIndex, data);
      }
    },

    "M_PropWrite.con": class M_PropWrite_con implements ServiceMessage {
      constructor(
        interfaceObjectType: number,
        objectInstance: number,
        propertyId: number,
        numberOfElements: number,
        startIndex: number,
        errorInfo: ErrorCodeSet = ErrorCodeSet.Unspecified_Error,
      ) {
        this.interfaceObjectType = interfaceObjectType;
        this.objectInstance = objectInstance;
        this.propertyId = propertyId;
        this.numberOfElements = numberOfElements;
        this.startIndex = startIndex;
        this.errorInfo = errorInfo;
      }

      messageCode = MESSAGE_CODE_FIELD["M_PropWrite.con"].CEMI.value; // 0xF5
      interfaceObjectType: number = 0;
      objectInstance: number = 0;
      propertyId: number = 0;
      numberOfElements: number = 1;
      startIndex: number = 1;
      errorInfo: number = 0;

      toBuffer(): Buffer {
        const buffer = Buffer.alloc(this.numberOfElements === 0 ? 8 : 7);
        buffer.writeUInt8(this.messageCode, 0);
        buffer.writeUInt16BE(this.interfaceObjectType, 1);
        buffer.writeUInt8(this.objectInstance, 3);
        buffer.writeUInt8(this.propertyId, 4);
        buffer.writeUInt16BE((this.startIndex & 0x0fff) | ((this.numberOfElements & 0x0f) << 12), 5);
        if (this.numberOfElements === 0) {
          buffer.writeUint8(this.errorInfo, 7);
        }
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          interfaceObjectType: this.interfaceObjectType,
          objectInstance: this.objectInstance,
          propertyId: this.propertyId,
          numberOfElements: this.numberOfElements,
          startIndex: this.startIndex,
        };
      }

      static fromBuffer(buffer: Buffer): M_PropWrite_con {
        if (buffer.length < 7) throw new Error("Buffer too short for M_PropWrite.con");
        const messageCode = buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["M_PropWrite.con"].CEMI.value)
          throw new Error(`Invalid Message Code for M_PropWrite.con: expected 0xF5, got 0x${messageCode.toString(16)}`);

        const interfaceObjectType = buffer.readUInt16BE(1);
        const objectInstance = buffer.readUInt8(3);
        const propertyId = buffer.readUInt8(4);
        const byte5 = buffer.readUInt16BE(5);
        const startIndex = byte5 & 0x0fff;
        const numberOfElements = (byte5 >> 12) & 0x0f;

        let errorInfo = ErrorCodeSet.Unspecified_Error;
        if (numberOfElements === 0 && buffer.length >= 8) {
          errorInfo = buffer.readUint8(7);
        }

        return new M_PropWrite_con(
          interfaceObjectType,
          objectInstance,
          propertyId,
          numberOfElements,
          startIndex,
          errorInfo,
        );
      }
    },
    // ---------------------------------------------------------------------
    // M_PropInfo
    // ---------------------------------------------------------------------
    "M_PropInfo.ind": class M_PropInfo_ind implements ServiceMessage {
      constructor(
        interfaceObjectType: number,
        objectInstance: number,
        propertyId: number,
        numberOfElements: number,
        startIndex: number,
        data: Buffer,
      ) {
        this.interfaceObjectType = interfaceObjectType;
        this.objectInstance = objectInstance;
        this.propertyId = propertyId;
        this.numberOfElements = numberOfElements;
        this.startIndex = startIndex;
        this.data = data;
      }

      messageCode = MESSAGE_CODE_FIELD["M_PropInfo.ind"].CEMI.value; // 0xF7
      interfaceObjectType: number = 0;
      objectInstance: number = 0;
      propertyId: number = 0;
      numberOfElements: number = 1;
      startIndex: number = 1;
      data: Buffer = Buffer.alloc(0);

      toBuffer(): Buffer {
        const buffer = Buffer.alloc(7 + this.data.length);
        buffer.writeUInt8(this.messageCode, 0);
        buffer.writeUInt16BE(this.interfaceObjectType, 1);
        buffer.writeUInt8(this.objectInstance, 3);
        buffer.writeUInt8(this.propertyId, 4);
        buffer.writeUInt16BE((this.startIndex & 0x0fff) | ((this.numberOfElements & 0x0f) << 12), 5);
        this.data.copy(buffer, 7);
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          interfaceObjectType: this.interfaceObjectType,
          objectInstance: this.objectInstance,
          propertyId: this.propertyId,
          numberOfElements: this.numberOfElements,
          startIndex: this.startIndex,
          data: this.data,
        };
      }

      static fromBuffer(buffer: Buffer): M_PropInfo_ind {
        if (buffer.length < 7) throw new Error("Buffer too short for M_PropInfo.ind");

        const messageCode = buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["M_PropInfo.ind"].CEMI.value)
          throw new Error(`Invalid Message Code for M_PropInfo.ind: expected 0xF7, got 0x${messageCode.toString(16)}`);

        const interfaceObjectType = buffer.readUInt16BE(1);
        const objectInstance = buffer.readUInt8(3);
        const propertyId = buffer.readUInt8(4);
        const byte5 = buffer.readUInt16BE(5);
        const startIndex = byte5 & 0x0fff;
        const numberOfElements = (byte5 >> 12) & 0x0f;
        const data = buffer.subarray(7);

        return new M_PropInfo_ind(interfaceObjectType, objectInstance, propertyId, numberOfElements, startIndex, data);
      }
    },

    // ---------------------------------------------------------------------
    // M_FuncPropCommand
    // ---------------------------------------------------------------------
    "M_FuncPropCommand.req": class M_FuncPropCommand_req implements ServiceMessage {
      constructor(interfaceObjectType: number, objectInstance: number, propertyIndentifier: number, data: Buffer) {
        this.interfaceObjectType = interfaceObjectType;
        this.objectInstance = objectInstance;
        this.propertyId = propertyIndentifier;
        this.data = data;
      }

      messageCode = MESSAGE_CODE_FIELD["M_FuncPropCommand.req"].CEMI.value; // 0xF8
      interfaceObjectType: number = 0;
      objectInstance: number = 0;
      propertyId: number = 0;
      data: Buffer = Buffer.alloc(0);

      toBuffer(): Buffer {
        const buffer = Buffer.alloc(5 + this.data.length);
        buffer.writeUint8(this.messageCode, 0);
        buffer.writeUint16BE(this.interfaceObjectType, 1);
        buffer.writeUint8(this.objectInstance, 3);
        buffer.writeUint8(this.propertyId, 4);
        this.data.copy(buffer, 5);
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          interfaceObjectType: this.interfaceObjectType,
          objectInstance: this.objectInstance,
          propertyId: this.propertyId,
          data: this.data,
        };
      }

      static fromBuffer(buffer: Buffer) {
        if (buffer.length < 5) throw new Error("Buffer too short for M_FuncPropCommand.req");
        const messageCode = buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["M_FuncPropCommand.req"].CEMI.value)
          throw new Error(
            `Invalid Message Code for M_FuncPropCommand.req: expected 0xF8, got 0x${messageCode.toString(16)}`,
          );

        const interfaceObjectType = buffer.readUInt16BE(1);
        const objectInstance = buffer.readUInt8(3);
        const propertyId = buffer.readUInt8(4);
        const data = buffer.subarray(5);
        return new M_FuncPropCommand_req(interfaceObjectType, objectInstance, propertyId, data);
      }
    },
    "M_FuncPropCommand.con": class M_FuncPropCommand_con implements ServiceMessage {
      constructor(
        interfaceObjectType: number,
        objectInstance: number,
        propertyIndentifier: number,
        return_code: number,
        data: Buffer,
      ) {
        this.interfaceObjectType = interfaceObjectType;
        this.objectInstance = objectInstance;
        this.propertyId = propertyIndentifier;
        this.return_code = return_code;
        this.data = data;
      }

      messageCode = MESSAGE_CODE_FIELD["M_FuncPropCommand.con"].CEMI.value; // 0xFA
      interfaceObjectType: number = 0;
      objectInstance: number = 0;
      propertyId: number = 0;
      return_code: number = 0;
      data: Buffer = Buffer.alloc(0);

      toBuffer(): Buffer {
        const buffer = Buffer.alloc(6 + this.data.length);
        buffer.writeUint8(this.messageCode, 0);
        buffer.writeUint16BE(this.interfaceObjectType, 1);
        buffer.writeUint8(this.objectInstance, 3);
        buffer.writeUint8(this.propertyId, 4);
        buffer.writeUint8(this.return_code, 5);
        this.data.copy(buffer, 6);
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          interfaceObjectType: this.interfaceObjectType,
          objectInstance: this.objectInstance,
          propertyId: this.propertyId,
          return_code: this.return_code,
          data: this.data,
        };
      }

      static fromBuffer(buffer: Buffer) {
        if (buffer.length < 6) throw new Error("Buffer too short for M_FuncPropCommand.con");
        const messageCode = buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["M_FuncPropCommand.con"].CEMI.value)
          throw new Error(
            `Invalid Message Code for M_FuncPropCommand.con: expected 0xFA, got 0x${messageCode.toString(16)}`,
          );

        const interfaceObjectType = buffer.readUInt16BE(1);
        const objectInstance = buffer.readUInt8(3);
        const propertyId = buffer.readUInt8(4);
        const return_code = buffer.readUint8(5);
        const data = buffer.subarray(6);
        return new M_FuncPropCommand_con(interfaceObjectType, objectInstance, propertyId, return_code, data);
      }
    },
    "M_FuncPropStateRead.req": class M_FuncPropStateRead_req implements ServiceMessage {
      constructor(interfaceObjectType: number, objectInstance: number, propertyIndentifier: number, data: Buffer) {
        this.interfaceObjectType = interfaceObjectType;
        this.objectInstance = objectInstance;
        this.propertyId = propertyIndentifier;
        this.data = data;
      }

      messageCode = MESSAGE_CODE_FIELD["M_FuncPropStateRead.req"].CEMI.value; // 0xF9
      interfaceObjectType: number = 0;
      objectInstance: number = 0;
      propertyId: number = 0;
      data: Buffer = Buffer.alloc(0);

      toBuffer(): Buffer {
        const buffer = Buffer.alloc(5 + this.data.length);
        buffer.writeUint8(this.messageCode, 0);
        buffer.writeUint16BE(this.interfaceObjectType, 1);
        buffer.writeUint8(this.objectInstance, 3);
        buffer.writeUint8(this.propertyId, 4);
        this.data.copy(buffer, 5);
        return buffer;
      }

      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
          interfaceObjectType: this.interfaceObjectType,
          objectInstance: this.objectInstance,
          propertyId: this.propertyId,
          data: this.data,
        };
      }

      static fromBuffer(buffer: Buffer) {
        if (buffer.length < 5) throw new Error("Buffer too short for M_FuncPropStateRead.req");
        const messageCode = buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["M_FuncPropStateRead.req"].CEMI.value)
          throw new Error(
            `Invalid Message Code for M_FuncPropStateRead.req: expected 0xF9, got 0x${messageCode.toString(16)}`,
          );

        const interfaceObjectType = buffer.readUInt16BE(1);
        const objectInstance = buffer.readUInt8(3);
        const propertyId = buffer.readUInt8(4);
        const data = buffer.subarray(5);
        return new M_FuncPropStateRead_req(interfaceObjectType, objectInstance, propertyId, data);
      }
    },
    // ---------------------------------------------------------------------
    // M_Reset
    // ---------------------------------------------------------------------
    "M_Reset.req": class M_Reset_req implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["M_Reset.req"].CEMI.value; // 0xF1

      toBuffer(): Buffer {
        const buffer = Buffer.alloc(1);
        buffer.writeUInt8(this.messageCode, 0);
        return buffer;
      }
      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
        };
      }

      static fromBuffer(buffer: Buffer): M_Reset_req {
        if (buffer.length < 1) throw new Error("Buffer too short for M_Reset.req");
        const messageCode = buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["M_Reset.req"].CEMI.value)
          throw new Error(`Invalid MC for M_Reset.req: 0x${messageCode.toString(16)}`);
        return new M_Reset_req();
      }
    },
    "M_Reset.ind": class M_Reset_ind implements ServiceMessage {
      messageCode = MESSAGE_CODE_FIELD["M_Reset.ind"].CEMI.value; // 0xF0

      toBuffer(): Buffer {
        const buffer = Buffer.alloc(1);
        buffer.writeUInt8(this.messageCode, 0);
        return buffer;
      }
      describe() {
        return {
          obj: this.constructor.name,
          messageCode: this.messageCode,
        };
      }

      static fromBuffer(buffer: Buffer): M_Reset_ind {
        if (buffer.length < 1) throw new Error("Buffer too short for M_Reset.ind");
        const messageCode = buffer.readUInt8(0);
        if (messageCode !== MESSAGE_CODE_FIELD["M_Reset.ind"].CEMI.value)
          throw new Error(`Invalid MC for M_Reset.ind: 0x${messageCode.toString(16)}`);
        return new M_Reset_ind();
      }
    },
  } as const;

  static {
    const groups = [CEMI.DataLinkLayerCEMI, CEMI.TransportLayerCEMI, CEMI.ManagementCEMI];
    for (const group of groups) {
      for (const [key, cls] of Object.entries(group)) {
        const code = (MESSAGE_CODE_FIELD as any)[key]?.CEMI?.value;
        if (typeof code === "number" && code >= 0 && code < 256 && CEMI._fromBufferTable[code] === undefined) {
          CEMI._fromBufferTable[code] = (cls as any).fromBuffer;
        }
      }
    }
  }
}

// !! Type check in all class

type KeysOfCEMI = "DataLinkLayerCEMI" | "TransportLayerCEMI" | "ManagementCEMI";

type ExcludedServices = never;

type CEMIServiceConstructor<T> = T extends { new (...args: any[]): infer I }
  ? {
      new (...args: any[]): I;
      fromBuffer(buffer: Buffer): I;
    }
  : never;

type CEMIValidator = {
  [K in KeysOfCEMI]: {
    [S in keyof (typeof CEMI)[K]]: S extends ExcludedServices
      ? any
      : (typeof CEMI)[K][S] extends { new (...args: any[]): any }
        ? CEMIServiceConstructor<(typeof CEMI)[K][S]>
        : any;
  };
};

CEMI satisfies CEMIValidator;

type CEMIClasses = { [K in KeysOfCEMI]: (typeof CEMI)[K][keyof (typeof CEMI)[K]] }[KeysOfCEMI];

export type CEMIInstance = InstanceType<CEMIClasses>;
