import { KNXService } from "../connection/KNXService";
import { CEMI, CEMIInstance } from "../core/CEMI";
import { ControlField } from "../core/ControlField";
import { ExtendedControlField } from "../core/ControlFieldExtended";
import { APCIEnum } from "../core/enum/APCIEnum";
import { AddressType } from "../core/enum/EnumControlFieldExtended";
import { APDU } from "../core/layers/data/APDU";
import { TPDU } from "../core/layers/data/TPDU";
import { APCI } from "../core/layers/interfaces/APCI";
import { TPCI, TPCIType } from "../core/layers/interfaces/TPCI";
import { MESSAGE_CODE_FIELD } from "../core/MessageCodeField";
import type { KnxDataSecure } from "../security/KnxDataSecure";
import { APCI_DATA_SECURE, parseSecureAsduHeader, SecureAlService } from "../security/KnxDataSecureCcm";
import { buildConnectedLDataReq, buildTAckReq, buildTConnectReq, buildTDisconnectReq } from "./apduBuilders";

export type TransportErrorCode =
  | "NOT_CONNECTED"
  | "L2_NACK"
  | "REMOTE_DISCONNECT"
  | "LOCAL_DISCONNECT"
  | "INACTIVITY_TIMEOUT"
  | "T_ACK_TIMEOUT"
  | "T_NAK"
  | "RESPONSE_TIMEOUT"
  | "SYNC_TIMEOUT";

export type TransportCloseReason =
  | "l2_nack"
  | "remote_disconnect"
  | "inactivity_timeout"
  | "ack_retries_exhausted"
  | "local_close";

const delayMs = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Typed Transport Layer error thrown by {@link TransportConnection}.
 *
 * Exposes `code`, `remoteDisconnected`, and `ackReceived` so callers can reliably distinguish
 * between an unreachable/filtered device (`T_ACK_TIMEOUT`, `ackReceived: false`), a device that
 * received the frame and closed the session (`REMOTE_DISCONNECT`, `ackReceived: true`), or a
 * device that acknowledged the telegram without sending an application response (`RESPONSE_TIMEOUT`).
 */
export class TransportConnectionError extends Error {
  public readonly code: TransportErrorCode;
  public readonly destinationAddress: string;
  public readonly remoteDisconnected: boolean;
  public readonly ackReceived: boolean;

  constructor(
    code: TransportErrorCode,
    destinationAddress: string,
    message: string,
    options?: {
      cause?: unknown;
      remoteDisconnected?: boolean;
      ackReceived?: boolean;
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "TransportConnectionError";
    this.code = code;
    this.destinationAddress = destinationAddress;
    this.remoteDisconnected = options?.remoteDisconnected ?? code === "REMOTE_DISCONNECT";
    this.ackReceived = options?.ackReceived ?? false;
  }
}

export interface TransportDataSecureOptions {
  /** {@link KnxDataSecure} manager holding keys and sequence numbers. */
  manager: KnxDataSecure;
  /** True to use Tool Key / FDSK (`SCF.T = 1`, default `true`). */
  toolAccess?: boolean;
  /** Optional explicit 16-byte AES-128 key override. */
  key?: Buffer | string;
  /** True for Authentication + Confidentiality (`SAI = 1`, default `true`), false for Authentication only (`SAI = 0`). */
  confidentiality?: boolean;
  /**
   * When true (default), automatically executes `DM_SecureSync_RCl` over the connected channel right after `T_Connect`
   * to synchronize both local and remote 48-bit sequence numbers before sending management requests.
   */
  autoSync?: boolean;
}

export interface TransportConnectionOptions {
  sourceAddress?: string;
  ackTimeoutMs?: number;
  responseTimeoutMs?: number;
  connectionTimeoutMs?: number;
  maxRetries?: number;
  /**
   * Wait for link-layer `L_Data.con` (`0x2E`) on `T_Connect` (`E19`/`E20` per `03_03_04` §5.4.3 /
   * `03_05_02` §3.2.1), `T_ACK` (`A2` → `E23`), and `T_Disconnect` (`A14` → `E21`) when supported
   * by the underlying `KNXService`. Defaults to `service.supportsDataConfirmation`.
   */
  waitForDataCon?: boolean;
  /** Maximum time in ms to wait for a link-layer `L_Data.con` confirmation. Defaults to `1000`. */
  dataConTimeoutMs?: number;
  /**
   * Maximum number of automatic `DM_Connect` retries when the remote device immediately replies
   * with `T_Disconnect` before accepting any `T_Data_Connected` (e.g. Style 1 Event `E00` clearing
   * a stale open connection, per `03_03_04` §5.4.1 & `03_05_02` §3.2.1). Defaults to `1`.
   */
  connectRetries?: number;
  /** Backoff delay in ms before retrying `T_Connect` after an immediate remote `T_Disconnect`. Defaults to `150`. */
  connectRetryDelayMs?: number;
  /** Optional KNX Data Security configuration for securing all APDUs exchanged over this connection. */
  dataSecure?: TransportDataSecureOptions;
}

/**
 * Implements a KNX Point-to-Point Connection-Oriented Transport Layer session (KNX Standard 03_03_04 §5).
 *
 * Manages T_Connect, 4-bit sequence numbers (0..15), T_ACK / T_NAK with 3 s timeout and up to 3 retries,
 * 6 s connection inactivity timeout, and T_Disconnect cleanup.
 */
export class TransportConnection {
  public readonly sourceAddress: string;
  public readonly destinationAddress: string;
  private readonly ackTimeoutMs: number;
  private readonly responseTimeoutMs: number;
  private readonly connectionTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly waitForDataCon: boolean;
  private readonly dataConTimeoutMs: number;
  private readonly connectRetries: number;
  private readonly connectRetryDelayMs: number;
  private readonly dataSecure?: TransportDataSecureOptions;

