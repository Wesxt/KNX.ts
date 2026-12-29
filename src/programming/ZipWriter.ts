import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { computeCrc32, ZipReader } from "./ZipReader";

const SIG_LOCAL_FILE_HEADER = 0x04034b50;
const SIG_CENTRAL_DIR_HEADER = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const SIG_ZIP64_EOCD_LOCATOR = 0x07064b50;
const UTF8_FLAG = 0x0800;
const ENCRYPTED_FLAG = 0x0001;

// Precomputed CRC32 byte table for PKWARE ZipCrypto key schedule
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

const AES_COUNTER_SCRATCH = Buffer.alloc(65536, 0);

export interface ZipEntryEncryptionOptions {
  /** Encryption algorithm: `"aes-256"` (WinZip AE-2, ETS6) or `"zipcrypto"` (PKWARE legacy, ETS5). */
  method: "aes-256" | "zipcrypto";
  /** Password string or raw bytes. For ETS6 `P-XXXX.zip`, pass `deriveEts6ZipPassword(password)`. */
  password: string | Buffer;
}

export interface ZipWriteEntryOptions {
  /** Compress with raw DEFLATE (default: `true`). Set `false` for Store (method 0). */
  compress?: boolean;
  /** zlib compression level `1..9` (default: `6`). */
  level?: number;
  /** Last modification timestamp written into DOS header fields (default: `new Date()`). */
  modDate?: Date;
  /** Optional entry encryption (WinZip AES-256 AE-2 or PKWARE ZipCrypto). */
  encryption?: ZipEntryEncryptionOptions;
}

export interface ZipRawEntryMeta {
  compressionMethod: number;
  uncompressedSize: number;
  crc32: number;
  modTime?: number;
  modDate?: number;
  flags?: number;
  extraField?: Buffer;
  minVersion?: number;
}

interface PendingZipEntry {
  fileName: string;
  compressionMethod: number;
  flags: number;
  modTime: number;
  modDate: number;
  crc32: number;
  compressedData: Buffer;
  uncompressedSize: number;
  isDirectory: boolean;
  extraField: Buffer;
  minVersion: number;
}

function encodeDosDateTime(date: Date = new Date()): { modTime: number; modDate: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const modTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const modDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { modTime, modDate };
}

function normalizeZipPath(fileName: string): string {
  return fileName.replace(/\\/g, "/").replace(/^\/+/, "");
}

function encryptZipCryptoPayload(plainCompressed: Buffer, crc32: number, password: string | Buffer): Buffer {
  const pwdBytes = Buffer.isBuffer(password) ? password : Buffer.from(password, "utf8");
  let k0 = 0x12345678;
  let k1 = 0x23456789;
  let k2 = 0x34567890;

  for (let i = 0; i < pwdBytes.length; i++) {
    k0 = (CRC32_TABLE[(k0 ^ pwdBytes[i]) & 0xff] ^ (k0 >>> 8)) >>> 0;
    k1 = (Math.imul((k1 + (k0 & 0xff)) >>> 0, 134775813) + 1) >>> 0;
    k2 = (CRC32_TABLE[(k2 ^ ((k1 >>> 24) & 0xff)) & 0xff] ^ (k2 >>> 8)) >>> 0;
  }

  const out = Buffer.alloc(12 + plainCompressed.length);
  crypto.randomFillSync(out, 0, 11);
  out[11] = (crc32 >>> 24) & 0xff;

  for (let i = 0; i < 12; i++) {
    const p = out[i];
    const temp = (k2 | 2) & 0xffff;
    const ks = ((temp * (temp ^ 1)) >>> 8) & 0xff;
    out[i] = p ^ ks;
    k0 = (CRC32_TABLE[(k0 ^ p) & 0xff] ^ (k0 >>> 8)) >>> 0;
    k1 = (Math.imul((k1 + (k0 & 0xff)) >>> 0, 134775813) + 1) >>> 0;
    k2 = (CRC32_TABLE[(k2 ^ ((k1 >>> 24) & 0xff)) & 0xff] ^ (k2 >>> 8)) >>> 0;
  }
  for (let i = 0; i < plainCompressed.length; i++) {
    const p = plainCompressed[i];
    const temp = (k2 | 2) & 0xffff;
    const ks = ((temp * (temp ^ 1)) >>> 8) & 0xff;
    out[12 + i] = p ^ ks;
    k0 = (CRC32_TABLE[(k0 ^ p) & 0xff] ^ (k0 >>> 8)) >>> 0;
    k1 = (Math.imul((k1 + (k0 & 0xff)) >>> 0, 134775813) + 1) >>> 0;
    k2 = (CRC32_TABLE[(k2 ^ ((k1 >>> 24) & 0xff)) & 0xff] ^ (k2 >>> 8)) >>> 0;
  }
  return out;
}

