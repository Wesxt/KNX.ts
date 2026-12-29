import { KNXnetIPHeader } from "./KNXnetIPHeader";
import { HPAI } from "./KNXnetIPStructures";
import { KNXnetIPServiceType, HostProtocolCode, SecureSessionStatus } from "./enum/KNXnetIPEnum";
import {
  buildNonceB0,
  buildNonceCtr0,
  ccmComputeAuthMac,
  ccmDecrypt,
  ccmEncrypt,
  ccmVerifyAuthMac,
  SESSION_AUTH_B0,
  SESSION_AUTH_CTR0,
} from "../security/KnxCcm";

export const SECURE_WRAPPER_OVERHEAD = 38; // Header(6) + SessionID(2) + Seq(6) + Serial(6) + Tag(2) + MAC(16)
export const SECURE_WRAPPER_MIN_LENGTH = 44; // 38 + minimum 6-byte inner KNXnet/IP Header
export const SESSION_REQUEST_LENGTH = 46;
export const SESSION_RESPONSE_LENGTH = 56;
export const SESSION_AUTHENTICATE_LENGTH = 24;
export const SESSION_STATUS_LENGTH = 8;
export const TIMER_NOTIFY_LENGTH = 36;

const TWO_POW_32 = 0x100000000;
const TIMER_NOTIFY_HEADER = Buffer.from([
  KNXnetIPHeader.HEADER_SIZE_10,
  KNXnetIPHeader.KNXNETIP_VERSION_10,
  (KNXnetIPServiceType.TIMER_NOTIFY >> 8) & 0xff,
  KNXnetIPServiceType.TIMER_NOTIFY & 0xff,
  0x00,
  TIMER_NOTIFY_LENGTH,
]);

export function writeUInt48BEInto(buf: Buffer, offset: number, value: bigint | number): void {
  if (typeof value === "number") {
    const val = Math.floor(value);
    const high = Math.floor(val / TWO_POW_32);
    const low = val >>> 0;
    buf.writeUInt16BE(high & 0xffff, offset);
    buf.writeUInt32BE(low, offset + 2);
    return;
  }
  buf.writeUInt16BE(Number((value >> 32n) & 0xffffn), offset);
  buf.writeUInt32BE(Number(value & 0xffffffffn), offset + 2);
}

export function writeUInt48BE(value: bigint | number): Buffer {
  const buf = Buffer.alloc(6);
  writeUInt48BEInto(buf, 0, value);
  return buf;
}

export function readUInt48BE(buffer: Buffer, offset: number = 0): bigint {
  const high = buffer.readUInt16BE(offset);
  const low = buffer.readUInt32BE(offset + 2);
  return BigInt(high * TWO_POW_32 + low);
}

/**
 * SESSION_REQUEST (0x0951) frame (03_08_09 §2.2.3.6).
 */
export class SessionRequest {
  public readonly hpai: HPAI;
  public readonly clientPublicKey: Buffer;

  constructor(clientPublicKey: Buffer, hpai: HPAI = HPAI.NULL_TCP_HPAI) {
    if (clientPublicKey.length !== 32) {
      throw new Error(`Invalid client ECDH public key length: ${clientPublicKey.length} (expected 32)`);
    }
    this.hpai = hpai;
    this.clientPublicKey = Buffer.from(clientPublicKey);
  }

  public toBuffer(): Buffer {
    const hpaiBuf = this.hpai.toBuffer();
    const totalLength = KNXnetIPHeader.HEADER_SIZE_10 + hpaiBuf.length + 32;
    const out = Buffer.alloc(totalLength);
    KNXnetIPHeader.writeTo(out, 0, KNXnetIPServiceType.SESSION_REQUEST, totalLength);
    hpaiBuf.copy(out, 6);
    this.clientPublicKey.copy(out, 6 + hpaiBuf.length, 0, 32);
    return out;
  }