  private txSequence: number = 0;
  private rxSequence: number = 0;
  private _isConnected: boolean = false;
  private _remoteDisconnected: boolean = false;
  private _closeReason: TransportCloseReason | null = null;
  private hasRetriedInitialConnect: boolean = false;
  private connectionTimer: NodeJS.Timeout | null = null;
  private indicationHandler: ((cemi: CEMIInstance) => void) | null = null;

  private pendingDataConWaiter: {
    expectedTpciRaw: number;
    resolve: (res: { confirmed: boolean; negative: boolean; timedOut: boolean }) => void;
    timer: NodeJS.Timeout;
  } | null = null;

  private pendingAckWaiter: {
    expectedSeq: number;
    resolve: () => void;
    reject: (err: Error) => void;
  } | null = null;

  private pendingResponseWaiter: {
    expectedApci: (APCIEnum | number)[];
    ackReceived: boolean;
    resolve: (apdu: APDU) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout | null;
  } | null = null;

  private pendingRawSyncResWaiter: {
    resolve: (cemi: CEMIInstance) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  } | null = null;

  constructor(
    private readonly service: KNXService,
    destinationAddress: string,
    options: TransportConnectionOptions = {},
  ) {
    this.sourceAddress = options.sourceAddress ?? service.individualAddress ?? "0.0.0";
    this.destinationAddress = destinationAddress;
    this.ackTimeoutMs = options.ackTimeoutMs ?? 3000;
    this.responseTimeoutMs = options.responseTimeoutMs ?? 3000;
    this.connectionTimeoutMs = options.connectionTimeoutMs ?? 6000;
    this.maxRetries = options.maxRetries ?? 3;
    this.waitForDataCon = options.waitForDataCon ?? service.supportsDataConfirmation;
    this.dataConTimeoutMs = options.dataConTimeoutMs ?? 1000;
    this.connectRetries = Math.max(0, Math.trunc(options.connectRetries ?? 1));
    this.connectRetryDelayMs = Math.max(0, Math.trunc(options.connectRetryDelayMs ?? 150));
    this.dataSecure = options.dataSecure;
  }

  public get isConnected(): boolean {
    return this._isConnected && !this._remoteDisconnected;
  }

  public get remoteDisconnected(): boolean {
    return this._remoteDisconnected;
  }

  public get closeReason(): TransportCloseReason | null {
    return this._closeReason;
  }

  public get currentTxSequence(): number {
    return this.txSequence;
  }

  public get currentRxSequence(): number {
    return this.rxSequence;
  }

