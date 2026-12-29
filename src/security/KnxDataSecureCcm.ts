import crypto from "node:crypto";
import { AddressType } from "../core/enum/EnumControlFieldExtended";
import { KNXHelper } from "../utils/KNXHelper";
import { AES_BLOCK_SIZE, calculateCbcMac, macEquals } from "./KnxCcm";
import { KNX_KEY_SIZE } from "./KnxSecureKeys";

/**
 * Dedicated 10-bit APCI for KNX Data Security (`APCISec = 3F1h`, KNX Standard 03_03_07 §5.2.1.2).
 */
export const APCI_DATA_SECURE = 0x03f1;

/**
 * Length in octets of the truncated CBC-MAC in KNX Data Security (32 bits / 4 octets, 03_03_07 §5.1.3.4.2).
 */
export const DATA_SECURE_MAC_LENGTH = 4;

/**
 * Length in octets of the 48-bit Sequence Number / Random / Challenge / Serial Number fields (03_03_07 §5.3.1).
 */
export const DATA_SECURE_SEQ_LENGTH = 6;

/**
 * Maximum 48-bit Sequence Number value (`FFFFFFFFFFFFh`). Once reached, it shall NOT wrap to 0 (03_03_07 §5.3.1).
 */
export const MAX_SEQ_NR_48 = 0xffffffffffffn;

/**
 * Maximum payload length `q` encodable in the 1-octet `q` field of `B0` (03_03_07 §5.1.3.2 Fig. 100).
 */
export const MAX_DATA_SECURE_PAYLOAD_LENGTH = 255;

/**
 * Security Algorithm Identifier (SAI, bits 6..4 of SCF, 03_03_07 §5.2.1.2 Table 6).
 */
export enum SecurityAlgorithmId {
  /** AES-128-CCM with authentication only (no confidentiality). */
  CCM_AUTH_ONLY = 0,
  /** AES-128-CCM with authentication and confidentiality. */
  CCM_AUTH_CONF = 1,
}

/**
 * Secure Application Layer (S-AL) service type (bits 2..0 of SCF, 03_03_07 §5.1.1 Table 5 & §5.2.1.2 Fig. 106).
 */
export enum SecureAlService {
  /** Secured plain AL-service (`S-A_Data-PDU`, `000b`). */
  S_A_DATA = 0,
  /** Sequence Number synchronisation request (`S-A_Sync_Req-PDU`, `010b`). */
  S_A_SYNC_REQ = 2,
  /** Sequence Number synchronisation response (`S-A_Sync_Res-PDU`, `011b`). */
  S_A_SYNC_RES = 3,
}

/**
 * Decoded Security Control Field (SCF, 1 octet, 03_03_07 §5.2.1.2 Fig. 106).
 */
export interface SecurityControlField {
  /** Bit 7 (`T`): true if protected with Tool Key or FDSK. */
  toolAccess: boolean;
  /** Bits 6..4 (`SAI`): Security Algorithm Identifier. */
  algorithmId: SecurityAlgorithmId;
  /** Bit 3 (`SBC`): true for System Broadcast communication mode, false for "by service". */
  systemBroadcast: boolean;
  /** Bits 2..0 (`S-AL service`): S_A_DATA (0), S_A_SYNC_REQ (2), or S_A_SYNC_RES (3). */
  service: SecureAlService;
}

/**
 * Encodes a {@link SecurityControlField} into its 1-octet wire representation (03_03_07 §5.2.1.2 Fig. 106).
 */
export function encodeScf(scf: SecurityControlField): number {
  const t = scf.toolAccess ? 0x80 : 0x00;
  const sai = (scf.algorithmId & 0x07) << 4;
  const sbc = scf.systemBroadcast ? 0x08 : 0x00;
  const svc = scf.service & 0x07;
  return t | sai | sbc | svc;
}

/**
 * Decodes and validates a 1-octet SCF byte (03_03_07 §5.1.3.4.2, §5.1.3.5.2, §5.2.1.2 Fig. 106).
 * Returns `null` if any reserved/unsupported SAI or S-AL service combination is present.
 */
export function decodeScf(byte: number): SecurityControlField | null {
  const b = byte & 0xff;
  const toolAccess = (b & 0x80) !== 0;
  const algorithmId = (b >> 4) & 0x07;
  const systemBroadcast = (b & 0x08) !== 0;
  const service = b & 0x07;

  if (algorithmId !== SecurityAlgorithmId.CCM_AUTH_ONLY && algorithmId !== SecurityAlgorithmId.CCM_AUTH_CONF) {
    return null;
  }

  if (
    service !== SecureAlService.S_A_DATA &&
    service !== SecureAlService.S_A_SYNC_REQ &&
    service !== SecureAlService.S_A_SYNC_RES
  ) {
    return null;
  }

  // Per 03_03_07 Fig. 106 & §5.3.2, S-A_Sync_Req and S-A_Sync_Res are only defined with SAI = 001b (A+C)
  if (
    (service === SecureAlService.S_A_SYNC_REQ || service === SecureAlService.S_A_SYNC_RES) &&
    algorithmId !== SecurityAlgorithmId.CCM_AUTH_CONF
  ) {
    return null;
  }

  return {
    toolAccess,
    algorithmId,
    systemBroadcast,
    service,
  };
}

const EMPTY_BUFFER = Buffer.alloc(0);
const TWO_POW_32 = 0x100000000;
const BYTE_1_CACHE: Buffer[] = Array.from({ length: 256 }, (_, i) => Buffer.from([i]));