  public static fromBuffer(buffer: Buffer, strictTcpRouteBack: boolean = true): SessionRequest {
    if (buffer.length !== SESSION_REQUEST_LENGTH) {
      throw new Error(`Invalid SESSION_REQUEST length: ${buffer.length} (expected ${SESSION_REQUEST_LENGTH})`);
    }
    const packed = KNXnetIPHeader.validateAndRead(buffer, 0);
    if (packed >>> 16 !== KNXnetIPServiceType.SESSION_REQUEST || (packed & 0xffff) !== SESSION_REQUEST_LENGTH) {
      throw new Error("Invalid SESSION_REQUEST header");
    }
    const hpai = HPAI.fromBuffer(buffer.subarray(6, 14));
    if (
      strictTcpRouteBack &&
      (hpai.protocol !== HostProtocolCode.IPV4_TCP || hpai.ipAddress !== "0.0.0.0" || hpai.port !== 0)
    ) {
      throw new Error("SESSION_REQUEST must contain a TCP route-back HPAI (0.0.0.0:0)");
    }
    const clientPublicKey = buffer.subarray(14, 46);
    return new SessionRequest(clientPublicKey, hpai);
  }
}

/**
 * SESSION_RESPONSE (0x0952) frame (03_08_09 §2.2.3.7).
 */
export class SessionResponse {
  public readonly sessionId: number;
  public readonly serverPublicKey: Buffer;
  public readonly mac: Buffer;

  constructor(sessionId: number, serverPublicKey: Buffer, mac: Buffer) {
    if (sessionId <= 0 || sessionId > 0xffff) {
      throw new Error(`Invalid unicast Secure Session Identifier: ${sessionId}`);
    }
    if (serverPublicKey.length !== 32) {
      throw new Error(`Invalid server ECDH public key length: ${serverPublicKey.length} (expected 32)`);
    }
    if (mac.length !== 16) {
      throw new Error(`Invalid SESSION_RESPONSE MAC length: ${mac.length} (expected 16)`);
    }
    this.sessionId = sessionId;
    this.serverPublicKey = Buffer.from(serverPublicKey);
    this.mac = Buffer.from(mac);
  }

  public static createAuthenticated(
    sessionId: number,
    serverPublicKey: Buffer,
    clientPublicKey: Buffer,
    deviceAuthCode16: Buffer,
  ): SessionResponse {
    const aad = Buffer.alloc(40);
    KNXnetIPHeader.writeTo(aad, 0, KNXnetIPServiceType.SESSION_RESPONSE, SESSION_RESPONSE_LENGTH);
    aad.writeUInt16BE(sessionId, 6);
    for (let i = 0; i < 32; i++) {
      aad[8 + i] = clientPublicKey[i] ^ serverPublicKey[i];
    }
    const mac = ccmComputeAuthMac(deviceAuthCode16, aad, SESSION_AUTH_CTR0, SESSION_AUTH_B0);
    return new SessionResponse(sessionId, serverPublicKey, mac);
  }

  public verifyMac(clientPublicKey: Buffer, deviceAuthCode16: Buffer): boolean {
    const aad = Buffer.alloc(40);
    KNXnetIPHeader.writeTo(aad, 0, KNXnetIPServiceType.SESSION_RESPONSE, SESSION_RESPONSE_LENGTH);
    aad.writeUInt16BE(this.sessionId, 6);
    for (let i = 0; i < 32; i++) {
      aad[8 + i] = clientPublicKey[i] ^ this.serverPublicKey[i];
    }
    return ccmVerifyAuthMac(deviceAuthCode16, aad, this.mac, SESSION_AUTH_CTR0, SESSION_AUTH_B0);
  }

  public toBuffer(): Buffer {
    const out = Buffer.alloc(SESSION_RESPONSE_LENGTH);
    KNXnetIPHeader.writeTo(out, 0, KNXnetIPServiceType.SESSION_RESPONSE, SESSION_RESPONSE_LENGTH);
    out.writeUInt16BE(this.sessionId, 6);
    this.serverPublicKey.copy(out, 8, 0, 32);
    this.mac.copy(out, 40, 0, 16);
    return out;
  }

  public static fromBuffer(buffer: Buffer): SessionResponse {
    if (buffer.length !== SESSION_RESPONSE_LENGTH) {
      throw new Error(`Invalid SESSION_RESPONSE length: ${buffer.length} (expected ${SESSION_RESPONSE_LENGTH})`);
    }
    const packed = KNXnetIPHeader.validateAndRead(buffer, 0);
    if (packed >>> 16 !== KNXnetIPServiceType.SESSION_RESPONSE || (packed & 0xffff) !== SESSION_RESPONSE_LENGTH) {
      throw new Error("Invalid SESSION_RESPONSE header");
    }
    const sessionId = buffer.readUInt16BE(6);
    const serverPublicKey = buffer.subarray(8, 40);
    const mac = buffer.subarray(40, 56);
    return new SessionResponse(sessionId, serverPublicKey, mac);
  }
}