  /**
   * Opens the Transport Layer connection by sending `T_Connect` (`03_03_04` §5.4.3 Style 3 / `03_05_02` §3.2.1).
   *
   * When supported by the link-layer service (`KNXTunneling` / `KNXUSBConnection`), waits for `L_Data.con`:
   * - `IAK = OK` (`E19`) transitions to `OPEN_IDLE`.
   * - `IAK = NOT OK` (`E20`) aborts immediately with `TransportConnectionError("L2_NACK")`.
   * - Immediate remote `T_Disconnect` (`E00`/`E01`) retries `T_Connect` up to `connectRetries` times per `03_05_02` §3.2.1.
   */
  public async connect(): Promise<void> {
    if (this._isConnected) return;
    this.hasRetriedInitialConnect = false;
    await this.performTConnect();

    if (this.dataSecure && (this.dataSecure.autoSync ?? true)) {
      await this.syncDataSecure();
    }
  }

  private async performTConnect(): Promise<void> {
    for (let attempt = 0; attempt <= this.connectRetries; attempt++) {
      this.clearTimers();
      this.clearPendingDataConWaiter();
      if (this.indicationHandler) {
        this.service.removeListener("indication", this.indicationHandler);
        this.indicationHandler = null;
      }

      this.txSequence = 0;
      this.rxSequence = 0;
      this._remoteDisconnected = false;
      this._closeReason = null;

      this.indicationHandler = (cemi: CEMIInstance) => this.onIndication(cemi);
      this.service.on("indication", this.indicationHandler);

      const connectCemi = buildTConnectReq(this.sourceAddress, this.destinationAddress);

      this._isConnected = true;
      this.resetConnectionTimer();

      const con = await this.sendWithOptionalDataCon(connectCemi, TPCIType.T_CONNECT_PDU, this.dataConTimeoutMs);

      if (con.negative) {
        this.clearTimers();
        if (this.indicationHandler) {
          this.service.removeListener("indication", this.indicationHandler);
          this.indicationHandler = null;
        }
        this._isConnected = false;
        this._closeReason = "l2_nack";
        throw new TransportConnectionError(
          "L2_NACK",
          this.destinationAddress,
          `T_Connect to ${this.destinationAddress} was not acknowledged at Layer 2 (L_Data.con IAK = NOT OK)`,
          { ackReceived: false, remoteDisconnected: false },
        );
      }

      if (this._remoteDisconnected || !this._isConnected) {
        if (attempt < this.connectRetries) {
          if (this.connectRetryDelayMs > 0) {
            await delayMs(this.connectRetryDelayMs);
          }
          continue;
        }
        throw this.createNotConnectedError();
      }

      this.resetConnectionTimer();
      return;
    }
  }

  private canRetryInitialConnect(): boolean {
    return (
      this._remoteDisconnected &&
      this.txSequence === 0 &&
      !this.hasRetriedInitialConnect &&
      this.connectRetries > 0 &&
      !this.dataSecure
    );
  }

  private clearPendingDataConWaiter(): void {
    if (this.pendingDataConWaiter) {
      const waiter = this.pendingDataConWaiter;
      this.pendingDataConWaiter = null;
      clearTimeout(waiter.timer);
      waiter.resolve({ confirmed: false, negative: false, timedOut: false });
    }
  }