/**
 * Encodes a 48-bit unsigned sequence number (`0..0xFFFFFFFFFFFF`) into `buf` at `offset` (6 bytes BE).
 */
export function encodeSeqNr48Into(buf: Buffer, offset: number, seq: bigint | number): void {
  if (typeof seq === "number") {
    const val = Math.trunc(seq);
    if (!Number.isFinite(val) || val < 0 || val > 0xffffffffffff) {
      throw new RangeError(`KNX Data Secure sequence number out of 48-bit range: ${seq}`);
    }
    const high = Math.floor(val / TWO_POW_32);
    const low = val >>> 0;
    buf[offset] = (high >>> 8) & 0xff;
    buf[offset + 1] = high & 0xff;
    buf[offset + 2] = (low >>> 24) & 0xff;
    buf[offset + 3] = (low >>> 16) & 0xff;
    buf[offset + 4] = (low >>> 8) & 0xff;
    buf[offset + 5] = low & 0xff;
    return;
  }
  if (seq < 0n || seq > MAX_SEQ_NR_48) {
    throw new RangeError(`KNX Data Secure sequence number out of 48-bit range: ${seq.toString()}`);
  }
  const high = Number((seq >> 32n) & 0xffffn);
  const low = Number(seq & 0xffffffffn);
  buf[offset] = (high >>> 8) & 0xff;
  buf[offset + 1] = high & 0xff;
  buf[offset + 2] = (low >>> 24) & 0xff;
  buf[offset + 3] = (low >>> 16) & 0xff;
  buf[offset + 4] = (low >>> 8) & 0xff;
  buf[offset + 5] = low & 0xff;
}

/**
 * Encodes a 48-bit unsigned sequence number (`0..0xFFFFFFFFFFFF`) as a 6-octet big-endian Buffer (03_03_07 §5.3.1 Fig. 108).
 */
export function encodeSeqNr48(seq: bigint | number): Buffer {
  const buf = Buffer.alloc(DATA_SECURE_SEQ_LENGTH);
  encodeSeqNr48Into(buf, 0, seq);
  return buf;
}

/**
 * Decodes a 6-octet big-endian Buffer into a 48-bit unsigned BigInt sequence number.
 */
export function decodeSeqNr48(buf: Buffer, offset: number = 0): bigint {
  if (buf.length < offset + DATA_SECURE_SEQ_LENGTH) {
    throw new Error(`Buffer too short for 6-byte sequence number (len=${buf.length}, offset=${offset})`);
  }
  const high = (buf[offset] << 8) | buf[offset + 1];
  const low = ((buf[offset + 2] << 24) | (buf[offset + 3] << 16) | (buf[offset + 4] << 8) | buf[offset + 5]) >>> 0;
  return BigInt(high * TWO_POW_32 + low);
}

function writeAddress2Into(target: Buffer, offset: number, addr: string | number | Buffer): void {
  if (typeof addr === "number") {
    const u16 = addr & 0xffff;
    target[offset] = (u16 >>> 8) & 0xff;
    target[offset + 1] = u16 & 0xff;
    return;
  }
  if (typeof addr === "string") {
    const u16 = KNXHelper.addressToUint16(addr);
    target[offset] = (u16 >>> 8) & 0xff;
    target[offset + 1] = u16 & 0xff;
    return;
  }
  if (Buffer.isBuffer(addr)) {
    if (addr.length !== 2) throw new Error(`Expected 2-byte KNX address buffer, got ${addr.length}`);
    target[offset] = addr[0];
    target[offset + 1] = addr[1];
    return;
  }
  throw new TypeError("Invalid KNX address");
}

/**
 * Normalizes a KNX address (2-byte Buffer, 16-bit integer, or string like `"1.1.1"` / `"1/0/1"`) to a 2-byte Buffer.
 */
export function normalizeAddress2(addr: string | number | Buffer): Buffer {
  if (Buffer.isBuffer(addr)) {
    if (addr.length !== 2) throw new Error(`Expected 2-byte KNX address buffer, got ${addr.length}`);
    return Buffer.from(addr);
  }
  const buf = Buffer.alloc(2);
  writeAddress2Into(buf, 0, addr);
  return buf;
}

/**
 * Computes the `AT` octet (`A000EEEEb`) placed at octet 11 of `B0` (03_03_07 §5.1.3.2 Fig. 100).
 *
 * - Bit 7 (`A`): Address Type (`1` = Group, `0` = Individual)
 * - Bits 3..0 (`EEEEb`): Extended Frame Format (`EFF`) if Extended Frame (`FT = 0`), otherwise `0000b`.
 */
export function computeDataSecureAtByte(
  addressType: AddressType | number,
  isExtendedFrame: boolean,
  eff: number = 0,
): number {
  const aBit = addressType === AddressType.GROUP || addressType === 1 ? 0x80 : 0x00;
  const effBits = isExtendedFrame ? eff & 0x0f : 0x00;
  return aBit | effBits;
}

/**
 * Builds the 2-octet `TPCI / APCISec` field placed at octets 12..13 of `B0` (03_03_07 §5.1.3.2 Fig. 101).
 * Bits 15..10 = top 6 bits of `tpciByte`, bits 9..0 = `0x3F1` (`1111110001b`).
 */
export function buildDataSecureTpciApci(tpciByte: number): Buffer {
  const buf = Buffer.alloc(2);
  buf[0] = (tpciByte & 0xfc) | ((APCI_DATA_SECURE >> 8) & 0x03);
  buf[1] = APCI_DATA_SECURE & 0xff;
  return buf;
}