/**
 * SESSION_AUTHENTICATE (0x0953) frame (03_08_09 §2.2.3.8).
 */
export class SessionAuthenticate {
  public readonly userId: number;
  public readonly mac: Buffer;

  constructor(userId: number, mac: Buffer) {
    if (userId <= 0 || userId >= 0x80) {
      throw new Error(`Invalid KNX Secure User ID: ${userId} (must be in range 0x01..0x7F)`);
    }
    if (mac.length !== 16) {
      throw new Error(`Invalid SESSION_AUTHENTICATE MAC length: ${mac.length} (expected 16)`);
    }
    this.userId = userId;
    this.mac = Buffer.from(mac);
  }

  public static create(
    userId: number,
    clientPublicKey: Buffer,
    serverPublicKey: Buffer,
    userPasswordHash16: Buffer,
  ): SessionAuthenticate {
    const aad = Buffer.alloc(40);
    KNXnetIPHeader.writeTo(aad, 0, KNXnetIPServiceType.SESSION_AUTHENTICATE, SESSION_AUTHENTICATE_LENGTH);
    aad[6] = 0x00;
    aad[7] = userId;
    for (let i = 0; i < 32; i++) {
      aad[8 + i] = clientPublicKey[i] ^ serverPublicKey[i];
    }
    const mac = ccmComputeAuthMac(userPasswordHash16, aad, SESSION_AUTH_CTR0, SESSION_AUTH_B0);
    return new SessionAuthenticate(userId, mac);
  }

  public verifyMac(clientPublicKey: Buffer, serverPublicKey: Buffer, userPasswordHash16: Buffer): boolean {
    const aad = Buffer.alloc(40);
    KNXnetIPHeader.writeTo(aad, 0, KNXnetIPServiceType.SESSION_AUTHENTICATE, SESSION_AUTHENTICATE_LENGTH);
    aad[6] = 0x00;
    aad[7] = this.userId;
    for (let i = 0; i < 32; i++) {
      aad[8 + i] = clientPublicKey[i] ^ serverPublicKey[i];
    }
    return ccmVerifyAuthMac(userPasswordHash16, aad, this.mac, SESSION_AUTH_CTR0, SESSION_AUTH_B0);
  }

  public toBuffer(): Buffer {
    const out = Buffer.alloc(SESSION_AUTHENTICATE_LENGTH);
    KNXnetIPHeader.writeTo(out, 0, KNXnetIPServiceType.SESSION_AUTHENTICATE, SESSION_AUTHENTICATE_LENGTH);
    out[6] = 0x00;
    out[7] = this.userId;
    this.mac.copy(out, 8, 0, 16);
    return out;
  }

  public static fromBuffer(buffer: Buffer): SessionAuthenticate {
    if (buffer.length !== SESSION_AUTHENTICATE_LENGTH) {
      throw new Error(
        `Invalid SESSION_AUTHENTICATE length: ${buffer.length} (expected ${SESSION_AUTHENTICATE_LENGTH})`,
      );
    }
    const packed = KNXnetIPHeader.validateAndRead(buffer, 0);
    if (
      packed >>> 16 !== KNXnetIPServiceType.SESSION_AUTHENTICATE ||
      (packed & 0xffff) !== SESSION_AUTHENTICATE_LENGTH
    ) {
      throw new Error("Invalid SESSION_AUTHENTICATE header");
    }
    const reserved = buffer[6];
    if (reserved !== 0x00) {
      throw new Error(`Invalid SESSION_AUTHENTICATE reserved byte: 0x${reserved.toString(16)}`);
    }
    const userId = buffer[7];
    const mac = buffer.subarray(8, 24);
    return new SessionAuthenticate(userId, mac);
  }
}

/**
 * SESSION_STATUS (0x0954) frame (03_08_09 §2.2.3.9).
 * Always encodes to 8 octets per specification; accepts 7 or 8 octets on decoding for compatibility
 * with gateways that omit the trailing reserved octet.
 */
