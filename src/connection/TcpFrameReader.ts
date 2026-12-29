import { KNXnetIPHeader } from "../core/KNXnetIPHeader";

export interface TcpFrameReaderOptions {
  /**
   * Maximum frame size to store in memory (default: 4096 octets, matching KNX CCM limit of 4080 + headers).
   * Frames declaring a larger total length up to 65535 octets have their body skipped without allocating
   * buffer space, per KNX Standard 03_08_02 §8.4.3.3.
   */
  maxFrameLength?: number;
  /**
   * If true, frames with protocol version !== 0x10 throw a fatal stream error instead of being skipped.
   * Default: false (frames with valid length but unsupported version are skipped without dropping TCP).
   */
  closeOnUnsupportedVersion?: boolean;
}

/**
 * Reassembles KNXnet/IP frames from a TCP byte stream according to KNX Standard 03_08_02 §8.4.3.3.
 *
 * Handles arbitrary TCP segmentation (1-byte chunks, multiple frames per chunk, oversized frames).
 * Throws an Error when the KNXnet/IP header is malformed (header length !== 0x06 or total length < 6),
 * signaling the caller to close the TCP connection immediately.
 */
export class TcpFrameReader {
  private readonly scratch: Buffer;
  private readOffset: number = 0;
  private writeOffset: number = 0;
  private skipRemaining: number = 0;
  private readonly maxFrameLength: number;
  private readonly closeOnUnsupportedVersion: boolean;

  constructor(options: TcpFrameReaderOptions = {}) {
    this.maxFrameLength = options.maxFrameLength ?? 4096;
    this.closeOnUnsupportedVersion = options.closeOnUnsupportedVersion ?? false;
    this.scratch = Buffer.alloc(Math.max(KNXnetIPHeader.HEADER_SIZE_10, this.maxFrameLength));
  }