/**
 * Builds the 16-octet `B0` block for KNX Data Security CCM (03_03_07 §5.1.3.2 Fig. 100).
 *
 * Layout: `SeqNr/Random(6) | SA(2) | DA(2) | 00h | AT(1) | TPCI/APCISec(2) | 00h | q(1)`
 */
export function buildDataSecureB0(
  seqOrRandom6: Buffer,
  sa2: Buffer,
  da2: Buffer,
  atByte: number,
  tpciApciSec2: Buffer,
  payloadLength: number,
): Buffer {
  if (seqOrRandom6.length !== DATA_SECURE_SEQ_LENGTH) throw new Error("seqOrRandom6 must be 6 bytes");
  if (sa2.length !== 2) throw new Error("sa2 must be 2 bytes");
  if (da2.length !== 2) throw new Error("da2 must be 2 bytes");
  if (tpciApciSec2.length !== 2) throw new Error("tpciApciSec2 must be 2 bytes");
  if (payloadLength < 0 || payloadLength > MAX_DATA_SECURE_PAYLOAD_LENGTH) {
    throw new RangeError(`KNX Data Secure payload length q out of range: ${payloadLength}`);
  }
  const out = Buffer.alloc(16);
  seqOrRandom6.copy(out, 0, 0, 6);
  out[6] = sa2[0];
  out[7] = sa2[1];
  out[8] = da2[0];
  out[9] = da2[1];
  out[10] = 0x00;
  out[11] = atByte & 0xff;
  out[12] = tpciApciSec2[0];
  out[13] = tpciApciSec2[1];
  out[14] = 0x00;
  out[15] = payloadLength & 0xff;
  return out;
}

/**
 * Builds the 16-octet initial counter block `Ctr0` for KNX Data Security CCM (03_03_07 §5.1.3.2 Fig. 102).
 *
 * Layout: `SeqNr/Random(6) | SA(2) | DA(2) | 00h 00h 00h 00h 01h 00h`
 */
export function buildDataSecureCtr0(seqOrRandom6: Buffer, sa2: Buffer, da2: Buffer): Buffer {
  if (seqOrRandom6.length !== DATA_SECURE_SEQ_LENGTH) throw new Error("seqOrRandom6 must be 6 bytes");
  if (sa2.length !== 2) throw new Error("sa2 must be 2 bytes");
  if (da2.length !== 2) throw new Error("da2 must be 2 bytes");
  const out = Buffer.alloc(16);
  seqOrRandom6.copy(out, 0, 0, 6);
  out[6] = sa2[0];
  out[7] = sa2[1];
  out[8] = da2[0];
  out[9] = da2[1];
  out[10] = 0x00;
  out[11] = 0x00;
  out[12] = 0x00;
  out[13] = 0x00;
  out[14] = 0x01;
  out[15] = 0x00;
  return out;
}

/**
 * Encrypts a KNX Data Security payload and computes the 4-octet encrypted MAC (03_03_07 Annex A.3 & Fig. 121).
 *
 * - For Authentication + Confidentiality: `A = SCF` (or `SCF | SN`), `P = payload`, `q = P.length`.
 * - For Authentication only: `A = SCF | PlainAPDU`, `P = empty`, `q = 0`.
 */
export function dataSecureCcmEncrypt(
  key: Buffer,
  b0: Buffer,
  ctr0: Buffer,
  additionalData: Buffer,
  payload: Buffer = EMPTY_BUFFER,
): { ciphertext: Buffer; mac: Buffer } {
  if (key.length !== KNX_KEY_SIZE) throw new Error(`Invalid AES-128 key length: ${key.length}`);
  if (ctr0.length !== AES_BLOCK_SIZE) throw new Error(`Invalid Ctr0 length: ${ctr0.length}`);
  if (payload.length > MAX_DATA_SECURE_PAYLOAD_LENGTH) {
    throw new RangeError(`KNX Data Secure payload length ${payload.length} exceeds ${MAX_DATA_SECURE_PAYLOAD_LENGTH}`);
  }

  const yn = calculateCbcMac(key, additionalData, payload, b0);
  const ctr = crypto.createCipheriv("aes-128-ctr", key, ctr0);
  const mac = ctr.update(yn.subarray(0, DATA_SECURE_MAC_LENGTH));
  const ciphertext = payload.length > 0 ? ctr.update(payload) : EMPTY_BUFFER;

  return { ciphertext, mac };
}

/**
 * Decrypts and verifies a KNX Data Security ciphertext + 4-octet encrypted MAC (03_03_07 Annex A.3 Message verification).
 * Returns the decrypted plaintext `P` (empty Buffer for auth-only) if the MAC is valid, or `null` if verification fails.
 */
export function dataSecureCcmDecrypt(
  key: Buffer,
  b0: Buffer,
  ctr0: Buffer,
  additionalData: Buffer,
  ciphertext: Buffer,
  encryptedMac4: Buffer,
): Buffer | null {
  if (key.length !== KNX_KEY_SIZE) throw new Error(`Invalid AES-128 key length: ${key.length}`);
  if (ctr0.length !== AES_BLOCK_SIZE) throw new Error(`Invalid Ctr0 length: ${ctr0.length}`);
  if (encryptedMac4.length !== DATA_SECURE_MAC_LENGTH) return null;
  if (ciphertext.length > MAX_DATA_SECURE_PAYLOAD_LENGTH) return null;

  const ctr = crypto.createDecipheriv("aes-128-ctr", key, ctr0);
  const receivedMac = ctr.update(encryptedMac4);
  const plaintext = ciphertext.length > 0 ? ctr.update(ciphertext) : EMPTY_BUFFER;

  const expectedYn = calculateCbcMac(key, additionalData, plaintext, b0);
  if (!macEquals(expectedYn.subarray(0, DATA_SECURE_MAC_LENGTH), receivedMac)) {
    return null;
  }

  return plaintext;
}

