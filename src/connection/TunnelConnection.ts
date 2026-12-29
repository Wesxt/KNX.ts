import dgram from "dgram";
import { HPAI } from "../core/KNXnetIPStructures";
import { KNXnetIPHeader } from "../core/KNXnetIPHeader";
import { KNXnetIPServiceType, KNXnetIPErrorCodes, KNXLayer } from "../core/enum/KNXnetIPEnum";

import { Logger } from "../utils/Logger";

export type TunnelTransportTarget =
  | {
      kind: "udp";
      socket: dgram.Socket;
    }
  | {
      kind: "tcp";
      tcpConnectionId: string;
      secureSessionId?: number;
      secureUserId?: number;
      sendPacket: (packet: Buffer) => void;
    };

/**
 * Encapsulates a single KNXnet/IP Tunnelling or Management connection state.
 * Handles sequence numbers, heartbeats, reliable delivery (stop-and-wait over UDP),
 * and direct stream delivery without ACKs over TCP according to KNX Spec Vol 3/8/4 §2.6.
 *
 * ***Don't use this for connect a KNX device. Use KNXTunneling instead.***
 */
export class TunnelConnection {
  public sno: number = 0;
  public rno: number = 0;

  private readonly transport: TunnelTransportTarget;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private lastActivityMs: number = Date.now();
  private pendingAck: {
    packet: Buffer;
    timer: NodeJS.Timeout;
    seq: number;
    isRetransmission: boolean;
  } | null = null;

  private queue: { packet: Buffer; seq: number; serviceType: KNXnetIPServiceType }[] = [];
  private queueHead: number = 0;
  private isSending: boolean = false;

  // Rate limiting / Pacing state
  public rxCount: number = 0;
  public lastRxTime: number = Date.now();
  /** Interface Feature 08: defaults to false on connection open and resets on close (03_08_04 §3.6.9). */
  public featureInfoEnabled: boolean = false;
  private logger: Logger;

  constructor(
    public readonly channelId: number,
    public readonly controlHPAI: HPAI,
    public readonly dataHPAI: HPAI,
    public knxAddress: number,
    public knxAddressStr: string,
    public readonly knxLayer: KNXLayer,
    transportOrSocket: dgram.Socket | TunnelTransportTarget,
    private readonly heartbeatTimeoutMs: number,
    private readonly retransmitTimeoutMs: number,
    private readonly maxQueueSize: number,
    private readonly ignoreACKTimeout: boolean,
    private readonly onDisconnect: (channelId: number, sendDisconnect: boolean) => void,
    parentLogger: Logger,
  ) {
    this.transport =
      "kind" in transportOrSocket
        ? transportOrSocket
        : {
            kind: "udp",
            socket: transportOrSocket,
          };
    this.logger = parentLogger.child({ channelId, IA: knxAddressStr });
    this.resetHeartbeat();
  }

  public get isTcp(): boolean {
    return this.transport.kind === "tcp";
  }

  public get tcpConnectionId(): string | null {
    return this.transport.kind === "tcp" ? this.transport.tcpConnectionId : null;
  }

  public get secureSessionId(): number | null {
    return this.transport.kind === "tcp" ? (this.transport.secureSessionId ?? null) : null;
  }

  public get secureUserId(): number | null {
    return this.transport.kind === "tcp" ? (this.transport.secureUserId ?? null) : null;
  }

  /**
   * Resets the heartbeat timer. Should be called on any valid activity.
   */
  public resetHeartbeat(): void {
    this.lastActivityMs = Date.now();
    if (!this.heartbeatTimer && this.heartbeatTimeoutMs > 0) {
      this.scheduleHeartbeat(this.heartbeatTimeoutMs);
    }
  }

  private scheduleHeartbeat(delayMs: number): void {
    this.heartbeatTimer = setTimeout(() => {
      const elapsed = Date.now() - this.lastActivityMs;
      const remaining = this.heartbeatTimeoutMs - elapsed;
      if (remaining > 0) {
        this.scheduleHeartbeat(remaining);
        return;
      }
      this.heartbeatTimer = null;
      this.logger.warn(`Heartbeat timeout`);
      this.onDisconnect(this.channelId, true);
    }, delayMs);
  }

