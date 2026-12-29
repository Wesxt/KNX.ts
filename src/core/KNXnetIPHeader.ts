import { KNXnetIPServiceType } from "./enum/KNXnetIPEnum";

export class KNXnetIPHeader {
  public static readonly HEADER_SIZE_10 = 0x06;
  public static readonly KNXNETIP_VERSION_10 = 0x10;

  constructor(
    public serviceType: KNXnetIPServiceType,
    public totalLength: number
  ) {}

  static writeTo(target: Buffer, offset: number, serviceType: KNXnetIPServiceType, totalLength: number): void {
    target[offset] = KNXnetIPHeader.HEADER_SIZE_10;
    target[offset + 1] = KNXnetIPHeader.KNXNETIP_VERSION_10;
    target.writeUInt16BE(serviceType, offset + 2);
    target.writeUInt16BE(totalLength, offset + 4);
  }

  static validateAndRead(buffer: Buffer, offset: number = 0): number {
    if (buffer.length - offset < 6) {
      throw new Error("Buffer too short for KNXnet/IP Header");
    }
    const headerSize = buffer[offset];
    const version = buffer[offset + 1];

    if (headerSize !== KNXnetIPHeader.HEADER_SIZE_10) {
      throw new Error(`Invalid Header Size: ${headerSize}`);
    }
    if (version !== KNXnetIPHeader.KNXNETIP_VERSION_10) {
      throw new Error(`Invalid Protocol Version: ${version}`);
    }

    const serviceType = buffer.readUInt16BE(offset + 2);
    const totalLength = buffer.readUInt16BE(offset + 4);
    return ((serviceType << 16) | totalLength) >>> 0;
  }

  toBuffer(): Buffer {
    const buffer = Buffer.alloc(6);
    KNXnetIPHeader.writeTo(buffer, 0, this.serviceType, this.totalLength);
    return buffer;
  }

  static fromBuffer(buffer: Buffer): KNXnetIPHeader {
    const packed = KNXnetIPHeader.validateAndRead(buffer, 0);
    return new KNXnetIPHeader((packed >>> 16) as KNXnetIPServiceType, packed & 0xffff);
  }
}