export interface DataSecureFrameContext {
  sourceAddress: string | number | Buffer;
  destinationAddress: string | number | Buffer;
  addressType: AddressType | number;
  isExtendedFrame: boolean;
  eff?: number;
  /** Full first octet of TPDU (bits 7..2 are TPCI; bits 1..0 are ignored and overwritten with `11b` for `0x3F1`). */
  tpciByte: number;
  /**
   * When true (Local TL connection where SA, DA and TL sequence number are unavailable),
   * SA, DA and TPCI in `B0` and `Ctrj` are set to 0 per 03_03_07 §5.1.3.2.
   */
  localTl?: boolean;
}

function fillB0AndCtr0(
  ctx: DataSecureFrameContext,
  seqOrRandom6: Buffer,
  payloadLength: number,
): { b0: Buffer; ctr0: Buffer; tpciHigh: number; tpciLow: number } {
  if (seqOrRandom6.length !== DATA_SECURE_SEQ_LENGTH) throw new Error("seqOrRandom6 must be 6 bytes");
  if (payloadLength < 0 || payloadLength > MAX_DATA_SECURE_PAYLOAD_LENGTH) {
    throw new RangeError(`KNX Data Secure payload length q out of range: ${payloadLength}`);
  }
  const b0 = Buffer.alloc(16);
  const ctr0 = Buffer.alloc(16);

  seqOrRandom6.copy(b0, 0, 0, 6);
  seqOrRandom6.copy(ctr0, 0, 0, 6);

  if (ctx.localTl) {
    b0[6] = 0x00;
    b0[7] = 0x00;
    b0[8] = 0x00;
    b0[9] = 0x00;
    ctr0[6] = 0x00;
    ctr0[7] = 0x00;
    ctr0[8] = 0x00;
    ctr0[9] = 0x00;
  } else {
    writeAddress2Into(b0, 6, ctx.sourceAddress);
    writeAddress2Into(b0, 8, ctx.destinationAddress);
    ctr0[6] = b0[6];
    ctr0[7] = b0[7];
    ctr0[8] = b0[8];
    ctr0[9] = b0[9];
  }

  const tpciHigh = (ctx.tpciByte & 0xfc) | ((APCI_DATA_SECURE >> 8) & 0x03);
  const tpciLow = APCI_DATA_SECURE & 0xff;

  b0[10] = 0x00;
  b0[11] = computeDataSecureAtByte(ctx.addressType, ctx.isExtendedFrame, ctx.eff ?? 0);
  b0[12] = ctx.localTl ? ((APCI_DATA_SECURE >> 8) & 0x03) : tpciHigh;
  b0[13] = tpciLow;
  b0[14] = 0x00;
  b0[15] = payloadLength & 0xff;

  ctr0[10] = 0x00;
  ctr0[11] = 0x00;
  ctr0[12] = 0x00;
  ctr0[13] = 0x00;
  ctr0[14] = 0x01;
  ctr0[15] = 0x00;

  return { b0, ctr0, tpciHigh, tpciLow };
}

export interface BuildSADataParams extends DataSecureFrameContext {
  key: Buffer;
  seqNr: bigint | number;
  /** Plain APDU (`000000b | APCI(10 bits) | ASDU`). Top 6 bits of octet 0 are masked to `000000b`. */
  plainApdu: Buffer;
  /** True for Authentication + Confidentiality (`SAI = 1`, default), false for Authentication only (`SAI = 0`). */
  confidentiality?: boolean;
  /** True when secured using Tool Key / FDSK (`SCF.T = 1`). */
  toolAccess?: boolean;
  /** True for System Broadcast (`SCF.SBC = 1`). */
  systemBroadcast?: boolean;
  /** Optional optimization hint: when false, `tpduBuffer` is lazily constructed only if accessed. */
  buildTpduBuffer?: boolean;
}

export interface BuiltSecurePdu {
  scfByte: number;
  scf: SecurityControlField;
  /** Secure ASDU: `SCF | Secure Data` (the bytes immediately following `TPCI/APCISec`). */
  secureAsdu: Buffer;
  /** Complete TPDU: `TPCI/APCISec(2) | secureAsdu`. */
  tpduBuffer: Buffer;
  mac: Buffer;
}

function makeBuiltSecurePdu(
  scfByte: number,
  scf: SecurityControlField,
  secureAsdu: Buffer,
  mac: Buffer,
  tpciHigh: number,
  tpciLow: number,
  buildTpduBuffer: boolean = true,
): BuiltSecurePdu {
  if (buildTpduBuffer) {
    const tpduBuffer = Buffer.alloc(2 + secureAsdu.length);
    tpduBuffer[0] = tpciHigh;
    tpduBuffer[1] = tpciLow;
    secureAsdu.copy(tpduBuffer, 2);
    return { scfByte, scf, secureAsdu, tpduBuffer, mac };
  }
  let cachedTpdu: Buffer | null = null;
  return {
    scfByte,
    scf,
    secureAsdu,
    get tpduBuffer(): Buffer {
      if (!cachedTpdu) {
        cachedTpdu = Buffer.alloc(2 + secureAsdu.length);
        cachedTpdu[0] = tpciHigh;
        cachedTpdu[1] = tpciLow;
        secureAsdu.copy(cachedTpdu, 2);
      }
      return cachedTpdu;
    },
    mac,
  };
}