function encryptWinZipAes256Payload(
  plainCompressed: Buffer,
  actualCompressionMethod: number,
  password: string | Buffer,
): { payload: Buffer; extraField: Buffer } {
  const pwdBuf = Buffer.isBuffer(password) ? password : Buffer.from(password, "utf8");
  const len = plainCompressed.length;
  const payload = Buffer.alloc(16 + 2 + len + 10);
  crypto.randomFillSync(payload, 0, 16);
  const salt = payload.subarray(0, 16);
  const derived = crypto.pbkdf2Sync(pwdBuf, salt, 1000, 66, "sha1");
  const encKey = derived.subarray(0, 32);
  const hmacKey = derived.subarray(32, 64);
  payload[16] = derived[64];
  payload[17] = derived[65];

  const cipherText = payload.subarray(18, 18 + len);
  const ecb = crypto.createCipheriv("aes-256-ecb", encKey, null);
  ecb.setAutoPadding(false);

  let lo = 1;
  let hi = 0;
  let off = 0;
  while (off < len) {
    const remaining = len - off;
    const chunkBytes = remaining >= 65536 ? 65536 : (remaining + 15) & ~15;
    for (let b = 0; b < chunkBytes; b += 16) {
      AES_COUNTER_SCRATCH.writeUInt32LE(lo, b);
      AES_COUNTER_SCRATCH.writeUInt32LE(hi, b + 4);
      lo = (lo + 1) >>> 0;
      if (lo === 0) hi = (hi + 1) >>> 0;
    }
    const keystream = ecb.update(
      chunkBytes === 65536 ? AES_COUNTER_SCRATCH : AES_COUNTER_SCRATCH.subarray(0, chunkBytes),
    );
    const copyLen = remaining < chunkBytes ? remaining : chunkBytes;
    const wordEnd = copyLen & ~3;
    for (let j = 0; j < wordEnd; j += 4) {
      cipherText.writeUInt32LE((plainCompressed.readUInt32LE(off + j) ^ keystream.readUInt32LE(j)) >>> 0, off + j);
    }
    for (let j = wordEnd; j < copyLen; j++) {
      cipherText[off + j] = plainCompressed[off + j] ^ keystream[j];
    }
    off += copyLen;
  }

  const authDigest = crypto.createHmac("sha1", hmacKey).update(cipherText).digest();
  authDigest.copy(payload, 18 + len, 0, 10);

  // WinZip AES Extra Field (0x9901, 7 data bytes: version=2 AE-2, "AE", strength=3 AES-256, actualMethod)
  const extraField = Buffer.alloc(11);
  extraField.writeUInt16LE(0x9901, 0);
  extraField.writeUInt16LE(7, 2);
  extraField.writeUInt16LE(2, 4);
  extraField.write("AE", 6, "ascii");
  extraField.writeUInt8(3, 8);
  extraField.writeUInt16LE(actualCompressionMethod, 9);

  return { payload, extraField };
}