export class SessionStatus {
  constructor(public readonly status: SecureSessionStatus) {}

  public toBuffer(): Buffer {
    const out = Buffer.alloc(SESSION_STATUS_LENGTH);
    KNXnetIPHeader.writeTo(out, 0, KNXnetIPServiceType.SESSION_STATUS, SESSION_STATUS_LENGTH);
    out[6] = this.status & 0xff;
    out[7] = 0x00;
    return out;
  }

  public static fromBuffer(buffer: Buffer): SessionStatus {
    if (buffer.length !== SESSION_STATUS_LENGTH && buffer.length !== 7) {
      throw new Error(`Invalid SESSION_STATUS length: ${buffer.length} (expected 8 or 7)`);
    }
    const packed = KNXnetIPHeader.validateAndRead(buffer, 0);
    if (packed >>> 16 !== KNXnetIPServiceType.SESSION_STATUS || (packed & 0xffff) !== buffer.length) {
      throw new Error("Invalid SESSION_STATUS header");
    }
    if (buffer.length === 8 && buffer[7] !== 0x00) {
      throw new Error("Invalid SESSION_STATUS reserved byte");
    }
    return new SessionStatus(buffer[6] as SecureSessionStatus);
  }
}

/**
 * TIMER_NOTIFY (0x0955) frame (03_08_09 §2.2.2.4).
 */
export class TimerNotify {
  public readonly timerValue: bigint;
  public readonly serialNumber: Buffer;
  public readonly messageTag: Buffer;
  public readonly mac: Buffer;

  constructor(timerValue: bigint | number, serialNumber: Buffer, messageTag: Buffer, mac: Buffer) {
    if (serialNumber.length !== 6) throw new Error("serialNumber must be 6 bytes");
    if (messageTag.length !== 2) throw new Error("messageTag must be 2 bytes");
    if (mac.length !== 16) throw new Error("MAC must be 16 bytes");
    this.timerValue = typeof timerValue === "bigint" ? timerValue : BigInt(Math.floor(timerValue));
    this.serialNumber = Buffer.from(serialNumber);
    this.messageTag = Buffer.from(messageTag);
    this.mac = Buffer.from(mac);
  }

  public static create(
    timerValue: bigint | number,
    serialNumber: Buffer,
    messageTag: Buffer,
    backboneKey16: Buffer,
  ): TimerNotify {
    if (serialNumber.length !== 6) throw new Error("serialNumber must be 6 bytes");
    if (messageTag.length !== 2) throw new Error("messageTag must be 2 bytes");
    const b0 = Buffer.alloc(16);
    writeUInt48BEInto(b0, 0, timerValue);
    serialNumber.copy(b0, 6, 0, 6);
    messageTag.copy(b0, 12, 0, 2);
    b0[14] = 0x00;
    b0[15] = 0x00;
    const ctr0 = Buffer.alloc(16);
    b0.copy(ctr0, 0, 0, 14);
    ctr0[14] = 0xff;
    ctr0[15] = 0x00;
    const mac = ccmComputeAuthMac(backboneKey16, TIMER_NOTIFY_HEADER, ctr0, b0);
    return new TimerNotify(timerValue, serialNumber, messageTag, mac);
  }

  public verifyMac(backboneKey16: Buffer): boolean {
    const b0 = Buffer.alloc(16);
    writeUInt48BEInto(b0, 0, this.timerValue);
    this.serialNumber.copy(b0, 6, 0, 6);
    this.messageTag.copy(b0, 12, 0, 2);
    b0[14] = 0x00;
    b0[15] = 0x00;
    const ctr0 = Buffer.alloc(16);
    b0.copy(ctr0, 0, 0, 14);
    ctr0[14] = 0xff;
    ctr0[15] = 0x00;
    return ccmVerifyAuthMac(backboneKey16, TIMER_NOTIFY_HEADER, this.mac, ctr0, b0);
  }

  public toBuffer(): Buffer {
    const out = Buffer.alloc(TIMER_NOTIFY_LENGTH);
    KNXnetIPHeader.writeTo(out, 0, KNXnetIPServiceType.TIMER_NOTIFY, TIMER_NOTIFY_LENGTH);
    writeUInt48BEInto(out, 6, this.timerValue);
    this.serialNumber.copy(out, 12, 0, 6);
    this.messageTag.copy(out, 18, 0, 2);
    this.mac.copy(out, 20, 0, 16);
    return out;
  }