/**
 * Builds an `S-A_Data-PDU` (Authentication + Confidentiality or Authentication only, 03_03_07 §5.1.3.4–5.1.3.5).
 */
export function buildSADataPdu(params: BuildSADataParams): BuiltSecurePdu {
  const confidentiality = params.confidentiality ?? true;
  if (params.plainApdu.length < 2) {
    throw new Error(`Plain APDU must be at least 2 bytes (got ${params.plainApdu.length})`);
  }

  // Ensure leading 6 bits are 000000b per 03_03_07 §5.1.3.1 without copying if already clean
  let normalizedPlainApdu = params.plainApdu;
  if ((normalizedPlainApdu[0] & 0xfc) !== 0x00) {
    normalizedPlainApdu = Buffer.from(normalizedPlainApdu);
    normalizedPlainApdu[0] &= 0x03;
  }

  const scf: SecurityControlField = {
    toolAccess: Boolean(params.toolAccess),
    algorithmId: confidentiality ? SecurityAlgorithmId.CCM_AUTH_CONF : SecurityAlgorithmId.CCM_AUTH_ONLY,
    systemBroadcast: Boolean(params.systemBroadcast),
    service: SecureAlService.S_A_DATA,
  };
  const scfByte = encodeScf(scf);
  const plainLen = normalizedPlainApdu.length;
  const secureAsdu = Buffer.alloc(1 + DATA_SECURE_SEQ_LENGTH + plainLen + DATA_SECURE_MAC_LENGTH);
  secureAsdu[0] = scfByte;
  encodeSeqNr48Into(secureAsdu, 1, params.seqNr);
  const seq6 = secureAsdu.subarray(1, 1 + DATA_SECURE_SEQ_LENGTH);

  const { b0, ctr0, tpciHigh, tpciLow } = fillB0AndCtr0(
    params,
    seq6,
    confidentiality ? plainLen : 0,
  );

  let mac: Buffer;
  if (confidentiality) {
    // 03_03_07 §5.1.3.5.2: A = SCF, P = 000000b | Plain APDU
    const aad = BYTE_1_CACHE[scfByte];
    const enc = dataSecureCcmEncrypt(params.key, b0, ctr0, aad, normalizedPlainApdu);
    mac = enc.mac;
    enc.ciphertext.copy(secureAsdu, 1 + DATA_SECURE_SEQ_LENGTH);
    mac.copy(secureAsdu, 1 + DATA_SECURE_SEQ_LENGTH + plainLen);
  } else {
    // 03_03_07 §5.1.3.4.2: A = SCF | 000000b | Plain APDU, P = empty (q = 0)
    const aad = Buffer.alloc(1 + plainLen);
    aad[0] = scfByte;
    normalizedPlainApdu.copy(aad, 1);
    const enc = dataSecureCcmEncrypt(params.key, b0, ctr0, aad, EMPTY_BUFFER);
    mac = enc.mac;
    normalizedPlainApdu.copy(secureAsdu, 1 + DATA_SECURE_SEQ_LENGTH);
    mac.copy(secureAsdu, 1 + DATA_SECURE_SEQ_LENGTH + plainLen);
  }

  return makeBuiltSecurePdu(
    scfByte,
    scf,
    secureAsdu,
    mac,
    tpciHigh,
    tpciLow,
    params.buildTpduBuffer ?? true,
  );
}

export type ParsedSecureAsduHeader =
  | {
      valid: false;
      reason: string;
    }
  | {
      valid: true;
      service: SecureAlService.S_A_DATA;
      scfByte: number;
      scf: SecurityControlField;
      seqNr: bigint;
      seqNrBuf: Buffer;
      payloadOrCiphertext: Buffer;
      mac: Buffer;
    }
  | {
      valid: true;
      service: SecureAlService.S_A_SYNC_REQ;
      scfByte: number;
      scf: SecurityControlField;
      seqNrLocal: bigint;
      seqNrLocalBuf: Buffer;
      serialNumber: Buffer;
      encryptedChallenge: Buffer;
      mac: Buffer;
    }
  | {
      valid: true;
      service: SecureAlService.S_A_SYNC_RES;
      scfByte: number;
      scf: SecurityControlField;
      challengeXorRandom: Buffer;
      encryptedPayload: Buffer;
      mac: Buffer;
    };

/**
 * Parses the unencrypted header fields of a Secure ASDU (`SCF | Secure Data`, following `TPCI/APCISec`).
 */