/**
 * Zero-dependency ZIP / ZIP64 archive writer built on Node's native `zlib` and `crypto`.
 * Supports Store, Deflate, UTF-8 filenames, ZIP64 overflow handling, PKWARE ZipCrypto & WinZip AES-256
 * encryption (for ETS5/ETS6 password-protected `.knxproj` inner archives), and zero-recompression
 * raw entry passthrough from an existing `ZipReader`.
 */
export class ZipWriter {
  private readonly entries = new Map<string, PendingZipEntry>();

  public hasEntry(fileName: string): boolean {
    return this.entries.has(normalizeZipPath(fileName));
  }

  public removeEntry(fileName: string): boolean {
    return this.entries.delete(normalizeZipPath(fileName));
  }

  public listEntryNames(): string[] {
    return Array.from(this.entries.keys());
  }

  /**
   * Adds or replaces a binary entry in the archive.
   */
  public addBuffer(fileName: string, content: Buffer, options: ZipWriteEntryOptions = {}): this {
    const normalized = normalizeZipPath(fileName);
    const { modTime, modDate } = encodeDosDateTime(options.modDate);
    let crc32 = computeCrc32(content);
    const shouldCompress = options.compress !== false && content.length > 0;

    let compressionMethod = 0;
    let payload: Buffer = content;
    if (shouldCompress) {
      const deflated = zlib.deflateRawSync(content, { level: options.level ?? 6 });
      if (deflated.length < content.length) {
        compressionMethod = 8;
        payload = deflated;
      }
    }

    let flags = UTF8_FLAG;
    let extraField: Buffer = Buffer.alloc(0);
    let minVersion = 20;

    if (options.encryption) {
      flags |= ENCRYPTED_FLAG;
      if (options.encryption.method === "aes-256") {
        const enc = encryptWinZipAes256Payload(payload, compressionMethod, options.encryption.password);
        payload = enc.payload;
        extraField = enc.extraField;
        compressionMethod = 99;
        crc32 = 0; // WinZip AE-2 requires CRC-32 = 0
        minVersion = 51;
      } else {
        payload = encryptZipCryptoPayload(payload, crc32, options.encryption.password);
      }
    }

    this.entries.set(normalized, {
      fileName: normalized,
      compressionMethod,
      flags,
      modTime,
      modDate,
      crc32,
      compressedData: payload,
      uncompressedSize: content.length,
      isDirectory: false,
      extraField,
      minVersion,
    });
    return this;
  }

  /**
   * Adds or replaces a UTF-8 text entry (optionally prepending UTF-8 BOM `0xEF 0xBB 0xBF`, matching ETS XML files).
   */
  public addText(fileName: string, text: string, options: ZipWriteEntryOptions & { bom?: boolean } = {}): this {
    if (options.bom) {
      const byteLen = Buffer.byteLength(text, "utf8");
      const content = Buffer.alloc(3 + byteLen);
      content[0] = 0xef;
      content[1] = 0xbb;
      content[2] = 0xbf;
      content.write(text, 3, "utf8");
      return this.addBuffer(fileName, content, options);
    }
    return this.addBuffer(fileName, Buffer.from(text, "utf8"), options);
  }

  /**
   * Adds an explicit directory entry (trailing `/`).
   */
  public addDirectory(dirName: string, modDate?: Date): this {
    let normalized = normalizeZipPath(dirName);
    if (!normalized.endsWith("/")) normalized += "/";
    const dos = encodeDosDateTime(modDate);
    this.entries.set(normalized, {
      fileName: normalized,
      compressionMethod: 0,
      flags: UTF8_FLAG,
      modTime: dos.modTime,
      modDate: dos.modDate,
      crc32: 0,
      compressedData: Buffer.alloc(0),
      uncompressedSize: 0,
      isDirectory: true,
      extraField: Buffer.alloc(0),
      minVersion: 20,
    });
    return this;
  }