  /**
   * Enqueues a CEMI message to be sent to the client.
   */
  public enqueue(cemiBuffer: Buffer, serviceType: KNXnetIPServiceType): void {
    const totalLen = 10 + cemiBuffer.length;

    if (this.transport.kind === "tcp") {
      // On TCP, sequence counters are ignored by the receiver (may be 0) and no ACK is expected (03_08_04 §2.6.2)
      const packet = Buffer.alloc(totalLen);
      KNXnetIPHeader.writeTo(packet, 0, serviceType, totalLen);
      packet[6] = 0x04;
      packet[7] = this.channelId;
      packet[8] = 0x00;
      packet[9] = 0x00;
      cemiBuffer.copy(packet, 10);
      try {
        this.transport.sendPacket(packet);
      } catch (err: any) {
        this.logger.error(`Failed to send TCP packet on channel ${this.channelId}: ${err?.message ?? err}`);
        this.onDisconnect(this.channelId, false);
      }
      return;
    }

    if (this.maxQueueSize > 0 && this.queue.length - this.queueHead >= this.maxQueueSize) {
      this.logger.warn(`Outgoing queue full. Dropping connection.`);
      this.onDisconnect(this.channelId, true);
      return;
    }

    const seq = this.sno;
    const packet = Buffer.alloc(totalLen);
    KNXnetIPHeader.writeTo(packet, 0, serviceType, totalLen);
    packet[6] = 0x04;
    packet[7] = this.channelId;
    packet[8] = seq;
    packet[9] = 0x00;
    cemiBuffer.copy(packet, 10);

    this.queue.push({ packet, seq, serviceType });
    this.sno = (this.sno + 1) % 256;

    this.processQueue();
  }

  private processQueue(): void {
    if (this.isSending || this.queueHead >= this.queue.length) return;

    this.isSending = true;
    const item = this.queue[this.queueHead++];
    if (this.queueHead > 32 && this.queueHead * 2 >= this.queue.length) {
      this.queue = this.queue.slice(this.queueHead);
      this.queueHead = 0;
    }
    this.sendWithRetry(item.packet, item.seq, false);
  }

  private sendWithRetry(packet: Buffer, seq: number, isRetransmission: boolean): void {
    if (this.transport.kind !== "udp" || !this.transport.socket) return;

    try {
      this.transport.socket.send(packet, this.dataHPAI.port, this.dataHPAI.ipAddress);
    } catch (err: any) {
      this.logger.error(`Failed to send packet to ${this.dataHPAI.ipAddress}: ${err.message}`);
      this.onDisconnect(this.channelId, false);
      return;
    }

    this.pendingAck = {
      packet,
      seq,
      isRetransmission,
      timer: setTimeout(() => {
        if (!isRetransmission) {
          // Spec 2.6.1: Repeat once
          this.logger.warn(`ACK timeout for seq ${seq}, retransmitting...`);
          this.sendWithRetry(packet, seq, true);
        } else if (!this.ignoreACKTimeout && isRetransmission) {
          // Spec 2.6.1: Terminate connection
          this.logger.error(`Second ACK timeout for seq ${seq}. Terminating connection.`);
          this.onDisconnect(this.channelId, true);
        } else if (this.ignoreACKTimeout) {
          this.logger.warn(`Second ACK timeout for seq ${seq}. Continuing anyway.`);
          this.pendingAck = null;
          this.isSending = false;
          this.processQueue();
        }
      }, this.retransmitTimeoutMs),
    };
  }

  /**
   * Handles an incoming ACK from the client.
   */
  public handleAck(seq: number, status: number): void {
    this.resetHeartbeat();
    if (this.transport.kind === "tcp") {
      return;
    }

    if (this.pendingAck && this.pendingAck.seq === seq) {
      clearTimeout(this.pendingAck.timer);
      this.pendingAck = null;
      this.isSending = false;

      if (status !== KNXnetIPErrorCodes.E_NO_ERROR) {
        this.logger.warn(`Received ACK with error ${status}. Closing connection.`);
        this.onDisconnect(this.channelId, true);
        return;
      }

      // Process next item in queue
      this.processQueue();
    } else {
      this.logger.debug(`Ignored ACK for seq ${seq} (expected ${this.pendingAck?.seq})`);
    }
  }

  /**
   * Validates an incoming request from the client according to sequence number rules.
   */
  public validateRequest(seq: number): { action: "process" | "discard" | "retransmit_ack"; status: number } {
    this.resetHeartbeat();
    if (this.transport.kind === "tcp") {
      return { action: "process", status: KNXnetIPErrorCodes.E_NO_ERROR };
    }

    if (seq === this.rno) {
      // Expected sequence number
      this.rno = (this.rno + 1) % 256;
      return { action: "process", status: KNXnetIPErrorCodes.E_NO_ERROR };
    } else if (seq === (this.rno - 1 + 256) % 256) {
      // Previous sequence number (retransmit ACK)
      return { action: "retransmit_ack", status: KNXnetIPErrorCodes.E_NO_ERROR };
    } else {
      // Out of sequence - discard without reply (Spec 2.6.1)
      this.logger.warn(`Out of sequence request: got ${seq}, expected ${this.rno}`);
      return { action: "discard", status: 0 };
    }
  }

  /**
   * Closes the connection and cleans up resources.
   */
  public close(): void {
    if (this.heartbeatTimer) clearTimeout(this.heartbeatTimer);
    if (this.pendingAck) clearTimeout(this.pendingAck.timer);
    this.heartbeatTimer = null;
    this.pendingAck = null;
    this.queue = [];
    this.queueHead = 0;
    this.isSending = false;
    this.featureInfoEnabled = false;
  }
}