export function parseSecureAsduHeader(secureAsdu: Buffer): ParsedSecureAsduHeader {
  if (secureAsdu.length < 1) {
    return { valid: false, reason: "Empty secure ASDU" };
  }
  const scfByte = secureAsdu[0];
  const scf = decodeScf(scfByte);
  if (!scf) {
    return { valid: false, reason: `Unsupported or reserved SCF: 0x${scfByte.toString(16).padStart(2, "0")}` };
  }

  if (scf.service === SecureAlService.S_A_DATA) {
    // Minimum: SCF(1) + SeqNr(6) + PlainAPDU(>=2) + MAC(4) = 13 octets
    if (secureAsdu.length < 1 + DATA_SECURE_SEQ_LENGTH + 2 + DATA_SECURE_MAC_LENGTH) {
      return { valid: false, reason: `S-A_Data ASDU too short (${secureAsdu.length} bytes)` };
    }
    const seqNrBuf = secureAsdu.subarray(1, 1 + DATA_SECURE_SEQ_LENGTH);
    const seqNr = decodeSeqNr48(seqNrBuf);
    const macStart = secureAsdu.length - DATA_SECURE_MAC_LENGTH;
    const payloadOrCiphertext = secureAsdu.subarray(1 + DATA_SECURE_SEQ_LENGTH, macStart);
    const mac = secureAsdu.subarray(macStart);
    return {
      valid: true,
      service: SecureAlService.S_A_DATA,
      scfByte,
      scf,
      seqNr,
      seqNrBuf,
      payloadOrCiphertext,
      mac,
    };
  }

  if (scf.service === SecureAlService.S_A_SYNC_REQ) {
    // Exact length: SCF(1) + SeqNrLocal(6) + SerialNumber(6) + EncChallenge(6) + MAC(4) = 23 octets
    const expectedLen = 1 + 6 + 6 + 6 + DATA_SECURE_MAC_LENGTH;
    if (secureAsdu.length !== expectedLen) {
      return {
        valid: false,
        reason: `Invalid S-A_Sync_Req ASDU length (${secureAsdu.length}, expected ${expectedLen})`,
      };
    }
    const seqNrLocalBuf = secureAsdu.subarray(1, 7);
    return {
      valid: true,
      service: SecureAlService.S_A_SYNC_REQ,
      scfByte,
      scf,
      seqNrLocal: decodeSeqNr48(seqNrLocalBuf),
      seqNrLocalBuf,
      serialNumber: secureAsdu.subarray(7, 13),
      encryptedChallenge: secureAsdu.subarray(13, 19),
      mac: secureAsdu.subarray(19, 23),
    };
  }

  // S_A_SYNC_RES: Exact length: SCF(1) + (Challenge XOR Random)(6) + Enc(SeqNrRemote(6) | SeqNrLocal(6))(12) + MAC(4) = 23 octets
  const expectedLen = 1 + 6 + 12 + DATA_SECURE_MAC_LENGTH;
  if (secureAsdu.length !== expectedLen) {
    return { valid: false, reason: `Invalid S-A_Sync_Res ASDU length (${secureAsdu.length}, expected ${expectedLen})` };
  }
  return {
    valid: true,
    service: SecureAlService.S_A_SYNC_RES,
    scfByte,
    scf,
    challengeXorRandom: secureAsdu.subarray(1, 7),
    encryptedPayload: secureAsdu.subarray(7, 19),
    mac: secureAsdu.subarray(19, 23),
  };
}

export interface DecryptSADataParams extends DataSecureFrameContext {
  key: Buffer;
  /** Secure ASDU (`SCF | SeqNr(6) | PlainOrCipherAPDU | MAC(4)`). */
  secureAsdu: Buffer;
  /** Optional pre-parsed header from `parseSecureAsduHeader(secureAsdu)` to avoid duplicate parsing. */
  parsedHeader?: ParsedSecureAsduHeader;
}

export interface DecryptSADataResult {
  ok: boolean;
  /** True if MAC verified and decryption succeeded (even if leading 6 reserved bits were non-zero). */
  cryptoVerified: boolean;
  /** True if leading 6 reserved bits of Plain APDU are `000000b` per 03_03_07 §5.2.1.4. */
  reservedBitsValid: boolean;
  scf?: SecurityControlField;
  scfByte?: number;
  seqNr?: bigint;
  plainApdu?: Buffer;
  reason?: string;
}

/**
 * Verifies and (if confidential) decrypts an `S-A_Data-PDU` (03_03_07 §5.1.3.4.2, §5.1.3.5.2, §5.2.1.4).
 */
export function decryptSADataPdu(params: DecryptSADataParams): DecryptSADataResult {
  const parsed = params.parsedHeader ?? parseSecureAsduHeader(params.secureAsdu);
  if (!parsed.valid) {
    return { ok: false, cryptoVerified: false, reservedBitsValid: false, reason: parsed.reason };
  }
  if (parsed.service !== SecureAlService.S_A_DATA) {
    return {
      ok: false,
      cryptoVerified: false,
      reservedBitsValid: false,
      reason: `Expected S_A_DATA service, got ${SecureAlService[parsed.service]}`,
    };
  }

  const isAuthConf = parsed.scf.algorithmId === SecurityAlgorithmId.CCM_AUTH_CONF;
  const { b0, ctr0 } = fillB0AndCtr0(
    params,
    parsed.seqNrBuf,
    isAuthConf ? parsed.payloadOrCiphertext.length : 0,
  );

  let plainApdu: Buffer;
  if (isAuthConf) {
    const aad = BYTE_1_CACHE[parsed.scfByte];
    const decrypted = dataSecureCcmDecrypt(params.key, b0, ctr0, aad, parsed.payloadOrCiphertext, parsed.mac);
    if (!decrypted) {
      return {
        ok: false,
        cryptoVerified: false,
        reservedBitsValid: false,
        scf: parsed.scf,
        scfByte: parsed.scfByte,
        seqNr: parsed.seqNr,
        reason: "MAC verification failed",
      };
    }
    plainApdu = decrypted;
  } else {
    // Authentication only: A = SCF | Plain APDU, P = empty
    const payload = parsed.payloadOrCiphertext;
    const aad = Buffer.alloc(1 + payload.length);
    aad[0] = parsed.scfByte;
    payload.copy(aad, 1);
    const verified = dataSecureCcmDecrypt(params.key, b0, ctr0, aad, EMPTY_BUFFER, parsed.mac);
    if (!verified) {
      return {
        ok: false,
        cryptoVerified: false,
        reservedBitsValid: false,
        scf: parsed.scf,
        scfByte: parsed.scfByte,
        seqNr: parsed.seqNr,
        reason: "MAC verification failed",
      };
    }
    // Critical: return an independent copy so downstream plainApdu[0] mutation never mutates wire secureAsdu
    plainApdu = Buffer.from(payload);
  }

  // 03_03_07 §5.2.1.4: Verify that the 6 leading bits before APCI are 000000b
  const reservedBitsValid = plainApdu.length >= 2 && (plainApdu[0] & 0xfc) === 0x00;
  return {
    ok: reservedBitsValid,
    cryptoVerified: true,
    reservedBitsValid,
    scf: parsed.scf,
    scfByte: parsed.scfByte,
    seqNr: parsed.seqNr,
    plainApdu,
    reason: reservedBitsValid
      ? undefined
      : "Non-zero 6 reserved leading bits in decrypted Plain APDU (03_03_07 §5.2.1.4)",
  };
}

