import { ServiceMessage } from "../../../@types/interfaces/ServiceMessage";
import { TPCI, TPCIType } from "../interfaces/TPCI";
import { APDU } from "./APDU";

const EMPTY_BUFFER = Buffer.alloc(0);

export class TPDU implements ServiceMessage {
  tpci: TPCI;
  apdu: APDU;
  data: Buffer;

  constructor(
    tpci: TPCI = new TPCI(TPCIType.T_DATA_GROUP_PDU),
    apdu: APDU = new APDU(),
    data: Buffer = EMPTY_BUFFER,
  ) {
    this.tpci = tpci;
    this.apdu = apdu;
    this.data = data;
  }

  /**
   * Get length all TPDU in O(1) without allocating a Buffer
   */
  get length(): number {
    return this.tpci.dataControlFlag ? 1 : 1 + this.apdu.length;
  }

  get TSDU() {
    return this.apdu;
  }

  /**
   * Escribe el TPDU directamente en `target` comenzando en `offset` y devuelve los bytes escritos.
   */
  writeTo(target: Buffer, offset: number): number {
    if (this.tpci.dataControlFlag) {
      target[offset] = this.tpci.getValue();
      return 1;
    }
    const apduLen = this.apdu.length;
    const apciVal = this.apdu.apci.value;
    this.tpci.first2bitsOfAPCI = (apciVal >> 8) & 0x03;
    target[offset] = this.tpci.getValue();
    if (apduLen > 0) {
      const low = apciVal & 0xff;
      if (this.data.length > 0) {
        if (this.apdu.isShort) {
          target[offset + 1] = (low & 0xc0) | (this.data[0] & 0x3f);
          if (apduLen > 1) {
            target.fill(0, offset + 2, offset + 1 + apduLen);
          }
        } else {
          target[offset + 1] = low;
          const maxCopy = apduLen - 1;
          const copied = maxCopy > 0 ? this.data.copy(target, offset + 2, 0, Math.min(this.data.length, maxCopy)) : 0;
          if (copied < maxCopy) {
            target.fill(0, offset + 2 + copied, offset + 1 + apduLen);
          }
        }
      } else {
        target[offset + 1] = low;
        if (apduLen > 1) {
          target.fill(0, offset + 2, offset + 1 + apduLen);
        }
      }
    }
    return 1 + apduLen;
  }

  /**
   * Devuelve un buffer con TPCI/APCI + data
   */
  toBuffer(): Buffer {
    if (this.tpci.dataControlFlag) {
      return Buffer.from([this.tpci.getValue()]);
    }
    const len = 1 + this.apdu.length;
    const buffer = Buffer.alloc(len);
    this.writeTo(buffer, 0);
    return buffer;
  }

  describe() {
    return {
      obj: this.constructor.name,
      layer: "Transport Layer (TPDU)",
      tpci: this.tpci.describe(),
      APDU: this.apdu.describe(),
    };
  }

  /**
   * Crea una instancia de TPDU.
   * Estructura: [TPCI + APCI_High] [APCI_Low + Data] [Data...]
   */
  static fromBuffer(buffer: Buffer): TPDU {
    if (buffer.length < 1) throw new Error("Buffer too short for TPDU");

    const apdu = APDU.fromBuffer(buffer);
    return new TPDU(apdu.tpci, apdu, apdu.data);
  }
}
