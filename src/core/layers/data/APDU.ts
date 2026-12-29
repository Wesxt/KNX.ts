import { ServiceMessage } from "../../../@types/interfaces/ServiceMessage";
import { KNXHelper } from "../../../utils/KNXHelper";
import { APCIEnum } from "../../enum/APCIEnum";
import { APCI } from "../interfaces/APCI";
import { TPCI, TPCIType } from "../interfaces/TPCI";

const EMPTY_BUFFER = Buffer.alloc(0);

const KNOWN_APCI_TABLE = new Uint8Array(1024);
for (let i = 0; i < 1024; i++) {
  if (APCIEnum[i] !== undefined) {
    KNOWN_APCI_TABLE[i] = 1;
  }
}

export class APDU implements ServiceMessage {
  tpci: TPCI;
  apci: APCI;
  data: Buffer;
  isShort: boolean;

  constructor(
    tpci: TPCI = new TPCI(TPCIType.T_DATA_GROUP_PDU),
    apci: APCI = new APCI(APCIEnum.A_GroupValue_Write_Protocol_Data_Unit),
    data: Buffer = EMPTY_BUFFER,
    isShort: boolean = false,
  ) {
    this.tpci = tpci;
    this.apci = apci;
    this.data = data;
    this.isShort = isShort;
  }

  get length(): number {
    return KNXHelper.GetDataLength(this.data, this.isShort);
  }

  /**
   * Escribe el APDU directamente en `target` comenzando en `offset` y devuelve los bytes escritos.
   */
  writeTo(target: Buffer, offset: number): number {
    if (this.tpci.dataControlFlag) {
      target[offset] = this.tpci.getValue();
      return 1;
    }
    const len = this.length;
    const apciVal = this.apci.value;
    this.tpci.first2bitsOfAPCI = (apciVal >> 8) & 0x03;
    target[offset] = this.tpci.getValue();
    if (len > 0) {
      const low = apciVal & 0xff;
      if (this.data.length > 0) {
        if (this.isShort) {
          target[offset + 1] = (low & 0xc0) | (this.data[0] & 0x3f);
        } else {
          target[offset + 1] = low;
          this.data.copy(target, offset + 2);
        }
      } else {
        target[offset + 1] = low;
      }
    }
    return 1 + len;
  }

  /**
   * Devuelve un buffer con TPCI/APCI + data
   */
  toBuffer(): Buffer {
    if (this.tpci.dataControlFlag) {
      return Buffer.from([this.tpci.getValue()]);
    }
    const len = this.length;
    const buffer = Buffer.alloc(1 + len);
    this.writeTo(buffer, 0);
    return buffer;
  }

  describe() {
    return {
      obj: this.constructor.name,
      layer: "Application Layer (APDU)",
      tpci: this.tpci.describe(),
      apci: this.apci.describe(),
      data: this.data,
    };
  }

  /**
   * Crea una instancia de APDU reconstruyendo APCI y Datos.
   * Maneja la lógica de bits mezclados según Spec 03.03.07.
   */
  static fromBuffer(buffer: Buffer): APDU {
    if (buffer.length < 1) throw new Error("Buffer too short for APDU");

    // 1. Reconstruir el APCI (10 bits)
    // Byte 0: [T T T T T T A9 A8]  -> Nos interesan los últimos 2 bits
    // Byte 1 puede contener los 8 bits bajos del APCI en servicios extendidos
    // o solo los 4 bits altos del APCI en servicios optimizados con datos cortos.

    const byte0 = buffer[0];
    const byte1 = buffer.length > 1 ? buffer[1] : 0;

    // ** Se evita usar la mascara 0xfc para que el tpci tenga los dos bits más
    // ** significativos del APCI
    const tpci = new TPCI(byte0);

    // Parte Alta APCI (2 bits): Byte 0 & 0000 0011
    const apciHigh = byte0 & 0x03;

    const fullApciValue = (apciHigh << 8) | byte1;
    const shortApciValue = (apciHigh << 8) | (byte1 & 0xc0);
    const hasFullApciCommand = KNOWN_APCI_TABLE[fullApciValue] === 1;
    const apciValue = buffer.length > 2 || hasFullApciCommand ? fullApciValue : shortApciValue;

    const apci = new APCI(apciValue);

    // 2. Extraer los Datos (Payload)
    let data: Buffer;
    let isShort = false;

    // Regla de longitud KNX:
    // Si el TPDU tiene longitud > 2 bytes, los datos comienzan en el byte 2 (Extended Data).
    // Si el TPDU tiene longitud == 2 bytes, los datos son los 6 bits bajos del byte 1 (Optimized/Short Data).

    if (buffer.length > 2) {
      // Caso: Datos largos (> 6 bits o estructurados)
      // Ejemplo: Escribir un flotante (4 bytes) -> buffer total 1 + 1 + 4 = 6 bytes.
      // Los datos empiezan en el índice 2.
      data = buffer.subarray(2);
      isShort = false;
    } else if (hasFullApciCommand && fullApciValue !== shortApciValue) {
      data = EMPTY_BUFFER;
      isShort = false;
    } else if (buffer.length === 2) {
      // Caso: Datos cortos (<= 6 bits)
      // Ejemplo: Escribir Booleano (ON/OFF) o 3-bit scaling.
      // Los datos están en los últimos 6 bits del byte 1.
      // Máscara: 0011 1111 (0x3F)
      const shortBuf = Buffer.alloc(1);
      shortBuf[0] = byte1 & 0x3f;
      data = shortBuf;
      isShort = true;
    } else {
      // Caso raro: Longitud 1 (Solo comando sin datos, ej. Read request)
      data = EMPTY_BUFFER;
      isShort = false;
    }

    return new APDU(tpci, apci, data, isShort);
  }
}