export interface BuildSASyncReqParams extends DataSecureFrameContext {
  key: Buffer;
  seqNrLocal: bigint | number;
  /** 6-octet target KNX Serial Number (required non-zero for broadcast/system broadcast; may be 0 for p2p). */
  serialNumber?: Buffer;
  /** 6-octet challenge N1 (random 6 bytes generated automatically if omitted). */
  challenge?: Buffer;
  /** True for Tool Key / FDSK (`SCF.T = 1`). */
  toolAccess: boolean;
  /** True for Broadcast / System Broadcast sync (`SCF.SBC = 1`), false for point-to-point (`SCF.SBC = 0`). */
  systemBroadcast: boolean;
}

export interface BuiltSASyncReq extends BuiltSecurePdu {
  challenge: Buffer;
  serialNumber: Buffer;
  seqNrLocal: bigint;
}

/**
 * Builds an `S-A_Sync_Req-PDU` (03_03_07 §5.3.2 Fig. 109 & Annex C.1.3).
 */
export function buildSASyncReqPdu(params: BuildSASyncReqParams): BuiltSASyncReq {
  const serialNumber = params.serialNumber ? Buffer.from(params.serialNumber) : Buffer.alloc(6, 0x00);
  if (serialNumber.length !== 6) {
    throw new Error(`KNX Serial Number must be 6 bytes (got ${serialNumber.length})`);
  }
  const challenge = params.challenge ? Buffer.from(params.challenge) : crypto.randomBytes(6);
  if (challenge.length !== 6) {
    throw new Error(`S-A_Sync challenge must be 6 bytes (got ${challenge.length})`);
  }

  const scf: SecurityControlField = {
    toolAccess: params.toolAccess,
    algorithmId: SecurityAlgorithmId.CCM_AUTH_CONF,
    systemBroadcast: params.systemBroadcast,
    service: SecureAlService.S_A_SYNC_REQ,
  };
  const scfByte = encodeScf(scf);
  const seq6 = encodeSeqNr48(params.seqNrLocal);

  const { b0, ctr0, tpciHigh, tpciLow } = fillB0AndCtr0(params, seq6, challenge.length);
  // 03_03_07 §5.3.2: A = SCF | KNX Serial Number, P = Challenge
  const aad = Buffer.alloc(7);
  aad[0] = scfByte;
  serialNumber.copy(aad, 1, 0, 6);

  const enc = dataSecureCcmEncrypt(params.key, b0, ctr0, aad, challenge);
  const secureAsdu = Buffer.alloc(1 + 6 + 6 + enc.ciphertext.length + DATA_SECURE_MAC_LENGTH);
  secureAsdu[0] = scfByte;
  seq6.copy(secureAsdu, 1, 0, 6);
  serialNumber.copy(secureAsdu, 7, 0, 6);
  enc.ciphertext.copy(secureAsdu, 13);
  enc.mac.copy(secureAsdu, 13 + enc.ciphertext.length);

  return {
    ...makeBuiltSecurePdu(scfByte, scf, secureAsdu, enc.mac, tpciHigh, tpciLow, true),
    challenge,
    serialNumber,
    seqNrLocal: decodeSeqNr48(seq6),
  };
}

export interface DecryptSASyncReqParams extends DataSecureFrameContext {
  key: Buffer;
  secureAsdu: Buffer;
}

export interface DecryptSASyncReqResult {
  ok: boolean;
  scf?: SecurityControlField;
  scfByte?: number;
  seqNrLocal?: bigint;
  serialNumber?: Buffer;
  challenge?: Buffer;
  reason?: string;
}

/**
 * Verifies and decrypts an `S-A_Sync_Req-PDU` (03_03_07 §5.3.2).
 */
export function decryptSASyncReqPdu(params: DecryptSASyncReqParams): DecryptSASyncReqResult {
  const parsed = parseSecureAsduHeader(params.secureAsdu);
  if (!parsed.valid) return { ok: false, reason: parsed.reason };
  if (parsed.service !== SecureAlService.S_A_SYNC_REQ) {
    return { ok: false, reason: `Expected S_A_SYNC_REQ, got ${SecureAlService[parsed.service]}` };
  }

  const { b0, ctr0 } = fillB0AndCtr0(params, parsed.seqNrLocalBuf, parsed.encryptedChallenge.length);
  const aad = Buffer.alloc(7);
  aad[0] = parsed.scfByte;
  parsed.serialNumber.copy(aad, 1, 0, 6);

  const challenge = dataSecureCcmDecrypt(params.key, b0, ctr0, aad, parsed.encryptedChallenge, parsed.mac);
  if (!challenge) {
    return { ok: false, scf: parsed.scf, scfByte: parsed.scfByte, reason: "MAC verification failed" };
  }

  return {
    ok: true,
    scf: parsed.scf,
    scfByte: parsed.scfByte,
    seqNrLocal: parsed.seqNrLocal,
    serialNumber: Buffer.from(parsed.serialNumber),
    challenge,
  };
}