  /**
   * Adds a pre-compressed entry directly without recompressing.
   */
  public addRawEntry(fileName: string, compressedData: Buffer, meta: ZipRawEntryMeta): this {
    const normalized = normalizeZipPath(fileName);
    const dos = encodeDosDateTime();
    // Strip data-descriptor bit (0x0008) because we always write exact sizes/CRC in the Local File Header
    const cleanFlags = ((meta.flags ?? UTF8_FLAG) & ~0x0008) | UTF8_FLAG;
    this.entries.set(normalized, {
      fileName: normalized,
      compressionMethod: meta.compressionMethod,
      flags: cleanFlags,
      modTime: meta.modTime ?? dos.modTime,
      modDate: meta.modDate ?? dos.modDate,
      crc32: meta.crc32 >>> 0,
      compressedData,
      uncompressedSize: meta.uncompressedSize,
      isDirectory: normalized.endsWith("/"),
      extraField: meta.extraField ?? Buffer.alloc(0),
      minVersion: meta.minVersion ?? 20,
    });
    return this;
  }

  /**
   * Copies an entry directly from a `ZipReader` using raw compressed passthrough (zero inflate/deflate cost).
   * Falls back to decrypt+recompress only if the source entry is encrypted and a password is provided.
   */
  public copyEntryFrom(
    reader: ZipReader,
    sourceFileName: string,
    targetFileName?: string,
    password?: string | Buffer,
  ): this {
    const { entry, compressedData } = reader.getRawCompressedEntry(sourceFileName);
    const destName = normalizeZipPath(targetFileName ?? entry.fileName);

    if (entry.isDirectory) {
      this.entries.set(destName.endsWith("/") ? destName : `${destName}/`, {
        fileName: destName.endsWith("/") ? destName : `${destName}/`,
        compressionMethod: 0,
        flags: UTF8_FLAG,
        modTime: entry.modTime,
        modDate: entry.modDate,
        crc32: 0,
        compressedData: Buffer.alloc(0),
        uncompressedSize: 0,
        isDirectory: true,
        extraField: Buffer.alloc(0),
        minVersion: 20,
      });
      return this;
    }

    if (entry.isEncrypted) {
      const plain = reader.readEntryBuffer(sourceFileName, password);
      return this.addBuffer(destName, plain);
    }

    return this.addRawEntry(destName, compressedData, {
      compressionMethod: entry.compressionMethod,
      uncompressedSize: entry.uncompressedSize,
      crc32: entry.crc32,
      modTime: entry.modTime,
      modDate: entry.modDate,
      flags: entry.flags,
    });
  }