  public static fromBuffer(buffer: Buffer): TimerNotify {
    if (buffer.length !== TIMER_NOTIFY_LENGTH) {
      throw new Error(`Invalid TIMER_NOTIFY length: ${buffer.length} (expected ${TIMER_NOTIFY_LENGTH})`);
    }
    const packed = KNXnetIPHeader.validateAndRead(buffer, 0);
    if (packed >>> 16 !== KNXnetIPServiceType.TIMER_NOTIFY || (packed & 0xffff) !== TIMER_NOTIFY_LENGTH) {
      throw new Error("Invalid TIMER_NOTIFY header");
    }
    const timerValue = readUInt48BE(buffer, 6);
    const serialNumber = buffer.subarray(12, 18);
    const messageTag = buffer.subarray(18, 20);
    const mac = buffer.subarray(20, 36);
    return new TimerNotify(timerValue, serialNumber, messageTag, mac);
  }
}

export interface WrapFrameParams {
  sessionId: number;
  sequenceNumber: bigint | number;
  serialNumber: Buffer;
  messageTag?: Buffer;
  innerFrame: Buffer;
  key: Buffer;
}

export interface UnwrappedSecureFrame {
  sessionId: number;
  sequenceNumber: bigint;
  serialNumber: Buffer;
  messageTag: Buffer;
  innerFrame: Buffer;
}

export interface ParsedSecureWrapperHeader {
  totalLength: number;
  sessionId: number;
  sequenceNumber: bigint;
  serialNumber: Buffer;
  messageTag: Buffer;
  ciphertext: Buffer;
  mac: Buffer;
}

/**
 * SECURE_WRAPPER (0x0950) frame (03_08_09 §2.2.1.3).
 */
export class SecureWrapper {
  public static readonly DEFAULT_UNICAST_TAG = Buffer.from([0x00, 0x00]);

  /**
   * Encrypts and wraps a plain KNXnet/IP frame into a SECURE_WRAPPER (0x0950) buffer.
   */
  public static wrap(params: WrapFrameParams): Buffer {
    const { sessionId, sequenceNumber, serialNumber, innerFrame, key } = params;
    const messageTag = params.messageTag ?? SecureWrapper.DEFAULT_UNICAST_TAG;

    if (innerFrame.length < KNXnetIPHeader.HEADER_SIZE_10) {
      throw new Error(`Inner KNXnet/IP frame too short: ${innerFrame.length}`);
    }
    if (serialNumber.length !== 6) {
      throw new Error("serialNumber must be 6 bytes");
    }
    if (messageTag.length !== 2) {
      throw new Error("messageTag must be 2 bytes");
    }
    // Nested SECURE_WRAPPER is forbidden (03_08_09 §2.2.1.2.2.2)
    const innerService = innerFrame.readUInt16BE(2);
    if (innerService === KNXnetIPServiceType.SECURE_WRAPPER) {
      throw new Error("Cannot nest a SECURE_WRAPPER inside another SECURE_WRAPPER");
    }

    const totalLength = SECURE_WRAPPER_OVERHEAD + innerFrame.length;
    const out = Buffer.alloc(totalLength);
    KNXnetIPHeader.writeTo(out, 0, KNXnetIPServiceType.SECURE_WRAPPER, totalLength);
    out.writeUInt16BE(sessionId, 6);
    writeUInt48BEInto(out, 8, sequenceNumber);
    serialNumber.copy(out, 14, 0, 6);
    messageTag.copy(out, 20, 0, 2);

    const aad = out.subarray(0, 8);
    const seqBuf = out.subarray(8, 14);
    const b0 = buildNonceB0(seqBuf, serialNumber, messageTag, innerFrame.length);
    const ctr0 = buildNonceCtr0(seqBuf, serialNumber, messageTag);

    const { ciphertext, mac } = ccmEncrypt(key, ctr0, b0, aad, innerFrame);
    ciphertext.copy(out, 22);
    mac.copy(out, totalLength - 16);
    return out;
  }