export interface BuildSASyncResParams extends DataSecureFrameContext {
  key: Buffer;
  /** Original 6-byte Challenge from the `S-A_Sync_Req-PDU`. */
  challenge: Buffer;
  /** 6-byte Random value generated by the responder (random 6 bytes generated automatically if omitted). */
  random?: Buffer;
  /** Responder's own `Sequence Number Sending` (`SeqNrremote`). */
  seqNrRemote: bigint | number;
  /** Next valid Sequence Number expected from requester (`SeqNrlocal`). */
  seqNrLocal: bigint | number;
  toolAccess: boolean;
  systemBroadcast: boolean;
}

export interface BuiltSASyncRes extends BuiltSecurePdu {
  random: Buffer;
  challengeXorRandom: Buffer;
  seqNrRemote: bigint;
  seqNrLocal: bigint;
}

/**
 * Builds an `S-A_Sync_Res-PDU` (03_03_07 §5.3.2 Fig. 110 & Annex C.1.4).
 */
export function buildSASyncResPdu(params: BuildSASyncResParams): BuiltSASyncRes {
  if (params.challenge.length !== 6) {
    throw new Error(`Challenge must be 6 bytes (got ${params.challenge.length})`);
  }
  const random = params.random ? Buffer.from(params.random) : crypto.randomBytes(6);
  if (random.length !== 6) {
    throw new Error(`Random must be 6 bytes (got ${random.length})`);
  }

  const challengeXorRandom = Buffer.alloc(6);
  for (let i = 0; i < 6; i++) {
    challengeXorRandom[i] = params.challenge[i] ^ random[i];
  }

  const scf: SecurityControlField = {
    toolAccess: params.toolAccess,
    algorithmId: SecurityAlgorithmId.CCM_AUTH_CONF,
    systemBroadcast: params.systemBroadcast,
    service: SecureAlService.S_A_SYNC_RES,
  };
  const scfByte = encodeScf(scf);
  const payload = Buffer.alloc(12);
  encodeSeqNr48Into(payload, 0, params.seqNrRemote);
  encodeSeqNr48Into(payload, 6, params.seqNrLocal);

  const { b0, ctr0, tpciHigh, tpciLow } = fillB0AndCtr0(params, random, 12);
  // 03_03_07 §5.3.2: A = SCF, P = SeqNrremote | SeqNrlocal, B0 & Ctr0 use Random (6 bytes)
  const aad = BYTE_1_CACHE[scfByte];

  const enc = dataSecureCcmEncrypt(params.key, b0, ctr0, aad, payload);
  const secureAsdu = Buffer.alloc(1 + 6 + enc.ciphertext.length + DATA_SECURE_MAC_LENGTH);
  secureAsdu[0] = scfByte;
  challengeXorRandom.copy(secureAsdu, 1, 0, 6);
  enc.ciphertext.copy(secureAsdu, 7);
  enc.mac.copy(secureAsdu, 7 + enc.ciphertext.length);

  return {
    ...makeBuiltSecurePdu(scfByte, scf, secureAsdu, enc.mac, tpciHigh, tpciLow, true),
    random,
    challengeXorRandom,
    seqNrRemote: decodeSeqNr48(payload, 0),
    seqNrLocal: decodeSeqNr48(payload, 6),
  };
}

export interface DecryptSASyncResParams extends DataSecureFrameContext {
  key: Buffer;
  /** Original 6-byte Challenge sent in the initiating `S-A_Sync_Req-PDU`. */
  challenge: Buffer;
  secureAsdu: Buffer;
}

export interface DecryptSASyncResResult {
  ok: boolean;
  scf?: SecurityControlField;
  scfByte?: number;
  random?: Buffer;
  seqNrRemote?: bigint;
  seqNrLocal?: bigint;
  reason?: string;
}

/**
 * Verifies and decrypts an `S-A_Sync_Res-PDU` using the original `challenge` (03_03_07 §5.3.2 & Annex C.1.4).
 */
export function decryptSASyncResPdu(params: DecryptSASyncResParams): DecryptSASyncResResult {
  if (params.challenge.length !== 6) {
    return { ok: false, reason: `Challenge must be 6 bytes (got ${params.challenge.length})` };
  }
  const parsed = parseSecureAsduHeader(params.secureAsdu);
  if (!parsed.valid) return { ok: false, reason: parsed.reason };
  if (parsed.service !== SecureAlService.S_A_SYNC_RES) {
    return { ok: false, reason: `Expected S_A_SYNC_RES, got ${SecureAlService[parsed.service]}` };
  }

  const random = Buffer.alloc(6);
  for (let i = 0; i < 6; i++) {
    random[i] = parsed.challengeXorRandom[i] ^ params.challenge[i];
  }

  const { b0, ctr0 } = fillB0AndCtr0(params, random, parsed.encryptedPayload.length);
  const aad = BYTE_1_CACHE[parsed.scfByte];

  const plaintext = dataSecureCcmDecrypt(params.key, b0, ctr0, aad, parsed.encryptedPayload, parsed.mac);
  if (!plaintext || plaintext.length !== 12) {
    return { ok: false, scf: parsed.scf, scfByte: parsed.scfByte, reason: "MAC verification failed" };
  }

  return {
    ok: true,
    scf: parsed.scf,
    scfByte: parsed.scfByte,
    random,
    seqNrRemote: decodeSeqNr48(plaintext, 0),
    seqNrLocal: decodeSeqNr48(plaintext, 6),
  };
}