  /**
   * Serializes the archive into a complete ZIP (or ZIP64 if needed) `Buffer`.
   */
  public toBuffer(): Buffer {
    interface EntryLayout {
      entry: PendingZipEntry;
      nameLen: number;
      localHeaderOffset: number;
      needsLfhZip64: boolean;
      lfhExtraLen: number;
      cdZip64Count: number;
      cdExtraLen: number;
      versionNeeded: number;
    }

    const layouts: EntryLayout[] = [];
    let offset = 0;
    let cdSize = 0;

    for (const entry of this.entries.values()) {
      const nameLen = Buffer.byteLength(entry.fileName, "utf8");
      const compSize = entry.compressedData.length;
      const uncompSize = entry.uncompressedSize;
      const localHeaderOffset = offset;

      const needsLfhZip64 = compSize >= 0xffffffff || uncompSize >= 0xffffffff;
      const lfhExtraLen = (needsLfhZip64 ? 20 : 0) + entry.extraField.length;
      const versionNeeded = Math.max(entry.minVersion, needsLfhZip64 || localHeaderOffset >= 0xffffffff ? 45 : 20);
      offset += 30 + nameLen + lfhExtraLen + compSize;

      const cdZip64Count =
        (uncompSize >= 0xffffffff ? 1 : 0) +
        (compSize >= 0xffffffff ? 1 : 0) +
        (localHeaderOffset >= 0xffffffff ? 1 : 0);
      const cdExtraLen = (cdZip64Count > 0 ? 4 + cdZip64Count * 8 : 0) + entry.extraField.length;
      cdSize += 46 + nameLen + cdExtraLen;

      layouts.push({
        entry,
        nameLen,
        localHeaderOffset,
        needsLfhZip64,
        lfhExtraLen,
        cdZip64Count,
        cdExtraLen,
        versionNeeded,
      });
    }

    const cdOffset = offset;
    const entryCount = layouts.length;
    const needsZip64Eocd = entryCount >= 0xffff || cdSize >= 0xffffffff || cdOffset >= 0xffffffff;
    const totalSize = cdOffset + cdSize + (needsZip64Eocd ? 76 : 0) + 22;

    const out = Buffer.alloc(totalSize);
    let lfhPos = 0;
    let cdPos = cdOffset;

    for (let i = 0; i < entryCount; i++) {
      const {
        entry,
        nameLen,
        localHeaderOffset,
        needsLfhZip64,
        lfhExtraLen,
        cdZip64Count,
        cdExtraLen,
        versionNeeded,
      } = layouts[i];
      const compSize = entry.compressedData.length;
      const uncompSize = entry.uncompressedSize;

      // Local File Header (30 + nameLen + lfhExtraLen)
      out.writeUInt32LE(SIG_LOCAL_FILE_HEADER, lfhPos);
      out.writeUInt16LE(versionNeeded, lfhPos + 4);
      out.writeUInt16LE(entry.flags, lfhPos + 6);
      out.writeUInt16LE(entry.compressionMethod, lfhPos + 8);
      out.writeUInt16LE(entry.modTime, lfhPos + 10);
      out.writeUInt16LE(entry.modDate, lfhPos + 12);
      out.writeUInt32LE(entry.crc32 >>> 0, lfhPos + 14);
      out.writeUInt32LE(needsLfhZip64 ? 0xffffffff : compSize, lfhPos + 18);
      out.writeUInt32LE(needsLfhZip64 ? 0xffffffff : uncompSize, lfhPos + 22);
      out.writeUInt16LE(nameLen, lfhPos + 26);
      out.writeUInt16LE(lfhExtraLen, lfhPos + 28);
      out.write(entry.fileName, lfhPos + 30, nameLen, "utf8");

      let lfhExPos = lfhPos + 30 + nameLen;
      if (needsLfhZip64) {
        out.writeUInt16LE(0x0001, lfhExPos);
        out.writeUInt16LE(16, lfhExPos + 2);
        out.writeBigUInt64LE(BigInt(uncompSize), lfhExPos + 4);
        out.writeBigUInt64LE(BigInt(compSize), lfhExPos + 12);
        lfhExPos += 20;
      }
      if (entry.extraField.length > 0) {
        entry.extraField.copy(out, lfhExPos);
      }
      lfhPos += 30 + nameLen + lfhExtraLen;
      if (compSize > 0) {
        entry.compressedData.copy(out, lfhPos);
        lfhPos += compSize;
      }

      // Central Directory File Header (46 + nameLen + cdExtraLen)
      out.writeUInt32LE(SIG_CENTRAL_DIR_HEADER, cdPos);
      out.writeUInt16LE(versionNeeded, cdPos + 4);
      out.writeUInt16LE(versionNeeded, cdPos + 6);
      out.writeUInt16LE(entry.flags, cdPos + 8);
      out.writeUInt16LE(entry.compressionMethod, cdPos + 10);
      out.writeUInt16LE(entry.modTime, cdPos + 12);
      out.writeUInt16LE(entry.modDate, cdPos + 14);
      out.writeUInt32LE(entry.crc32 >>> 0, cdPos + 16);
      out.writeUInt32LE(compSize >= 0xffffffff ? 0xffffffff : compSize, cdPos + 20);
      out.writeUInt32LE(uncompSize >= 0xffffffff ? 0xffffffff : uncompSize, cdPos + 24);
      out.writeUInt16LE(nameLen, cdPos + 28);
      out.writeUInt16LE(cdExtraLen, cdPos + 30);
      out.writeUInt16LE(0, cdPos + 32); // File comment length
      out.writeUInt16LE(0, cdPos + 34); // Disk number start
      out.writeUInt16LE(0, cdPos + 36); // Internal file attributes
      out.writeUInt32LE(entry.isDirectory ? 0x10 : 0, cdPos + 38); // External file attributes
      out.writeUInt32LE(localHeaderOffset >= 0xffffffff ? 0xffffffff : localHeaderOffset, cdPos + 42);
      out.write(entry.fileName, cdPos + 46, nameLen, "utf8");

      let cdExPos = cdPos + 46 + nameLen;
      if (cdZip64Count > 0) {
        out.writeUInt16LE(0x0001, cdExPos);
        out.writeUInt16LE(cdZip64Count * 8, cdExPos + 2);
        let fieldPos = cdExPos + 4;
        if (uncompSize >= 0xffffffff) {
          out.writeBigUInt64LE(BigInt(uncompSize), fieldPos);
          fieldPos += 8;
        }
        if (compSize >= 0xffffffff) {
          out.writeBigUInt64LE(BigInt(compSize), fieldPos);
          fieldPos += 8;
        }
        if (localHeaderOffset >= 0xffffffff) {
          out.writeBigUInt64LE(BigInt(localHeaderOffset), fieldPos);
        }
        cdExPos += 4 + cdZip64Count * 8;
      }
      if (entry.extraField.length > 0) {
        entry.extraField.copy(out, cdExPos);
      }
      cdPos += 46 + nameLen + cdExtraLen;
    }

    let tailPos = cdOffset + cdSize;
    if (needsZip64Eocd) {
      const zip64EocdOffset = tailPos;
      out.writeUInt32LE(SIG_ZIP64_EOCD, tailPos);
      out.writeBigUInt64LE(44n, tailPos + 4);
      out.writeUInt16LE(45, tailPos + 12);
      out.writeUInt16LE(45, tailPos + 14);
      out.writeUInt32LE(0, tailPos + 16);
      out.writeUInt32LE(0, tailPos + 20);
      out.writeBigUInt64LE(BigInt(entryCount), tailPos + 24);
      out.writeBigUInt64LE(BigInt(entryCount), tailPos + 32);
      out.writeBigUInt64LE(BigInt(cdSize), tailPos + 40);
      out.writeBigUInt64LE(BigInt(cdOffset), tailPos + 48);
      tailPos += 56;

      out.writeUInt32LE(SIG_ZIP64_EOCD_LOCATOR, tailPos);
      out.writeUInt32LE(0, tailPos + 4);
      out.writeBigUInt64LE(BigInt(zip64EocdOffset), tailPos + 8);
      out.writeUInt32LE(1, tailPos + 16);
      tailPos += 20;
    }

    out.writeUInt32LE(SIG_EOCD, tailPos);
    out.writeUInt16LE(0, tailPos + 4);
    out.writeUInt16LE(0, tailPos + 6);
    out.writeUInt16LE(entryCount >= 0xffff ? 0xffff : entryCount, tailPos + 8);
    out.writeUInt16LE(entryCount >= 0xffff ? 0xffff : entryCount, tailPos + 10);
    out.writeUInt32LE(cdSize >= 0xffffffff ? 0xffffffff : cdSize, tailPos + 12);
    out.writeUInt32LE(cdOffset >= 0xffffffff ? 0xffffffff : cdOffset, tailPos + 16);
    out.writeUInt16LE(0, tailPos + 20);

    return out;
  }

  /**
   * Writes the archive to disk, creating parent directories if needed.
   */
  public saveFile(filePath: string): void {
    const dir = path.dirname(filePath);
    if (dir) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(filePath, this.toBuffer());
  }
}