  /**
   * Zero-copy view variant of `parseHeader` returning `.subarray(...)` slices for `serialNumber` and `messageTag`.
   * Callers must treat returned views as read-only.
   */
  public static parseHeaderView(buffer: Buffer): ParsedSecureWrapperHeader {
    if (buffer.length < SECURE_WRAPPER_MIN_LENGTH) {
      throw new Error(
        `SECURE_WRAPPER too short: ${buffer.length} (minimum ${SECURE_WRAPPER_MIN_LENGTH} octets)`,
      );
    }
    const packed = KNXnetIPHeader.validateAndRead(buffer, 0);
    const serviceType = packed >>> 16;
    const totalLength = packed & 0xffff;
    if (serviceType !== KNXnetIPServiceType.SECURE_WRAPPER || totalLength !== buffer.length) {
      throw new Error("Invalid SECURE_WRAPPER header");
    }
    const sessionId = buffer.readUInt16BE(6);
    const sequenceNumber = readUInt48BE(buffer, 8);
    const serialNumber = buffer.subarray(14, 20);
    const messageTag = buffer.subarray(20, 22);
    const ciphertext = buffer.subarray(22, buffer.length - 16);
    const mac = buffer.subarray(buffer.length - 16);

    return {
      totalLength,
      sessionId,
      sequenceNumber,
      serialNumber,
      messageTag,
      ciphertext,
      mac,
    };
  }

  /**
   * Parses the unencrypted header and security metadata of a SECURE_WRAPPER without decrypting it yet.
   * Useful for checking session ID and unicast sequence number before MAC evaluation (03_08_09 §2.2.1.3.3).
   */
  public static parseHeader(buffer: Buffer): ParsedSecureWrapperHeader {
    const view = SecureWrapper.parseHeaderView(buffer);
    return {
      totalLength: view.totalLength,
      sessionId: view.sessionId,
      sequenceNumber: view.sequenceNumber,
      serialNumber: Buffer.from(view.serialNumber),
      messageTag: Buffer.from(view.messageTag),
      ciphertext: view.ciphertext,
      mac: view.mac,
    };
  }

  /**
   * Decrypts and verifies a SECURE_WRAPPER (0x0950) buffer given a pre-parsed header from `parseHeaderView` / `parseHeader`.
   * Throws an Error if MAC verification fails or the inner frame is invalid/nested.
   */
  public static unwrapParsed(
    buffer: Buffer,
    key: Buffer,
    parsed: ParsedSecureWrapperHeader,
  ): UnwrappedSecureFrame {
    const seqBuf = buffer.subarray(8, 14);
    const aad = buffer.subarray(0, 8); // Header(6) + SessionID(2)
    const b0 = buildNonceB0(seqBuf, parsed.serialNumber, parsed.messageTag, parsed.ciphertext.length);
    const ctr0 = buildNonceCtr0(seqBuf, parsed.serialNumber, parsed.messageTag);

    const innerFrame = ccmDecrypt(key, ctr0, b0, aad, parsed.ciphertext, parsed.mac);
    if (!innerFrame) {
      throw new Error("SECURE_WRAPPER MAC verification failed");
    }

    // Validate inner KNXnet/IP header and reject nested SECURE_WRAPPER
    const innerPacked = KNXnetIPHeader.validateAndRead(innerFrame, 0);
    const innerServiceType = innerPacked >>> 16;
    const innerTotalLength = innerPacked & 0xffff;
    if (innerTotalLength !== innerFrame.length) {
      throw new Error("Decrypted inner KNXnet/IP frame has mismatched totalLength");
    }
    if (innerServiceType === KNXnetIPServiceType.SECURE_WRAPPER) {
      throw new Error("Nested SECURE_WRAPPER frames are forbidden");
    }

    return {
      sessionId: parsed.sessionId,
      sequenceNumber: parsed.sequenceNumber,
      serialNumber: Buffer.from(parsed.serialNumber),
      messageTag: Buffer.from(parsed.messageTag),
      innerFrame,
    };
  }

  /**
   * Decrypts and verifies a SECURE_WRAPPER (0x0950) buffer.
   * Throws an Error if the frame is malformed, MAC verification fails, or the inner frame is invalid/nested.
   */
  public static unwrap(buffer: Buffer, key: Buffer): UnwrappedSecureFrame {
    const parsed = SecureWrapper.parseHeaderView(buffer);
    return SecureWrapper.unwrapParsed(buffer, key, parsed);
  }
}