  private async sendWithOptionalDataCon(
    cemi: CEMIInstance,
    expectedTpciRaw: number,
    timeoutMs: number,
  ): Promise<{ confirmed: boolean; negative: boolean; timedOut: boolean }> {
    if (!this.waitForDataCon) {
      await this.service.send(cemi);
      return { confirmed: false, negative: false, timedOut: false };
    }

    this.clearPendingDataConWaiter();
    const conPromise = new Promise<{ confirmed: boolean; negative: boolean; timedOut: boolean }>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pendingDataConWaiter?.timer === timer) {
          this.pendingDataConWaiter = null;
          resolve({ confirmed: false, negative: false, timedOut: true });
        }
      }, timeoutMs);
      this.pendingDataConWaiter = { expectedTpciRaw, resolve, timer };
    });

    try {
      await this.service.send(cemi);
    } catch (err) {
      this.clearPendingDataConWaiter();
      throw err;
    }

    return conPromise;
  }

  /**
   * Synchronizes 48-bit Data Security Sequence Numbers (`DM_SecureSync_RCl`, connected mode)
   * over this active Transport Layer connection.
   */
  public async syncDataSecure(): Promise<void> {
    if (!this.dataSecure) return;
    if (!this.isConnected) {
      throw this.createNotConnectedError();
    }

    await this.dataSecure.manager.syncSequenceNumber(this.service, this.destinationAddress, {
      commMode: "connected",
      toolAccess: this.dataSecure.toolAccess ?? true,
      key: this.dataSecure.key,
      sourceAddress: this.sourceAddress,
      timeoutMs: Math.max(this.responseTimeoutMs, 6000),
      connectedChannel: {
        txSequence: this.txSequence,
        sendNumbered: async (secureAsdu: Buffer) => {
          const seq = this.txSequence;
          const tpci = new TPCI(TPCIType.T_DATA_CONNECTED_PDU);
          tpci.sequenceNumber = seq & 0x0f;
          const apdu = new APDU(
            new TPCI(tpci.getValue() as TPCIType),
            new APCI(APCIEnum.A_DataSecure_Protocol_Data_Unit),
            secureAsdu,
            false,
          );
          const reqCemi = new CEMI.DataLinkLayerCEMI["L_Data.req"](
            null,
            new ControlField(0x30), // Extended Frame, System priority
            new ExtendedControlField(0x60),
            this.sourceAddress,
            this.destinationAddress,
            new TPDU(tpci, apdu, secureAsdu),
          );
          await this.sendWithAckRetry(reqCemi, seq);
          this.txSequence = (this.txSequence + 1) & 0x0f;
        },
        waitResponse: (timeoutMs: number) =>
          new Promise<CEMIInstance>((resolve, reject) => {
            const timer = setTimeout(() => {
              if (this.pendingRawSyncResWaiter) {
                this.pendingRawSyncResWaiter = null;
                reject(
                  new TransportConnectionError(
                    "SYNC_TIMEOUT",
                    this.destinationAddress,
                    `Timeout waiting for connected S-A_Sync_Res from ${this.destinationAddress}`,
                    { ackReceived: true },
                  ),
                );
              }
            }, timeoutMs);
            this.pendingRawSyncResWaiter = { resolve, reject, timer };
          }),
      },
    });
  }

  /**
   * Sends a numbered T_Data_Connected request, waits for T_ACK (repeating up to 3 times on timeout/T_NAK),
   * awaits the matching T_Data_Connected response, acknowledges it with T_ACK, and returns the response APDU.
   */
  public async request(
    apciRequest: APCIEnum | number,
    data: Buffer,
    isShort: boolean,
    expectedResponseApci: APCIEnum | number | (APCIEnum | number)[],
  ): Promise<APDU> {
    if (!this.isConnected) {
      if (this.canRetryInitialConnect()) {
        this.hasRetriedInitialConnect = true;
        if (this.connectRetryDelayMs > 0) {
          await delayMs(this.connectRetryDelayMs);
        }
        await this.performTConnect();
      } else {
        throw this.createNotConnectedError();
      }
    }

    const seq = this.txSequence;
    const plainReqCemi = buildConnectedLDataReq(
      this.sourceAddress,
      this.destinationAddress,
      seq,
      apciRequest,
      data,
      isShort,
    );
    const reqCemi = this.dataSecure
      ? this.dataSecure.manager.wrapCemi(plainReqCemi, {
          key: this.dataSecure.key,
          toolAccess: this.dataSecure.toolAccess ?? true,
          confidentiality: this.dataSecure.confidentiality ?? true,
          sourceAddress: this.sourceAddress,
        })
      : plainReqCemi;

    const expectedArray = Array.isArray(expectedResponseApci) ? expectedResponseApci : [expectedResponseApci];

    // Register the response waiter BEFORE sending so we never miss a fast response arriving right after T_ACK.
    // Start the responseTimeoutMs timer only AFTER T_ACK arrives so it fires before the 6 s inactivity timer.
    let responseSettled = false;
    let waiterRef!: NonNullable<TransportConnection["pendingResponseWaiter"]>;

    const responsePromise = new Promise<APDU>((resolve, reject) => {
      waiterRef = {
        expectedApci: expectedArray,
        ackReceived: false,
        timer: null,
        resolve: (apdu: APDU) => {
          responseSettled = true;
          resolve(apdu);
        },
        reject: (err: Error) => {
          responseSettled = true;
          reject(err);
        },
      };
      this.pendingResponseWaiter = waiterRef;
    });
    // Prevent unhandled rejection if ACK fails first
    responsePromise.catch(() => {});

    try {
      await this.sendWithAckRetry(reqCemi, seq);
      this.txSequence = (this.txSequence + 1) & 0x0f;
      waiterRef.ackReceived = true;

      if (!responseSettled && this.pendingResponseWaiter === waiterRef) {
        waiterRef.timer = setTimeout(() => {
          if (this.pendingResponseWaiter === waiterRef) {
            this.pendingResponseWaiter = null;
            waiterRef.reject(
              new TransportConnectionError(
                "RESPONSE_TIMEOUT",
                this.destinationAddress,
                `Timeout waiting for response from ${this.destinationAddress}`,
                { ackReceived: true },
              ),
            );
          }
        }, this.responseTimeoutMs);
      }

      return await responsePromise;
    } catch (err) {
      if (this.pendingResponseWaiter === waiterRef) {
        if (waiterRef.timer) clearTimeout(waiterRef.timer);
        this.pendingResponseWaiter = null;
      }
      // Recover once from a Style 1 Event E00 crossing-frame T_Disconnect arriving right as seq=0 went out
      if (
        seq === 0 &&
        err instanceof TransportConnectionError &&
        err.code === "REMOTE_DISCONNECT" &&
        !err.ackReceived &&
        this.canRetryInitialConnect()
      ) {
        this.hasRetriedInitialConnect = true;
        if (this.connectRetryDelayMs > 0) {
          await delayMs(this.connectRetryDelayMs);
        }
        await this.performTConnect();
        return this.request(apciRequest, data, isShort, expectedResponseApci);
      }
      throw err;
    }
  }

  /**
   * Sends a numbered T_Data_Connected request that is acknowledged at the Transport Layer (`T_ACK`)
   * without an Application Layer response (e.g. `A_Memory_Write`, `A_MemoryBit_Write`, `A_UserMemory_Write`
   * when Verify Mode is inactive, or `A_FilterTable_Open`).
   */
  public async sendConnectedUnconfirmed(
    apciRequest: APCIEnum | number,
    data: Buffer,
    isShort: boolean = false,
  ): Promise<void> {
    if (!this.isConnected) {
      if (this.canRetryInitialConnect()) {
        this.hasRetriedInitialConnect = true;
        if (this.connectRetryDelayMs > 0) {
          await delayMs(this.connectRetryDelayMs);
        }
        await this.performTConnect();
      } else {
        throw this.createNotConnectedError();
      }
    }

    const seq = this.txSequence;
    const plainReqCemi = buildConnectedLDataReq(
      this.sourceAddress,
      this.destinationAddress,
      seq,
      apciRequest,
      data,
      isShort,
    );
    const reqCemi = this.dataSecure
      ? this.dataSecure.manager.wrapCemi(plainReqCemi, {
          key: this.dataSecure.key,
          toolAccess: this.dataSecure.toolAccess ?? true,
          confidentiality: this.dataSecure.confidentiality ?? true,
          sourceAddress: this.sourceAddress,
        })
      : plainReqCemi;

    try {
      await this.sendWithAckRetry(reqCemi, seq);
      this.txSequence = (this.txSequence + 1) & 0x0f;
    } catch (err) {
      if (
        seq === 0 &&
        err instanceof TransportConnectionError &&
        err.code === "REMOTE_DISCONNECT" &&
        !err.ackReceived &&
        this.canRetryInitialConnect()
      ) {
        this.hasRetriedInitialConnect = true;
        if (this.connectRetryDelayMs > 0) {
          await delayMs(this.connectRetryDelayMs);
        }
        await this.performTConnect();
        return this.sendConnectedUnconfirmed(apciRequest, data, isShort);
      }
      throw err;
    }
  }

  /**
   * Sends an unconfirmed connected telegram (such as Basic A_Restart at the end of NM_IndividualAddress_Write)
   * and aborts the local Transport Layer connection state per 03_05_02 §2.3 step 4 / §3.7.3.
   */
  public async sendRestartAndAbort(cemi: CEMIInstance): Promise<void> {
    if (!this.isConnected) {
      throw this.createNotConnectedError();
    }
    const outCemi = this.dataSecure
      ? this.dataSecure.manager.wrapCemi(cemi, {
          key: this.dataSecure.key,
          toolAccess: this.dataSecure.toolAccess ?? true,
          confidentiality: this.dataSecure.confidentiality ?? true,
          sourceAddress: this.sourceAddress,
        })
      : cemi;
    await this.service.send(outCemi);
    await this.disconnect(false, "local_close");
  }

  /**
   * Closes the Transport Layer connection. When `sendDisconnectPdu` is true (default), transmits `T_Disconnect`
   * and (when supported by the link-layer service) awaits its `L_Data.con` (`03_03_04` §5.5.1.7 `A14` → `E21`)
   * so the remote device has transitioned to `CLOSED` before any follow-up session opens.
   */
  public async disconnect(
    sendDisconnectPdu: boolean = true,
    reason: TransportCloseReason = "local_close",
  ): Promise<void> {
    this.clearTimers();
    this.clearPendingDataConWaiter();

    const wasConnected = this._isConnected;
    this._isConnected = false;
    if (this._closeReason === null) {
      this._closeReason = this._remoteDisconnected ? "remote_disconnect" : reason;
    }

    const closeCode: TransportErrorCode =
      this._closeReason === "remote_disconnect"
        ? "REMOTE_DISCONNECT"
        : this._closeReason === "inactivity_timeout"
          ? "INACTIVITY_TIMEOUT"
          : this._closeReason === "l2_nack"
            ? "L2_NACK"
            : "LOCAL_DISCONNECT";

    const closeLabel =
      closeCode === "REMOTE_DISCONNECT"
        ? `Remote device ${this.destinationAddress} sent T_Disconnect`
        : closeCode === "INACTIVITY_TIMEOUT"
          ? `Transport connection to ${this.destinationAddress} closed due to inactivity timeout`
          : `Transport connection to ${this.destinationAddress} closed`;

    if (this.pendingAckWaiter) {
      const waiter = this.pendingAckWaiter;
      this.pendingAckWaiter = null;
      waiter.reject(
        new TransportConnectionError(
          closeCode,
          this.destinationAddress,
          `${closeLabel} while waiting for T_ACK`,
          { remoteDisconnected: this._remoteDisconnected, ackReceived: false },
        ),
      );
    }
    if (this.pendingResponseWaiter) {
      const waiter = this.pendingResponseWaiter;
      if (waiter.timer) clearTimeout(waiter.timer);
      this.pendingResponseWaiter = null;
      waiter.reject(
        new TransportConnectionError(
          closeCode,
          this.destinationAddress,
          `${closeLabel} while waiting for response`,
          {
            remoteDisconnected: this._remoteDisconnected,
            ackReceived: waiter.ackReceived,
          },
        ),
      );
    }
    if (this.pendingRawSyncResWaiter) {
      const waiter = this.pendingRawSyncResWaiter;
      clearTimeout(waiter.timer);
      this.pendingRawSyncResWaiter = null;
      waiter.reject(
        new TransportConnectionError(
          closeCode,
          this.destinationAddress,
          `${closeLabel} while waiting for S-A_Sync_Res`,
          { remoteDisconnected: this._remoteDisconnected, ackReceived: false },
        ),
      );
    }

    try {
      if (wasConnected && sendDisconnectPdu && !this._remoteDisconnected) {
        const discCemi = buildTDisconnectReq(this.sourceAddress, this.destinationAddress);
        await this.sendWithOptionalDataCon(discCemi, TPCIType.T_DISCONNECT_PDU, Math.min(this.dataConTimeoutMs, 500));
      }
    } finally {
      this.clearPendingDataConWaiter();
      if (this.indicationHandler) {
        this.service.removeListener("indication", this.indicationHandler);
        this.indicationHandler = null;
      }
    }
  }

  private createNotConnectedError(): TransportConnectionError {
    if (this._remoteDisconnected || this._closeReason === "remote_disconnect") {
      return new TransportConnectionError(
        "REMOTE_DISCONNECT",
        this.destinationAddress,
        `TransportConnection to ${this.destinationAddress} was closed by remote T_Disconnect`,
        { remoteDisconnected: true },
      );
    }
    return new TransportConnectionError(
      "NOT_CONNECTED",
      this.destinationAddress,
      `TransportConnection to ${this.destinationAddress} is not connected`,
    );
  }

  private async sendWithAckRetry(reqCemi: CEMIInstance, seq: number): Promise<void> {
    let repCount = 0;
    while (repCount <= this.maxRetries) {
      this.resetConnectionTimer();
      const ackPromise = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          if (this.pendingAckWaiter) {
            this.pendingAckWaiter = null;
            reject(
              new TransportConnectionError(
                "T_ACK_TIMEOUT",
                this.destinationAddress,
                `T_ACK timeout for seq ${seq}`,
                { ackReceived: false },
              ),
            );
          }
        }, this.ackTimeoutMs);

        this.pendingAckWaiter = {
          expectedSeq: seq,
          resolve: () => {
            clearTimeout(timer);
            resolve();
          },
          reject: (err: Error) => {
            clearTimeout(timer);
            reject(err);
          },
        };
      });

      await this.service.send(reqCemi);

      try {
        await ackPromise;
        return;
      } catch (err: any) {
        if (this._remoteDisconnected || !this._isConnected) {
          throw err;
        }
        repCount++;
        if (repCount > this.maxRetries) {
          await this.disconnect(true, "ack_retries_exhausted");
          const code: TransportErrorCode =
            err instanceof TransportConnectionError && err.code === "T_NAK" ? "T_NAK" : "T_ACK_TIMEOUT";
          throw new TransportConnectionError(
            code,
            this.destinationAddress,
            `Transport Layer T_Data_Connected failed after ${this.maxRetries} retries to ${this.destinationAddress}: ${err?.message ?? err}`,
            { cause: err, ackReceived: false },
          );
        }
      }
    }
  }

  private onIndication(cemi: CEMIInstance): void {
    if (!("TPDU" in cemi)) return;

    // Handle Link-Layer L_Data.con (0x2E) for T_Connect (E19/E20), T_ACK (E23), and T_Disconnect (E21)
    if (cemi.messageCode === MESSAGE_CODE_FIELD["L_Data.con"].CEMI.value) {
      if (
        this.pendingDataConWaiter &&
        cemi.controlField2?.addressType === AddressType.INDIVIDUAL &&
        cemi.destinationAddress === this.destinationAddress
      ) {
        const tpciRaw = cemi.TPDU?.tpci?.getValue();
        if (tpciRaw === this.pendingDataConWaiter.expectedTpciRaw) {
          const waiter = this.pendingDataConWaiter;
          this.pendingDataConWaiter = null;
          clearTimeout(waiter.timer);
          waiter.resolve({
            confirmed: true,
            negative: Boolean(cemi.controlField1?.confirm),
            timedOut: false,
          });
        }
      }
      return;
    }

    if (!this._isConnected) return;
    if (cemi.messageCode !== MESSAGE_CODE_FIELD["L_Data.ind"].CEMI.value) return;
    if (cemi.sourceAddress !== this.destinationAddress) return;
    if (cemi.controlField2?.addressType !== AddressType.INDIVIDUAL) return;
    if (this.sourceAddress !== "0.0.0" && cemi.destinationAddress && cemi.destinationAddress !== this.sourceAddress) {
      return;
    }
    const tpdu = cemi.TPDU;
    if (!tpdu || !tpdu.tpci) return;

    this.resetConnectionTimer();
    const tpci = tpdu.tpci;

    if (tpci.dataControlFlag) {
      const raw = tpci.getValue();
      if (raw === TPCIType.T_DISCONNECT_PDU) {
        this._remoteDisconnected = true;
        this.clearPendingDataConWaiter();
        void this.disconnect(false, "remote_disconnect");
        return;
      }
      const ctrlType = raw & 0xc3;
      const seq = tpci.sequenceNumber;
      if (ctrlType === TPCIType.T_ACK_PDU) {
        if (this.pendingAckWaiter && this.pendingAckWaiter.expectedSeq === seq) {
          if (this.pendingResponseWaiter) {
            this.pendingResponseWaiter.ackReceived = true;
          }
          const waiter = this.pendingAckWaiter;
          this.pendingAckWaiter = null;
          waiter.resolve();
        }
        return;
      }
      if (ctrlType === TPCIType.T_NAK_PDU) {
        if (this.pendingAckWaiter && this.pendingAckWaiter.expectedSeq === seq) {
          const waiter = this.pendingAckWaiter;
          this.pendingAckWaiter = null;
          waiter.reject(
            new TransportConnectionError(
              "T_NAK",
              this.destinationAddress,
              `Received T_NAK for seq ${seq}`,
              { ackReceived: false },
            ),
          );
        }
        return;
      }
      return;
    }

    // Numbered Data PDU (T_Data_Connected)
    if (!tpci.numberedFlag) return;
    const rxSeq = tpci.sequenceNumber;

    if (rxSeq === this.rxSequence) {
      this.rxSequence = (this.rxSequence + 1) & 0x0f;
      const ackCemi = buildTAckReq(this.sourceAddress, this.destinationAddress, rxSeq);
      const ackTpciRaw = (TPCIType.T_ACK_PDU & 0xc3) | ((rxSeq & 0x0f) << 2);

      let apdu: APDU | null = tpdu.apdu;
      let matchedSyncWaiter: NonNullable<TransportConnection["pendingRawSyncResWaiter"]> | null = null;
      let matchedResponseWaiter: NonNullable<TransportConnection["pendingResponseWaiter"]> | null = null;

      // Handle connected KNX Data Secure frames if service.dataSecure did not already unwrap them
      if (apdu && apdu.apci.value === APCI_DATA_SECURE) {
        const hdr = parseSecureAsduHeader(apdu.data);
        if (hdr.valid && hdr.service === SecureAlService.S_A_SYNC_RES) {
          if (this.pendingRawSyncResWaiter) {
            matchedSyncWaiter = this.pendingRawSyncResWaiter;
            clearTimeout(matchedSyncWaiter.timer);
            this.pendingRawSyncResWaiter = null;
          }
          apdu = null;
        } else if (this.dataSecure) {
          const explicitKey =
            this.dataSecure.key !== undefined
              ? Buffer.isBuffer(this.dataSecure.key)
                ? this.dataSecure.key
                : Buffer.from(this.dataSecure.key.replace(/^0x/i, "").replace(/[\s:-]/g, ""), "hex")
              : undefined;
          const unwrapped = this.dataSecure.manager.unwrapCemi(cemi, { key: explicitKey });
          if (!unwrapped.plainCemi || !("TPDU" in unwrapped.plainCemi)) {
            // 03_03_07 §5.5.5.2 Error handling 1: failed security check does NOT close TL connection
            apdu = null;
          } else {
            apdu = unwrapped.plainCemi.TPDU.apdu;
          }
        } else {
          apdu = null;
        }
      }

      // Detach matching waiter synchronously BEFORE awaiting T_ACK's L_Data.con so a remote
      // T_Disconnect arriving immediately after the response cannot reject an already-received reply.
      if (!matchedSyncWaiter && this.pendingResponseWaiter && apdu) {
        const expected = this.pendingResponseWaiter.expectedApci;
        const rawApci = apdu.apci.value;
        const baseFourBitApci = APCIEnum[rawApci] === undefined ? rawApci & 0x03c0 : rawApci;
        if (expected.includes(rawApci) || expected.includes(baseFourBitApci)) {
          matchedResponseWaiter = this.pendingResponseWaiter;
          if (matchedResponseWaiter.timer) clearTimeout(matchedResponseWaiter.timer);
          this.pendingResponseWaiter = null;
        }
      }

      const deliver = () => {
        if (matchedSyncWaiter) {
          matchedSyncWaiter.resolve(cemi);
        } else if (matchedResponseWaiter && apdu) {
          matchedResponseWaiter.resolve(apdu);
        }
      };

      if (this.waitForDataCon) {
        // 03_03_04 §5.5.2.1 (A2 -> E23) & 03_08_04 §2.1: await L_Data.con of T_ACK before resolving
        // so the caller's next T_Data_Connected or T_Disconnect does not collide with T_ACK in the gateway TX buffer.
        void this.sendWithOptionalDataCon(ackCemi, ackTpciRaw, Math.min(this.dataConTimeoutMs, 500))
          .catch(() => undefined)
          .finally(deliver);
      } else {
        void this.service.send(ackCemi).catch(() => {});
        deliver();
      }
    } else if (rxSeq === ((this.rxSequence - 1 + 16) & 0x0f)) {
      // Duplicate T_Data_Connected from remote -> re-send T_ACK without reprocessing (03_03_04 §5.4)
      const ackCemi = buildTAckReq(this.sourceAddress, this.destinationAddress, rxSeq);
      void this.service.send(ackCemi).catch(() => {});
    }
  }

  private resetConnectionTimer(): void {
    if (this.connectionTimer) {
      clearTimeout(this.connectionTimer);
    }
    this.connectionTimer = setTimeout(() => {
      this.connectionTimer = null;
      if (this._isConnected) {
        void this.disconnect(true, "inactivity_timeout");
      }
    }, this.connectionTimeoutMs);
  }

  private clearTimers(): void {
    if (this.connectionTimer) {
      clearTimeout(this.connectionTimer);
      this.connectionTimer = null;
    }
  }
}