  /**
   * Feeds a newly received TCP chunk and returns all complete, valid KNXnet/IP frames.
   * @throws Error if a malformed KNXnet/IP header is encountered (caller must close the TCP socket).
   */
  public push(chunk: Buffer): Buffer[] {
    if (chunk.length === 0) return [];

    let inOffset = 0;

    // If we are currently skipping the body of an oversized frame (03_08_02 §8.4.3.3)
    if (this.skipRemaining > 0) {
      if (chunk.length <= this.skipRemaining) {
        this.skipRemaining -= chunk.length;
        return [];
      }
      inOffset = this.skipRemaining;
      this.skipRemaining = 0;
    }

    const frames: Buffer[] = [];

    // Buffered path: drain partial frame in scratch in bounded slices until scratch empties
    while (this.writeOffset > this.readOffset && inOffset < chunk.length) {
      if (this.readOffset > 0) {
        this.scratch.copyWithin(0, this.readOffset, this.writeOffset);
        this.writeOffset -= this.readOffset;
        this.readOffset = 0;
      }

      const space = this.scratch.length - this.writeOffset;
      const avail = chunk.length - inOffset;
      const toCopy = avail <= space ? avail : space;
      chunk.copy(this.scratch, this.writeOffset, inOffset, inOffset + toCopy);
      this.writeOffset += toCopy;
      inOffset += toCopy;

      while (this.writeOffset - this.readOffset >= KNXnetIPHeader.HEADER_SIZE_10) {
        const headerLength = this.scratch[this.readOffset];
        const protocolVersion = this.scratch[this.readOffset + 1];
        const totalLength = this.scratch.readUInt16BE(this.readOffset + 4);

        if (headerLength !== KNXnetIPHeader.HEADER_SIZE_10) {
          this.reset();
          throw new Error(
            `Malformed KNXnet/IP header on TCP stream: invalid header length 0x${headerLength.toString(16)}`,
          );
        }

        if (totalLength < KNXnetIPHeader.HEADER_SIZE_10) {
          this.reset();
          throw new Error(`Malformed KNXnet/IP header on TCP stream: invalid total length ${totalLength}`);
        }

        if (this.closeOnUnsupportedVersion && protocolVersion !== KNXnetIPHeader.KNXNETIP_VERSION_10) {
          this.reset();
          throw new Error(
            `Malformed KNXnet/IP header on TCP stream: unsupported protocol version 0x${protocolVersion.toString(16)}`,
          );
        }

        const buffered = this.writeOffset - this.readOffset;

        // Oversized frame: skip body without buffering (03_08_02 §8.4.3.3)
        if (totalLength > this.maxFrameLength) {
          if (buffered >= totalLength) {
            this.readOffset += totalLength;
            continue;
          }
          const remainingSkip = totalLength - buffered;
          this.readOffset = 0;
          this.writeOffset = 0;
          const chunkAvail = chunk.length - inOffset;
          if (chunkAvail <= remainingSkip) {
            this.skipRemaining = remainingSkip - chunkAvail;
            return frames;
          }
          inOffset += remainingSkip;
          break;
        }

        // Wait for remaining octets of current frame
        if (buffered < totalLength) {
          break;
        }

        const start = this.readOffset;
        this.readOffset += totalLength;

        if (protocolVersion !== KNXnetIPHeader.KNXNETIP_VERSION_10) {
          continue;
        }

        const frame = Buffer.alloc(totalLength);
        this.scratch.copy(frame, 0, start, start + totalLength);
        frames.push(frame);
      }

      if (this.readOffset === this.writeOffset) {
        this.readOffset = 0;
        this.writeOffset = 0;
        break;
      }
    }

    // Zero-copy incoming fast path when scratch is empty
    if (this.writeOffset === this.readOffset) {
      while (chunk.length - inOffset >= KNXnetIPHeader.HEADER_SIZE_10) {
        const headerLength = chunk[inOffset];
        const protocolVersion = chunk[inOffset + 1];
        const totalLength = chunk.readUInt16BE(inOffset + 4);

        if (headerLength !== KNXnetIPHeader.HEADER_SIZE_10) {
          this.reset();
          throw new Error(
            `Malformed KNXnet/IP header on TCP stream: invalid header length 0x${headerLength.toString(16)}`,
          );
        }

        if (totalLength < KNXnetIPHeader.HEADER_SIZE_10) {
          this.reset();
          throw new Error(`Malformed KNXnet/IP header on TCP stream: invalid total length ${totalLength}`);
        }

        if (this.closeOnUnsupportedVersion && protocolVersion !== KNXnetIPHeader.KNXNETIP_VERSION_10) {
          this.reset();
          throw new Error(
            `Malformed KNXnet/IP header on TCP stream: unsupported protocol version 0x${protocolVersion.toString(16)}`,
          );
        }

        const remaining = chunk.length - inOffset;

        // Oversized frame: skip body without buffering (03_08_02 §8.4.3.3)
        if (totalLength > this.maxFrameLength) {
          if (remaining >= totalLength) {
            inOffset += totalLength;
            continue;
          }
          this.skipRemaining = totalLength - remaining;
          return frames;
        }

        // Wait for remaining octets of current frame
        if (remaining < totalLength) {
          break;
        }

        const start = inOffset;
        inOffset += totalLength;

        // Skip frame if protocol version is unsupported when closeOnUnsupportedVersion is false
        if (protocolVersion !== KNXnetIPHeader.KNXNETIP_VERSION_10) {
          continue;
        }

        const frame = Buffer.alloc(totalLength);
        chunk.copy(frame, 0, start, start + totalLength);
        frames.push(frame);
      }

      const leftover = chunk.length - inOffset;
      if (leftover > 0) {
        chunk.copy(this.scratch, 0, inOffset, chunk.length);
        this.readOffset = 0;
        this.writeOffset = leftover;
      }
    }

    return frames;
  }

  /**
   * Returns true if there is a partial frame or skipped body currently in progress.
   */
  public get hasPendingBytes(): boolean {
    return this.writeOffset > this.readOffset || this.skipRemaining > 0;
  }

  /**
   * Clears all buffered state.
   */
  public reset(): void {
    this.readOffset = 0;
    this.writeOffset = 0;
    this.skipRemaining = 0;
  }
}
