import dgram from "dgram";
import net from "node:net";
import crypto from "node:crypto";
import { KNXService } from "./KNXService";
import { KNXnetIPHeader } from "../core/KNXnetIPHeader";
import {
  KNXnetIPServiceType,
  KNXMedium,
  HostProtocolCode,
  KNXnetIPErrorCodes,
  ConnectionType,
  AllowedSupportedServiceFamilies,
  DescriptionType,
  InterfaceFeatureId,
  KNXLayer,
  KNXTimeoutConstants,
  SRPType,
  TunnellingFeatureReturnCode,
} from "../core/enum/KNXnetIPEnum";
import { CEMI, CEMIInstance } from "../core/CEMI";
import {
  RoutingBusy,
  RoutingLostMessage,
  HPAI,
  DIB,
  DeviceInformationDIB,
  SupportedServicesDIB,
  SecuredServiceFamiliesDIB,
  ExtendedDeviceInformationDIB,
  IPConfigDIB,
  IPCurrentConfigDIB,
  KNXAddressesDIB,
  TunnellingInfoDIB,
  CRI,
  CRD,
  SRP,
  StatusTunnelingSlot,
} from "../core/KNXnetIPStructures";
import { ExtendedControlField } from "../core/ControlFieldExtended";
import { KNXHelper } from "../utils/KNXHelper";
import { KNXDiscoveredDevice, KNXnetIPServerOptions } from "../@types/interfaces/connection";
import { discoverKnxDevices } from "./KNXDiscovery";
import { getNetworkInfo } from "../utils/localIp";
import os from "node:os";
import { DeviceDescriptorType0 } from "../core/resources/DeviceDescriptorType";
import { TunnelConnection, TunnelTransportTarget } from "./TunnelConnection";
import { InvalidKnxAddressException } from "../errors/InvalidKnxAddresExeption";
import { GroupAddressCache } from "../core/cache/GroupAddressCache";
import { FSM } from "./FSM";
import { SecureRoutingTimer } from "./SecureRoutingTimer";
import { KnxKeyring } from "../security/KnxKeyring";
import { TcpFrameReader } from "./TcpFrameReader";
import { ServerSecureSession, ServerSecureSessionState } from "./ServerSecureSession";
import { SecureWrapper, SessionRequest } from "../core/KNXnetIPSecureStructures";
import { deriveDeviceAuthenticationCode, deriveUserPasswordKey } from "../security/KnxSecureKeys";

/**
 * States for the KNXnetIPServer Finite State Machine.
 */
export enum KNXServerState {
  STOPPED = "STOPPED",
  STARTING = "STARTING",
  RUNNING = "RUNNING",
  RECONNECTING = "RECONNECTING",
  FAULTED = "FAULTED",
}

/**
 * Events triggering transitions in the KNXnetIPServer FSM.
 */
export enum KNXServerEvent {
  START = "START",
  STOP = "STOP",
  RUNNING = "RUNNING",
  CONNECTION_LOST = "CONNECTION_LOST",
  RETRY = "RETRY",
  FAIL_FATAL = "FAIL_FATAL",
  ERROR = "ERROR",
}

interface TcpClientContext {
  id: string;
  socket: net.Socket;
  remoteAddress: string;
  remotePort: number;
  frameReader: TcpFrameReader;
  sessions: Map<number, ServerSecureSession>;
  idleTimer: NodeJS.Timeout | null;
  closed: boolean;
}

interface CachedIpv4Interface {
  address: string;
  netmask: string;
  addressInt: number;
  netmaskInt: number;
  networkInt: number;
}

function parseIpv4ToInt(ip: string): number {
  const len = ip.length;
  if (len < 7 || len > 15) return -1;
  let octets = 0;
  let val = 0;
  let digits = 0;
  let acc = 0;
  for (let i = 0; i < len; i++) {
    const c = ip.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      val = val * 10 + (c - 48);
      digits++;
      if (digits > 3 || val > 255) return -1;
    } else if (c === 46) {
      if (digits === 0 || octets >= 3) return -1;
      acc = (acc << 8) | val;
      octets++;
      val = 0;
      digits = 0;
    } else {
      return -1;
    }
  }
  if (octets !== 3 || digits === 0) return -1;
  return ((acc << 8) | val) >>> 0;
}

interface RequestContext {
  transport: "udp" | "tcp";
  remoteAddress: string;
  remotePort: number;
  rinfo?: dgram.RemoteInfo;
  tcpContext?: TcpClientContext;
  secureSession?: ServerSecureSession;
  secureUserId?: number;
}

/**
 * Implements a KNXnet/IP Server (Gateway) that supports Routing and Tunneling protocols
 * over UDP and TCP, including KNXnet/IP Secure (Multicast Routing & Unicast TCP Sessions).
 * This class handles device discovery (Search/Description), manages multiple concurrent
 * tunneling connections, and bridges communication between IP multicast (Routing) and
 * point-to-point (Tunneling) clients. It includes implementation for flow control
 * (RoutingBusy), rate limiting, and echo cancellation.
 */
export class KNXnetIPServer extends KNXService<KNXnetIPServerOptions> {
  private fsm: FSM<KNXServerState, KNXServerEvent>;
  private isRoutingBusy: boolean = false;
  private routingBusyTimer: NodeJS.Timeout | null = null;
  private msgQueue: Buffer[] = [];
  private msgQueueHead: number = 0;
  private isProcessingQueue: boolean = false;
  private lastSentTime: number = 0;

  private busyCounter: number = 0; // N for random wait time calculation
  private lastBusyTime: number = 0;

  // [MEJORA] Almacenamos la IA en formato entero para el filtro anti-eco rápido
  private serverIAInt: number;
  private readonly serverMacBuffer: Buffer;
  private cachedInterfaces: CachedIpv4Interface[] = [];
  private cachedInterfacesAtMs: number = 0;
  private cachedDefaultNetInfo: { address: string; netmask: string } | null = null;

  private _tunnelConnections = new Map<number, TunnelConnection>();

  private tcpServer: net.Server | null = null;
  private tcpClients = new Map<string, TcpClientContext>();
  private tcpClientCounter: number = 0;
  private _udpPort: number = 0;
  private _tcpPort: number = 0;
  private readonly tcpEnabled: boolean;
  private readonly tcpIdleTimeoutMs: number;
  private readonly allowPlainTcp: boolean;

  private readonly userPasswordHashes = new Map<number, Buffer>();
  private deviceAuthenticationCode: Buffer | null = null;
  private readonly sessionAuthTimeoutMs: number;
  private readonly sessionTimeoutMs: number;

  private readonly MAX_QUEUE_SIZE = 100;
  private readonly BUSY_THRESHOLD = 15;
  private readonly HEARTBEAT_TIMEOUT = KNXTimeoutConstants.CONNECTION_ALIVE_TIME * 1000;
  private readonly RETRANSMIT_TIMEOUT = KNXTimeoutConstants.TUNNELING_REQUEST_TIMEOUT * 1000;
  private MAX_PENDING_REQUESTS_PER_CLIENT = 100; // [MEJORA] Límite de ráfagas
  private ignoreACKTimeout: boolean;
  private maxTunnelConnections: number;
  private clientAddrsStartInt: number;
  private secureRoutingTimer: SecureRoutingTimer | null = null;
  private reconnectAttempts: number = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private lastError: Error | null = null;

  constructor(options: KNXnetIPServerOptions) {
    super(options);
    this._transport = "UDP";

    // Initialize FSM
    this.fsm = new FSM<KNXServerState, KNXServerEvent>(
      KNXServerState.STOPPED,
      {
        [KNXServerState.STOPPED]: {
          [KNXServerEvent.START]: KNXServerState.STARTING,
        },
        [KNXServerState.STARTING]: {
          [KNXServerEvent.RUNNING]: KNXServerState.RUNNING,
          [KNXServerEvent.CONNECTION_LOST]: KNXServerState.RECONNECTING,
          [KNXServerEvent.ERROR]: KNXServerState.FAULTED,
          [KNXServerEvent.STOP]: KNXServerState.STOPPED,
        },
        [KNXServerState.RUNNING]: {
          [KNXServerEvent.CONNECTION_LOST]: KNXServerState.RECONNECTING,
          [KNXServerEvent.ERROR]: KNXServerState.FAULTED,
          [KNXServerEvent.STOP]: KNXServerState.STOPPED,
        },
        [KNXServerState.RECONNECTING]: {
          [KNXServerEvent.RUNNING]: KNXServerState.RUNNING,
          [KNXServerEvent.RETRY]: KNXServerState.RECONNECTING,
          [KNXServerEvent.FAIL_FATAL]: KNXServerState.FAULTED,
          [KNXServerEvent.ERROR]: KNXServerState.FAULTED,
          [KNXServerEvent.STOP]: KNXServerState.STOPPED,
        },
        [KNXServerState.FAULTED]: {
          [KNXServerEvent.START]: KNXServerState.STARTING,
          [KNXServerEvent.STOP]: KNXServerState.STOPPED,
        },
      },
      (newState, oldState) => this.handleStateChange(newState, oldState),
    );

    // Set defaults for discovery if not provided
    const routingOptions = this.options;
    const netInfo = getNetworkInfo();
    this.options.ip = options.ip || "224.0.23.12";
    this.options.port = options.port ?? 3671;
    this.options.localIp = options.localIp || netInfo.address;
    this.tcpEnabled = options.tcp ?? true;
    this.tcpIdleTimeoutMs = options.tcpIdleTimeoutMs ?? 10000;
    this.allowPlainTcp = options.allowPlainTcp ?? true;
    this.sessionAuthTimeoutMs = options.secure?.sessionAuthenticationTimeoutMs ?? 10000;
    this.sessionTimeoutMs = options.secure?.sessionTimeoutMs ?? 60000;
    routingOptions.individualAddress = options.individualAddress || "15.15.0";
    this.individualAddress = routingOptions.individualAddress;
    if (!KNXHelper.isValidIndividualAddress(routingOptions.individualAddress)) {
      throw new InvalidKnxAddressException(`This ${routingOptions.individualAddress} is not individual address`);
    }

    // Setup options for clients who do not comply with the rules
    this.ignoreACKTimeout = options.ignoreACKTimeout ?? false;

    // Setup Logger
    this.logger = this.logger.child({ module: this.constructor.name });

    // Serial must be deterministic and unique per instance (MAC + Port), similar to knxd
    if (!options.serialNumber) {
      // eslint-disable-next-line no-useless-escape
      const macBuf = Buffer.from(netInfo.mac.replace(/[:\-]/g, ""), "hex");
      const port = this.options.port;
      const serial = Buffer.from(macBuf);
      serial[0] ^= (port >> 8) & 0xff;
      serial[1] ^= port & 0xff;
      routingOptions.serialNumber = serial;
    } else {
      routingOptions.serialNumber = options.serialNumber;
    }

    routingOptions.friendlyName = options.friendlyName || "KNX.ts";
    routingOptions.macAddress = options.macAddress || netInfo.mac;
    this.serverMacBuffer = Buffer.from((routingOptions.macAddress ?? "").replace(/[:-]/g, ""), "hex");
    routingOptions.routingDelay = options.routingDelay ?? 20;
    if (routingOptions.MAX_PENDING_REQUESTS_PER_CLIENT)
      this.MAX_PENDING_REQUESTS_PER_CLIENT = routingOptions.MAX_PENDING_REQUESTS_PER_CLIENT;

    this.logger.info(`Initialized on ${this.options.localIp}:${this.options.port}`);
    this.logger.info(`Serial Number: ${routingOptions.serialNumber.toString("hex").toUpperCase()}`);

    const serverIA = KNXHelper.GetAddress(routingOptions.individualAddress, ".").readUInt16BE();
    this.serverIAInt = serverIA;

    if (options.clientAddrs) {
      const parts = options.clientAddrs.split(":");
      if (parts.length === 2) {
        this.clientAddrsStartInt = KNXHelper.GetAddress(parts[0], ".").readUInt16BE();
        this.maxTunnelConnections = parseInt(parts[1], 10);
      } else {
        this.maxTunnelConnections = 15;
        this.clientAddrsStartInt = serverIA + 1;
      }
    } else {
      this.maxTunnelConnections = 15;
      this.clientAddrsStartInt = serverIA + 1;
    }

    if (options.secure) {
      let backboneKey = options.secure.backboneKey;
      let latencyMs = options.secure.multicastLatencyToleranceMs;
      let keyring: KnxKeyring | null = null;
      if (options.secure.keyringFile) {
        keyring = KnxKeyring.fromSource(options.secure.keyringFile, options.secure.keyringPassword ?? "");
        const bb = keyring.getBackbone();
        if (!backboneKey && bb?.decryptedKey) {
          backboneKey = bb.decryptedKey;
        }
        if (latencyMs === undefined && bb?.latency !== undefined) {
          latencyMs = bb.latency;
        }
      }

      this.initUnicastSecurityCredentials(keyring);

      if (backboneKey) {
        this.secureRoutingTimer = new SecureRoutingTimer({
          backboneKey,
          serialNumber: options.secure.serialNumber ?? routingOptions.serialNumber,
          latencyToleranceMs: latencyMs,
          onSendTimerNotify: (notifyFrame) => {
            if (this.socket) {
              (this.socket as dgram.Socket).send(notifyFrame, this.routingSendPort, this.options.ip!, (err) => {
                if (err) this.emit("error", err);
              });
            }
          },
        });
      }
    }
  }

  private resolveKey16(input: string | Buffer, type: "user" | "device"): Buffer {
    if (Buffer.isBuffer(input)) {
      if (input.length !== 16) {
        throw new Error(`Invalid pre-derived ${type} key length: ${input.length} (expected 16)`);
      }
      return Buffer.from(input);
    }
    return type === "user" ? deriveUserPasswordKey(input) : deriveDeviceAuthenticationCode(input);
  }

  private initUnicastSecurityCredentials(keyring: KnxKeyring | null): void {
    const sec = this.options.secure;
    if (!sec) return;

    if (keyring) {
      const targetIa = sec.tunnelInterfaceAddress;
      for (const [, iface] of keyring.getInterfaces()) {
        if (targetIa && iface.individualAddress !== targetIa) continue;
        if (iface.userId !== undefined && iface.decryptedPassword) {
          this.userPasswordHashes.set(iface.userId, this.resolveKey16(iface.decryptedPassword, "user"));
        }
        if (!this.deviceAuthenticationCode && iface.decryptedAuthentication) {
          this.deviceAuthenticationCode = this.resolveKey16(iface.decryptedAuthentication, "device");
        }
      }
    }

    if (sec.users) {
      const entries =
        sec.users instanceof Map
          ? Array.from(sec.users.entries())
          : Object.entries(sec.users).map(([k, v]) => [Number(k), v] as const);
      for (const [uid, pwd] of entries) {
        if (uid >= 1 && uid <= 0x7f) {
          this.userPasswordHashes.set(uid, this.resolveKey16(pwd, "user"));
        }
      }
    }

    if (sec.userPassword !== undefined) {
      const uid = sec.userId ?? 2;
      this.userPasswordHashes.set(uid, this.resolveKey16(sec.userPassword, "user"));
    }

    if (sec.deviceAuthenticationPassword !== undefined) {
      this.deviceAuthenticationCode = this.resolveKey16(sec.deviceAuthenticationPassword, "device");
    }

    if (this.userPasswordHashes.size > 0 && !this.deviceAuthenticationCode) {
      this.deviceAuthenticationCode = Buffer.alloc(16, 0);
    }
  }

  private get hasUnicastSecurity(): boolean {
    return this.userPasswordHashes.size > 0;
  }

  /**
   * Returns the active TCP listening port (or UDP port if TCP is disabled).
   */
  public get listeningPort(): number {
    return this._tcpPort || this._udpPort || (this.options.port ?? 3671);
  }

  /**
   * Returns the bound TCP port, or 0 if TCP listener is not running.
   */
  public get tcpListeningPort(): number {
    return this._tcpPort;
  }

  /**
   * Returns the bound UDP port, or 0 if UDP socket is not bound.
   */
  public get udpListeningPort(): number {
    return this._udpPort;
  }

  /**
   * Returns the current FSM state as a string.
   */
  public get connectionState(): string {
    return this.fsm.state;
  }

  async connect(): Promise<void> {
    if (this.fsm.state === KNXServerState.RUNNING) {
      return;
    }

    return new Promise<void>((resolve, reject) => {
      const onRunning = () => {
        this.removeListener("error", onError);
        resolve();
      };
      const onError = (err: Error) => {
        this.removeListener("connected", onRunning);
        reject(err);
      };
      this.once("connected", onRunning);
      this.once("error", onError);

      if (this.fsm.state !== KNXServerState.RECONNECTING && this.fsm.state !== KNXServerState.STARTING) {
        this.fsm.transition(KNXServerEvent.START);
      }
    });
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private isMulticastIp(ip?: string): boolean {
    if (!ip) return false;
    const parts = ip.split(".");
    if (parts.length !== 4) return false;
    const first = Number(parts[0]);
    return Number.isInteger(first) && first >= 224 && first <= 239;
  }

  private handleRecoverableOrFatalError(error: Error): void {
    this.lastError = error;
    if (this.options.autoReconnect === true) {
      if (this.fsm.state === KNXServerState.RECONNECTING) {
        this.fsm.transition(KNXServerEvent.RETRY);
      } else {
        this.fsm.transition(KNXServerEvent.CONNECTION_LOST);
      }
      return;
    }
    this.fsm.transition(KNXServerEvent.ERROR);
    this.emit("error", error);
  }

  private scheduleReconnection(): void {
    this.clearReconnectTimer();
    const configuredMax = this.options.maxReconnectAttempts ?? 10;
    const unlimited = configuredMax <= 0 || !Number.isFinite(configuredMax);
    const delay = this.options.reconnectDelay ?? 5000;

    if (!unlimited && this.reconnectAttempts >= configuredMax) {
      this.fsm.transition(KNXServerEvent.FAIL_FATAL);
      const suffix = this.lastError ? `: ${this.lastError.message}` : "";
      this.emit(
        "error",
        new Error(`KNXnet/IP Server faulted: Max reconnection attempts (${configuredMax}) exceeded${suffix}`),
      );
      return;
    }

    this.reconnectAttempts++;
    const attemptLabel = unlimited ? `#${this.reconnectAttempts}` : `#${this.reconnectAttempts}/${configuredMax}`;
    this.logger.warn(`FSM Reconnection: scheduling KNXnet/IP Server restart ${attemptLabel} in ${delay}ms...`);
    this.emit("reconnecting", {
      attempt: this.reconnectAttempts,
      maxAttempts: unlimited ? Infinity : configuredMax,
      delay,
      error: this.lastError,
    });

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.fsm.state !== KNXServerState.RECONNECTING) return;
      void this.performConnect();
    }, delay);
  }

  private refreshCachedInterfaces(): void {
    const interfaces = os.networkInterfaces();
    const list: CachedIpv4Interface[] = [];
    for (const name of Object.keys(interfaces)) {
      const entries = interfaces[name];
      if (!entries) continue;
      for (let i = 0; i < entries.length; i++) {
        const netIf = entries[i];
        if (netIf.family === "IPv4" && !netIf.internal) {
          const addressInt = parseIpv4ToInt(netIf.address);
          const netmaskInt = parseIpv4ToInt(netIf.netmask);
          if (addressInt >= 0 && netmaskInt >= 0) {
            list.push({
              address: netIf.address,
              netmask: netIf.netmask,
              addressInt,
              netmaskInt,
              networkInt: (addressInt & netmaskInt) >>> 0,
            });
          }
        }
      }
    }
    this.cachedInterfaces = list;
    this.cachedDefaultNetInfo = getNetworkInfo();
    this.cachedInterfacesAtMs = Date.now();
  }

  private getCachedInterfaces(): CachedIpv4Interface[] {
    if (this.cachedInterfaces.length === 0 || Date.now() - this.cachedInterfacesAtMs > 60000) {
      this.refreshCachedInterfaces();
    }
    return this.cachedInterfaces;
  }

  private async performConnect(): Promise<void> {
    if (this.socket || this.tcpServer) {
      return;
    }

    this.refreshCachedInterfaces();
    this.socket = dgram.createSocket({ type: "udp4", reuseAddr: true });

    this.socket.on("message", (msg, rinfo) => {
      this.handleMessage(msg, rinfo);
    });

    try {
      await new Promise<void>((resolve, reject) => {
        const socket = this.socket as dgram.Socket;
        const onBindError = (err: Error) => {
          reject(err);
        };
        socket.once("error", onBindError);
        socket.bind(this.options.port ?? 3671, () => {
          socket.removeListener("error", onBindError);
          socket.on("error", (err) => {
            if (this.fsm.state === KNXServerState.STOPPED || this.fsm.state === KNXServerState.FAULTED) return;
            this.handleRecoverableOrFatalError(err instanceof Error ? err : new Error(String(err)));
          });
          try {
            this._udpPort = socket.address().port;
            socket.setBroadcast(true);
            socket.setMulticastTTL(128);
            socket.setMulticastLoopback(true);

            if (this.isMulticastIp(this.options.ip)) {
              const interfaces = os.networkInterfaces();
              const joinedInterfaces = new Set<string>();
              const useAllInterfaces = this.options.useAllInterfaces ?? true;

              if (this.options.localIp && this.options.localIp !== "0.0.0.0" && this.options.ip) {
                try {
                  socket.addMembership(this.options.ip, this.options.localIp);
                  socket.setMulticastInterface(this.options.localIp);
                  joinedInterfaces.add(this.options.localIp);
                  this.logger.info(`Joined multicast on primary interface (${this.options.ip})`);
                } catch (e) {
                  this.logger.debug(`Failed to join multicast on primary interface ${this.options.localIp}`, e);
                }
              }

              if (useAllInterfaces) {
                for (const name of Object.keys(interfaces)) {
                  for (const iface of interfaces[name]!) {
                    if (iface.family === "IPv4" && !iface.internal) {
                      if (!joinedInterfaces.has(iface.address)) {
                        try {
                          socket.addMembership(this.options.ip as string, iface.address);
                          joinedInterfaces.add(iface.address);
                          this.logger.info(`Joined multicast on interface ${name} (${iface.address})`);
                          // eslint-disable-next-line @typescript-eslint/no-unused-vars
                        } catch (err) {
                          // Ignora interfaces virtuales que no soportan IGMP
                        }
                      }
                    }
                  }
                }
              } else {
                this.logger.info("Multi-homing disabled. Only primary interface used for multicast.");
              }
            }
            resolve();
          } catch (err) {
            reject(err);
          }
        });
      });

      if (this.tcpEnabled) {
        await this.startTcpServer();
      }

      if (this.fsm.state === KNXServerState.STOPPED) {
        this.closeServer();
        return;
      }

      if (this.secureRoutingTimer) {
        this.secureRoutingTimer.start(true);
      }

      this.lastError = null;
      this.fsm.transition(KNXServerEvent.RUNNING);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.closeServer();
      if (this.fsm.state === KNXServerState.STOPPED) {
        return;
      }
      this.handleRecoverableOrFatalError(error);
    }
  }

  private async startTcpServer(): Promise<void> {
    const desiredPort = this.options.tcpPort ?? (this._udpPort || this.options.port || 3671);
    const bindHost = this.options.tcpHost ?? "0.0.0.0";

    const server = net.createServer((socket) => {
      this.handleTcpConnection(socket);
    });
    this.tcpServer = server;

    await new Promise<void>((resolve, reject) => {
      const onListenError = (err: Error) => {
        server.removeListener("listening", onListening);
        reject(err);
      };
      const onListening = () => {
        server.removeListener("error", onListenError);
        server.on("error", (err) => {
          this.logger.error(`TCP server error: ${err.message}`);
          if (this.fsm.state === KNXServerState.STOPPED || this.fsm.state === KNXServerState.FAULTED) return;
          this.handleRecoverableOrFatalError(err instanceof Error ? err : new Error(String(err)));
        });
        const addr = server.address();
        this._tcpPort = typeof addr === "object" && addr ? addr.port : desiredPort;
        this.logger.info(`TCP server listening on ${bindHost}:${this._tcpPort}`);
        resolve();
      };
      server.once("error", onListenError);
      server.once("listening", onListening);
      server.listen(desiredPort, bindHost);
    });
  }

  disconnect(): void {
    this.clearReconnectTimer();
    this.fsm.transition(KNXServerEvent.STOP);
  }

  private closeServer(): void {
    if (this.secureRoutingTimer) {
      this.secureRoutingTimer.stop();
    }
    for (const ctx of Array.from(this.tcpClients.values())) {
      this.cleanupTcpContext(ctx);
    }
    this.tcpClients.clear();

    if (this.tcpServer) {
      const tcpSrv = this.tcpServer;
      this.tcpServer = null;
      try {
        tcpSrv.removeAllListeners();
        tcpSrv.on("error", () => {});
        tcpSrv.close();
      } catch {
        /* Ignore */
      }
    }
    this._tcpPort = 0;

    if (this.socket) {
      const sock = this.socket as dgram.Socket;
      this.socket = null;
      try {
        sock.removeAllListeners();
        sock.on("error", () => {});
        sock.close();
      } catch {
        /* Ignore */
      }
    }
    this._udpPort = 0;
    this.clearTimers();
  }

  private async handleStateChange(newState: KNXServerState, oldState: KNXServerState): Promise<void> {
    this.logger.info(`FSM: State transition from ${oldState} to ${newState}`);

    switch (newState) {
      case KNXServerState.STARTING:
        this.reconnectAttempts = 0;
        this.clearReconnectTimer();
        await this.performConnect();
        break;

      case KNXServerState.RUNNING:
        this.reconnectAttempts = 0;
        this.clearReconnectTimer();
        this.emit("connected");
        break;

      case KNXServerState.RECONNECTING:
        this.closeServer();
        if (oldState === KNXServerState.RUNNING) {
          this.emit("disconnected");
        }
        this.scheduleReconnection();
        break;

      case KNXServerState.STOPPED:
      case KNXServerState.FAULTED:
        this.clearReconnectTimer();
        this.reconnectAttempts = 0;
        this.closeServer();
        this.emit("disconnected");
        break;
    }
  }

  /**
   * Discovers KNXnet/IP devices on the network by sending SEARCH_REQUEST and SEARCH_REQUEST_EXTENDED
   * multicasts to 224.0.23.12:3671. Returns an array of discovered devices with their properties.
   *
   * @param timeout Wait time in milliseconds for responses
   * @param useExtended Whether to send SEARCH_REQUEST_EXTENDED alongside SEARCH_REQUEST
   * @returns Promise resolving to an array of discovered devices
   */
  public static async discover(
    ipLocal: string = "",
    ipMulticast: string = "224.0.23.12",
    port: number = 3671,
    timeout: number = 3000,
    useExtended: boolean = true,
  ): Promise<KNXDiscoveredDevice[]> {
    return discoverKnxDevices({
      ipLocal,
      ipMulticast,
      port,
      timeout,
      useExtended,
    });
  }

  // [MEJORA] Validación estricta Route Back (NAT Traversal) según Especificación 8.6.2.2
  private resolveRouteBack(hpai: HPAI, rinfo: dgram.RemoteInfo): boolean {
    const isIpZero = hpai.ipAddress === "0.0.0.0";
    const isPortZero = hpai.port === 0;

    if (isIpZero && isPortZero) {
      // Modo "Route Back" válido
      hpai.ipAddress = rinfo.address;
      hpai.port = rinfo.port;
      return true;
    } else if (isIpZero || isPortZero) {
      // Si solo UNO de los dos es 0, es un HPAI INVÁLIDO según la spec.
      return false;
    }
    // Es un HPAI estándar, se queda tal cual
    return true;
  }

  private clearTimers() {
    if (this.routingBusyTimer) clearTimeout(this.routingBusyTimer);
    this.routingBusyTimer = null;

    for (const conn of this._tunnelConnections.values()) {
      conn.close();
    }
    this._tunnelConnections.clear();
  }

  private handleTcpConnection(socket: net.Socket): void {
    socket.setNoDelay(true);
    const id = `tcp-${++this.tcpClientCounter}`;
    const rawAddr = socket.remoteAddress || "0.0.0.0";
    const remoteAddress = rawAddr.startsWith("::ffff:") ? rawAddr.slice(7) : rawAddr;
    const remotePort = socket.remotePort || 0;

    const ctx: TcpClientContext = {
      id,
      socket,
      remoteAddress,
      remotePort,
      frameReader: new TcpFrameReader(),
      sessions: new Map<number, ServerSecureSession>(),
      idleTimer: null,
      closed: false,
    };
    this.tcpClients.set(id, ctx);
    this.logger.debug(`Accepted TCP connection ${id} from ${remoteAddress}:${remotePort}`);
    this.refreshTcpIdleTimer(ctx);

    socket.on("data", (chunk: Buffer | string) => {
      if (ctx.closed) return;
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      let frames: Buffer[];
      try {
        frames = ctx.frameReader.push(buf);
      } catch (err: any) {
        this.logger.warn(`Closing TCP connection ${id} due to invalid frame stream: ${err?.message ?? err}`);
        this.cleanupTcpContext(ctx);
        return;
      }

      for (const frame of frames) {
        if (ctx.closed) break;
        try {
          this.handleTcpFrame(ctx, frame);
        } catch (err: any) {
          this.logger.error(`Error handling TCP frame on ${id}: ${err?.message ?? err}`);
          this.emit("error", err);
        }
      }
      this.refreshTcpIdleTimer(ctx);
    });

    socket.on("end", () => {
      // 03_08_02 §8.4.3.5: half-closed TCP connection shall be terminated and inner channels discarded
      this.logger.debug(`TCP client ${id} initiated half-close (FIN)`);
      this.cleanupTcpContext(ctx);
    });

    socket.on("close", () => {
      this.cleanupTcpContext(ctx);
    });

    socket.on("error", (err) => {
      this.logger.debug(`TCP socket ${id} error: ${err.message}`);
      this.cleanupTcpContext(ctx);
    });
  }

  private hasActiveTcpWork(ctx: TcpClientContext): boolean {
    if (ctx.sessions.size > 0) return true;
    for (const conn of this._tunnelConnections.values()) {
      if (conn.tcpConnectionId === ctx.id) return true;
    }
    return false;
  }

  private refreshTcpIdleTimer(ctx?: TcpClientContext): void {
    if (!ctx) return;
    if (ctx.idleTimer) {
      clearTimeout(ctx.idleTimer);
      ctx.idleTimer = null;
    }
    if (ctx.closed || this.hasActiveTcpWork(ctx) || this.tcpIdleTimeoutMs <= 0) {
      return;
    }
    ctx.idleTimer = setTimeout(() => {
      ctx.idleTimer = null;
      if (!ctx.closed && !this.hasActiveTcpWork(ctx)) {
        this.logger.debug(`Closing idle TCP connection ${ctx.id} after ${this.tcpIdleTimeoutMs} ms`);
        this.cleanupTcpContext(ctx);
      }
    }, this.tcpIdleTimeoutMs);
  }

  private cleanupTcpContext(ctx: TcpClientContext): void {
    if (ctx.closed) return;
    ctx.closed = true;

    if (ctx.idleTimer) {
      clearTimeout(ctx.idleTimer);
      ctx.idleTimer = null;
    }

    for (const session of Array.from(ctx.sessions.values())) {
      session.forceClose();
    }
    ctx.sessions.clear();

    // Close any remaining plain TCP channels bound to this socket without DISCONNECT_REQUEST
    for (const [cid, conn] of Array.from(this._tunnelConnections.entries())) {
      if (conn.tcpConnectionId === ctx.id) {
        this.closeConnection(cid, false);
      }
    }

    ctx.frameReader.reset();
    this.tcpClients.delete(ctx.id);
    if (!ctx.socket.destroyed) {
      ctx.socket.destroy();
    }
  }

  private closeChannelsForSession(tcpConnectionId: string, sessionId: number): void {
    for (const [cid, conn] of Array.from(this._tunnelConnections.entries())) {
      if (conn.tcpConnectionId === tcpConnectionId && conn.secureSessionId === sessionId) {
        this.closeConnection(cid, false);
      }
    }
  }

  private allocateSecureSessionId(ctx: TcpClientContext): number | null {
    for (let attempt = 0; attempt < 16; attempt++) {
      const candidate = crypto.randomInt(1, 0x10000);
      if (!ctx.sessions.has(candidate)) {
        return candidate;
      }
    }
    for (let id = 1; id <= 0xffff; id++) {
      if (!ctx.sessions.has(id)) {
        return id;
      }
    }
    return null;
  }

  private sendToContext(ctx: RequestContext, buf: Buffer, targetHPAI?: HPAI): void {
    if (ctx.transport === "tcp") {
      const tcpCtx = ctx.tcpContext;
      if (!tcpCtx || tcpCtx.closed || tcpCtx.socket.destroyed) return;
      if (ctx.secureSession) {
        if (ctx.secureSession.state !== ServerSecureSessionState.AUTHENTICATED) return;
        try {
          tcpCtx.socket.write(ctx.secureSession.wrap(buf));
        } catch (err: any) {
          this.logger.debug(`Failed writing wrapped frame on ${tcpCtx.id}: ${err?.message ?? err}`);
        }
      } else {
        tcpCtx.socket.write(buf);
      }
      return;
    }

    if (!this.socket) return;
    const port = targetHPAI ? targetHPAI.port : ctx.remotePort;
    const addr = targetHPAI ? targetHPAI.ipAddress : ctx.remoteAddress;
    if (port > 0 && addr !== "" && addr !== "0.0.0.0") {
      (this.socket as dgram.Socket).send(buf, port, addr);
    }
  }

  private handleTcpFrame(ctx: TcpClientContext, frame: Buffer): void {
    const packed = KNXnetIPHeader.validateAndRead(frame, 0);
    const serviceType = (packed >>> 16) as KNXnetIPServiceType;

    if (serviceType === KNXnetIPServiceType.SESSION_REQUEST) {
      if (!this.hasUnicastSecurity) {
        this.logger.debug(`Ignoring SESSION_REQUEST on ${ctx.id}: server has no unicast security credentials`);
        return;
      }
      let req: SessionRequest;
      try {
        req = SessionRequest.fromBuffer(frame, true);
      } catch (err: any) {
        this.logger.warn(`Discarding invalid SESSION_REQUEST on ${ctx.id}: ${err?.message ?? err}`);
        return;
      }

      const sessionId = this.allocateSecureSessionId(ctx);
      if (sessionId === null) {
        this.logger.warn(`Discarding SESSION_REQUEST on ${ctx.id}: no free session IDs`);
        return;
      }

      const session = new ServerSecureSession({
        sessionId,
        serverSerial: this.options.serialNumber!,
        deviceAuthenticationCode: this.deviceAuthenticationCode ?? Buffer.alloc(16, 0),
        userPasswordHashes: this.userPasswordHashes,
        authenticationTimeoutMs: this.sessionAuthTimeoutMs,
        sessionTimeoutMs: this.sessionTimeoutMs,
        onSend: (outFrame) => {
          if (!ctx.closed && !ctx.socket.destroyed) {
            ctx.socket.write(outFrame);
          }
        },
        onCloseChannels: (sid) => this.closeChannelsForSession(ctx.id, sid),
        onDeallocate: (sid) => {
          ctx.sessions.delete(sid);
          this.refreshTcpIdleTimer(ctx);
        },
        parentLogger: this.logger,
      });

      ctx.sessions.set(sessionId, session);
      this.refreshTcpIdleTimer(ctx);

      const responseFrame = session.start(req.clientPublicKey);
      if (!ctx.closed && !ctx.socket.destroyed) {
        ctx.socket.write(responseFrame);
      }
      return;
    }

    if (serviceType === KNXnetIPServiceType.SECURE_WRAPPER) {
      if (!this.hasUnicastSecurity) return;

      let wrapperInfo: ReturnType<typeof SecureWrapper.parseHeaderView>;
      try {
        wrapperInfo = SecureWrapper.parseHeaderView(frame);
      } catch (err: any) {
        this.logger.warn(`Discarding malformed SECURE_WRAPPER on ${ctx.id}: ${err?.message ?? err}`);
        return;
      }
      if (wrapperInfo.sessionId === 0) return;

      const session = ctx.sessions.get(wrapperInfo.sessionId);
      if (!session) {
        this.logger.debug(`Ignoring SECURE_WRAPPER for unknown session 0x${wrapperInfo.sessionId.toString(16)}`);
        return;
      }

      const authResult = session.handleWrappedFrame(frame, wrapperInfo);
      if (!authResult) return;

      const reqCtx: RequestContext = {
        transport: "tcp",
        remoteAddress: ctx.remoteAddress,
        remotePort: ctx.remotePort,
        tcpContext: ctx,
        secureSession: session,
        secureUserId: authResult.userId,
      };

      this.dispatchUnicastFrame(authResult.innerFrame, reqCtx, authResult.serviceType);
      return;
    }

    // Plaintext KNXnet/IP frame on TCP: discovery & self-description are always permitted
    if (
      !this.allowPlainTcp &&
      serviceType !== KNXnetIPServiceType.DESCRIPTION_REQUEST &&
      serviceType !== KNXnetIPServiceType.SEARCH_REQUEST_EXTENDED
    ) {
      if (serviceType === KNXnetIPServiceType.CONNECT_REQUEST) {
        const errResp = Buffer.alloc(8);
        KNXnetIPHeader.writeTo(errResp, 0, KNXnetIPServiceType.CONNECT_RESPONSE, 8);
        errResp[6] = 0x00;
        errResp[7] = KNXnetIPErrorCodes.E_AUTHORISATION_ERROR;
        if (!ctx.closed && !ctx.socket.destroyed) {
          ctx.socket.write(errResp);
        }
      } else {
        this.logger.debug(`Ignoring plaintext service 0x${serviceType.toString(16)} on ${ctx.id} (allowPlainTcp=false)`);
      }
      return;
    }

    const reqCtx: RequestContext = {
      transport: "tcp",
      remoteAddress: ctx.remoteAddress,
      remotePort: ctx.remotePort,
      tcpContext: ctx,
    };
    this.dispatchUnicastFrame(frame, reqCtx, serviceType);
  }

  private static extractSrcIAInt(cemiBuffer: Buffer): number {
    if (cemiBuffer.length < 6) return -1;
    const msgCode = cemiBuffer[0];
    if (msgCode !== 0x11 && msgCode !== 0x29 && msgCode !== 0x2e && msgCode !== 0x13 && msgCode !== 0x25) {
      return -1;
    }
    const addInfoLen = cemiBuffer[1];
    const srcOffset = 4 + addInfoLen;
    if (cemiBuffer.length < srcOffset + 2) return -1;
    return cemiBuffer.readUInt16BE(srcOffset);
  }

  private forwardToTunnels(cemiBuffer: Buffer, srcIAInt: number): void {
    if (this._tunnelConnections.size === 0) return;
    let busmonBody: Buffer | null = null;
    for (const conn of this._tunnelConnections.values()) {
      // Echo cancellation: Don't forward back to the client that originated this message
      if (srcIAInt === conn.knxAddress) {
        continue;
      }

      if (conn.knxLayer === KNXLayer.BUSMONITOR_LAYER) {
        if (!busmonBody) busmonBody = this.convertDataIndToBusmonInd(cemiBuffer);
        conn.enqueue(busmonBody, KNXnetIPServiceType.TUNNELLING_REQUEST);
      } else {
        // Link Layer or Raw Layer
        conn.enqueue(cemiBuffer, KNXnetIPServiceType.TUNNELLING_REQUEST);
      }
    }
  }

  /**
   * Send a CEMI message or buffer CEMI to the bus.
   * @param data The CEMI message or buffer to send.
   */
  async send(data: Buffer | CEMIInstance): Promise<void> {
    let plainCemi: CEMIInstance | undefined = undefined;
    if (Buffer.isBuffer(data)) {
      try {
        plainCemi = CEMI.fromBuffer(data);
      } catch {
        /* empty */
      }
    } else {
      plainCemi = data;
    }

    const wireData = this.prepareOutgoingCemi(data);
    let cemiBuffer: Buffer;
    let cemi: CEMIInstance | undefined = undefined;
    if (Buffer.isBuffer(wireData)) {
      cemiBuffer = wireData;
      try {
        cemi = wireData === data && plainCemi ? plainCemi : CEMI.fromBuffer(wireData);
        if ("controlField2" in cemi) {
          const cf2 = cemi.controlField2 as ExtendedControlField;
          const hopCount = cf2.hopCount;
          if (hopCount === 0) return;
          if (hopCount < 7) {
            cf2.hopCount = hopCount - 1;
            const cf2Offset = 2 + (cemiBuffer.length > 1 ? cemiBuffer[1] : 0) + 1;
            if (cf2Offset < cemiBuffer.length) {
              cemiBuffer = Buffer.from(cemiBuffer);
              cemiBuffer[cf2Offset] = cf2.toNumber();
            }
          }
        }
      } catch (e: any) {
        this.logger.debug("Error parsing CEMI buffer" + e.message);
      }
    } else {
      cemi = wireData;
      if ("controlField2" in cemi) {
        const cf2 = cemi.controlField2 as ExtendedControlField;
        const hopCount = cf2.hopCount;
        if (hopCount === 0) return;
        if (hopCount < 7) cf2.hopCount = hopCount - 1;
      }
      cemiBuffer = wireData.toBuffer();
    }

    const eventCemi = plainCemi ?? cemi;
    if (eventCemi) {
      this.emit("send", eventCemi);
      if (!this.isCacheDelegated) {
        GroupAddressCache.getInstance().processCEMI(eventCemi);
      }
      if (!this.isEventsDelegated && "destinationAddress" in eventCemi) {
        this.emit(eventCemi.destinationAddress, eventCemi);
      }
    }

    if (cemi) {
      const srcIAInt = KNXnetIPServer.extractSrcIAInt(cemiBuffer);
      this.forwardToTunnels(cemiBuffer, srcIAInt);
    }

    await this.enqueuePacket(cemiBuffer);
  }

  /**
   * Send a raw CEMI buffer to the bus.
   * @param cemiBuffer The CEMI buffer to send.
   */
  async sendRaw(cemiBuffer: Buffer): Promise<void> {
    return this.sendRawInternal(cemiBuffer);
  }

  private async sendRawInternal(
    cemiBuffer: Buffer,
    parsedCemi?: CEMIInstance,
    trustedValid: boolean = false,
  ): Promise<void> {
    const needSendEvent = this.listenerCount("send") > 0;
    const needDestEvent = !this.isEventsDelegated;

    let cemi: CEMIInstance | undefined = parsedCemi;
    if (!cemi && (!trustedValid || needSendEvent || needDestEvent)) {
      try {
        cemi = CEMI.fromBuffer(cemiBuffer);
      } catch (e: any) {
        this.logger.debug("Error parsing CEMI buffer" + e.message);
      }
    } else if (cemi && (needSendEvent || needDestEvent) && cemiBuffer.length > 0 && cemi.messageCode !== cemiBuffer[0]) {
      try {
        cemi = CEMI.fromBuffer(cemiBuffer);
      } catch (e: any) {
        this.logger.debug("Error parsing CEMI buffer" + e.message);
      }
    }

    if (!trustedValid && !cemi) return;

    if (cemi) {
      if (needSendEvent) {
        this.emit("send", cemi);
      }
      if (needDestEvent && "destinationAddress" in cemi) {
        this.emit(cemi.destinationAddress, cemi);
      }
    }

    const srcIAInt = KNXnetIPServer.extractSrcIAInt(cemiBuffer);
    this.forwardToTunnels(cemiBuffer, srcIAInt);
    await this.enqueuePacket(cemiBuffer);
  }

  /**
   * Returns the current 48-bit Secure Routing multicast timer (`mc_timer`) in ms, or `null` if Secure Routing is not enabled.
   */
  public get secureRoutingTimerValue(): bigint | null {
    return this.secureRoutingTimer ? this.secureRoutingTimer.getTimerValue() : null;
  }

  /**
   * Immediately broadcasts a multicast `TIMER_NOTIFY` (0x0955) frame so peer Secure Routing nodes
   * with a higher `mc_timer` reply promptly with an update `TIMER_NOTIFY` (03_08_09 §2.2.2.3.2).
   */
  public sendTimerNotify(): void {
    if (!this.secureRoutingTimer || !this.socket || !this.options.ip) return;
    const frame = this.secureRoutingTimer.buildTimerNotifyFrame();
    (this.socket as dgram.Socket).send(frame, this.routingSendPort, this.options.ip, (err) => {
      if (err) this.emit("error", err);
    });
  }

  private async enqueuePacket(cemiBuffer: Buffer): Promise<void> {
    const queueLen = this.msgQueue.length - this.msgQueueHead;
    if (queueLen >= this.MAX_QUEUE_SIZE) {
      this.sendLostMessage(1);
      this.emit("queue_overflow");
      return;
    }

    // Per 03_08_05 §4.1, ROUTING_INDICATION carries L_Data.ind (0x29) / L_Raw.ind (0x2d), not L_Data.req (0x11)
    const totalLen = KNXnetIPHeader.HEADER_SIZE_10 + cemiBuffer.length;
    const packet = Buffer.alloc(totalLen);
    KNXnetIPHeader.writeTo(packet, 0, KNXnetIPServiceType.ROUTING_INDICATION, totalLen);
    cemiBuffer.copy(packet, 6);
    if (cemiBuffer.length > 0) {
      if (packet[6] === 0x11) packet[6] = 0x29;
      else if (packet[6] === 0x10) packet[6] = 0x2d;
    }

    this.msgQueue.push(packet);
    const newQueueLen = this.msgQueue.length - this.msgQueueHead;

    if (newQueueLen >= this.BUSY_THRESHOLD && !this.isRoutingBusy) {
      const routingOptions = this.options;
      const waitTime = (routingOptions.routingDelay ?? 20) * newQueueLen;
      this.sendRoutingBusy(Math.min(100, waitTime));
    }

    this.processQueue();
  }

  private get routingSendPort(): number {
    return this._udpPort || this.options.port || 3671;
  }

  private sendLostMessage(count: number): void {
    const lostMsg = new RoutingLostMessage(0, count);
    const msgBody = lostMsg.toBuffer();
    const totalLen = KNXnetIPHeader.HEADER_SIZE_10 + msgBody.length;
    const packet = Buffer.alloc(totalLen);
    KNXnetIPHeader.writeTo(packet, 0, KNXnetIPServiceType.ROUTING_LOST_MESSAGE, totalLen);
    msgBody.copy(packet, 6);
    const outPacket = this.secureRoutingTimer ? this.secureRoutingTimer.wrapMulticastFrame(packet) : packet;

    if (this.socket && this.routingSendPort > 0) {
      (this.socket as dgram.Socket).send(outPacket, this.routingSendPort, this.options.ip!, (err) => {
        if (err) this.emit("error", err);
      });
    }
  }

  private sendRoutingBusy(waitTime: number): void {
    const busyMsg = new RoutingBusy(0, waitTime, 0x0000);
    const msgBody = busyMsg.toBuffer();
    const totalLen = KNXnetIPHeader.HEADER_SIZE_10 + msgBody.length;
    const packet = Buffer.alloc(totalLen);
    KNXnetIPHeader.writeTo(packet, 0, KNXnetIPServiceType.ROUTING_BUSY, totalLen);
    msgBody.copy(packet, 6);
    const outPacket = this.secureRoutingTimer ? this.secureRoutingTimer.wrapMulticastFrame(packet) : packet;

    if (this.socket && this.routingSendPort > 0) {
      (this.socket as dgram.Socket).send(outPacket, this.routingSendPort, this.options.ip!, (err) => {
        if (err) this.emit("error", err);
      });
    }
  }

  private processQueue() {
    if (this.isProcessingQueue || this.isRoutingBusy || this.msgQueueHead >= this.msgQueue.length) return;

    this.isProcessingQueue = true;
    const routingOptions = this.options;
    const delay = routingOptions.routingDelay ?? 20;

    const executeSend = () => {
      if (!this.socket || this.isRoutingBusy) {
        this.isProcessingQueue = false;
        return;
      }

      const packet = this.msgQueueHead < this.msgQueue.length ? this.msgQueue[this.msgQueueHead++] : undefined;
      if (this.msgQueueHead > 32 && this.msgQueueHead * 2 >= this.msgQueue.length) {
        this.msgQueue = this.msgQueue.slice(this.msgQueueHead);
        this.msgQueueHead = 0;
      }
      if (packet) {
        const outPacket = this.secureRoutingTimer ? this.secureRoutingTimer.wrapMulticastFrame(packet) : packet;
        const startTime = Date.now();
        (this.socket as dgram.Socket).send(outPacket, this.routingSendPort, this.options.ip!, (err) => {
          if (err) this.emit("error", err);
          this.lastSentTime = Date.now();
          this.isProcessingQueue = false;
          if (this.msgQueueHead < this.msgQueue.length) {
            const elapsed = this.lastSentTime - startTime;
            const nextWait = Math.max(0, delay - elapsed);
            if (nextWait === 0) setImmediate(() => this.processQueue());
            else setTimeout(() => this.processQueue(), nextWait);
          }
        });
      } else {
        this.isProcessingQueue = false;
      }
    };

    const now = Date.now();
    const initialWait = Math.max(0, delay - (now - this.lastSentTime));
    if (initialWait === 0) executeSend();
    else setTimeout(executeSend, initialWait);
  }

  private handleMessage(msg: Buffer, rinfo: dgram.RemoteInfo, isFromSecureWrapper: boolean = false) {
    try {
      const packed = KNXnetIPHeader.validateAndRead(msg, 0);
      const serviceType = (packed >>> 16) as KNXnetIPServiceType;
      const body = msg.subarray(6);

      // Filtro Anti-Eco inicial por IP/Puerto
      if (
        !isFromSecureWrapper &&
        this._udpPort > 0 &&
        rinfo.address === this.options.localIp &&
        rinfo.port === this._udpPort
      )
        return;
      this.logger.debug(
        `Received message from ${rinfo.address}:${rinfo.port} with service type ${serviceType} => ${KNXnetIPServiceType[serviceType]}`,
      );
      switch (serviceType) {
        case KNXnetIPServiceType.TIMER_NOTIFY: {
          if (this.secureRoutingTimer && !isFromSecureWrapper) {
            try {
              const before = this.secureRoutingTimer.getTimerValue();
              const valid = this.secureRoutingTimer.handleTimerNotify(msg);
              const after = this.secureRoutingTimer.getTimerValue();
              this.logger.debug(`TIMER_NOTIFY from ${rinfo.address}: valid=${valid}, mc_timer ${before} -> ${after}`);
            } catch (err: any) {
              this.logger.debug(`Ignored invalid TIMER_NOTIFY from ${rinfo.address}: ${err?.message ?? err}`);
            }
          }
          break;
        }
        case KNXnetIPServiceType.SECURE_WRAPPER: {
          if (!this.secureRoutingTimer || isFromSecureWrapper) {
            return;
          }
          try {
            const inner = this.secureRoutingTimer.unwrapMulticastFrame(msg);
            if (inner) {
              this.handleMessage(inner, rinfo, true);
            } else {
              this.logger.debug(
                `Discarded outdated multicast SECURE_WRAPPER from ${rinfo.address} (local mc_timer=${this.secureRoutingTimer.getTimerValue()})`,
              );
            }
          } catch (err: any) {
            this.logger.debug(`Discarded multicast SECURE_WRAPPER from ${rinfo.address}: ${err?.message ?? err}`);
          }
          break;
        }
        case KNXnetIPServiceType.ROUTING_INDICATION: {
          if (this.secureRoutingTimer && !isFromSecureWrapper) {
            this.logger.debug(`Discarding plain ROUTING_INDICATION from ${rinfo.address} in secure routing mode`);
            return;
          }
          // [MEJORA] Filtro Anti-Eco Seguro leyendo la Individual Address (IA) origen del CEMI
          const srcIA = KNXnetIPServer.extractSrcIAInt(body);
          if (srcIA === this.serverIAInt) {
            return; // Es nuestro propio paquete Multicast reenviado por el router
          }
          if (this.listenerCount("raw_indication") > 0) {
            this.emit("raw_indication", body);
          }
          try {
            const needCemiParse =
              this.dataSecure !== null ||
              this.listenerCount("indication") > 0 ||
              !this.isCacheDelegated ||
              !this.isEventsDelegated;
            if (needCemiParse) {
              const rawCemi = CEMI.fromBuffer(body);
              const cemi = this.processIncomingCemi(rawCemi);
              if (cemi) {
                this.emit("indication", cemi);
                if (!this.isCacheDelegated) {
                  GroupAddressCache.getInstance().processCEMI(
                    cemi as InstanceType<(typeof CEMI)["DataLinkLayerCEMI"]["L_Data.ind"]>,
                  );
                }
                if (!this.isEventsDelegated && "destinationAddress" in cemi) {
                  this.emit(cemi.destinationAddress, cemi);
                }
              }
            }
            this.forwardToTunnels(body, srcIA);
          } catch (e) {
            this.logger.error(e);
          }
          break;
        }
        case KNXnetIPServiceType.ROUTING_BUSY:
          if (this.secureRoutingTimer && !isFromSecureWrapper) {
            this.logger.debug(`Discarding plain ROUTING_BUSY from ${rinfo.address} in secure routing mode`);
            return;
          }
          this.handleRoutingBusy(RoutingBusy.fromBuffer(body));
          break;
        case KNXnetIPServiceType.ROUTING_LOST_MESSAGE:
          if (this.secureRoutingTimer && !isFromSecureWrapper) {
            return;
          }
          this.emit("routing_lost_message", RoutingLostMessage.fromBuffer(body));
          break;
        case KNXnetIPServiceType.ROUTING_SYSTEM_BROADCAST:
          this.emit("routing_system_broadcast", body);
          break;
        default: {
          const ctx: RequestContext = {
            transport: "udp",
            remoteAddress: rinfo.address,
            remotePort: rinfo.port,
            rinfo,
          };
          this.dispatchUnicastFrame(msg, ctx, serviceType);
          break;
        }
      }
    } catch (e) {
      this.emit("error", e);
    }
  }

  private dispatchUnicastFrame(msg: Buffer, ctx: RequestContext, preParsedServiceType?: KNXnetIPServiceType): void {
    const serviceType =
      preParsedServiceType ?? ((KNXnetIPHeader.validateAndRead(msg, 0) >>> 16) as KNXnetIPServiceType);
    switch (serviceType) {
      case KNXnetIPServiceType.SEARCH_REQUEST:
        // 03_08_02 §7.6.1: SEARCH_REQUEST is only allowed over UDP
        if (ctx.transport === "udp" && ctx.rinfo) {
          this.handleSearchRequest(msg, ctx, false);
        }
        break;
      case KNXnetIPServiceType.SEARCH_REQUEST_EXTENDED:
        // 03_08_02 §7.6.3.1: SEARCH_REQUEST_EXTENDED is allowed over UDP or TCP
        this.handleSearchRequest(msg, ctx, true);
        break;
      case KNXnetIPServiceType.DESCRIPTION_REQUEST:
        this.handleDescriptionRequest(msg, ctx);
        break;
      case KNXnetIPServiceType.CONNECT_REQUEST:
        this.handleConnectRequest(msg, ctx);
        break;
      case KNXnetIPServiceType.CONNECTIONSTATE_REQUEST:
        this.handleConnectionStateRequest(msg, ctx);
        break;
      case KNXnetIPServiceType.DISCONNECT_REQUEST:
        this.handleDisconnectRequest(msg, ctx);
        break;
      case KNXnetIPServiceType.TUNNELLING_REQUEST:
        this.handleTunnelingRequest(msg, ctx);
        break;
      case KNXnetIPServiceType.TUNNELLING_ACK:
        this.handleTunnelingAck(msg, ctx);
        break;
      case KNXnetIPServiceType.DEVICE_CONFIGURATION_ACK:
        this.handleDeviceConfigAck(msg, ctx);
        break;
      case KNXnetIPServiceType.TUNNELLING_FEATURE_GET:
        this.handleTunnelingFeatureGet(msg, ctx);
        break;
      case KNXnetIPServiceType.TUNNELLING_FEATURE_SET:
        this.handleTunnelingFeatureSet(msg, ctx);
        break;
      case KNXnetIPServiceType.DEVICE_CONFIGURATION_REQUEST:
        this.handleDeviceConfigurationRequest(msg, ctx);
        break;
      default:
        this.logger.debug(
          `Unhandled unicast service 0x${serviceType.toString(16)} on ${ctx.transport} from ${ctx.remoteAddress}:${ctx.remotePort}`,
        );
    }
  }

  private validateHPAIForContext(hpai: HPAI, ctx: RequestContext): { valid: boolean; protocolError: boolean } {
    if (ctx.transport === "tcp") {
      if (hpai.protocol !== HostProtocolCode.IPV4_TCP) {
        return { valid: false, protocolError: true };
      }
      const isIpZero = hpai.ipAddress === "0.0.0.0";
      const isPortZero = hpai.port === 0;
      if (isIpZero !== isPortZero) {
        return { valid: false, protocolError: false };
      }
      return { valid: true, protocolError: false };
    }

    if (hpai.protocol !== HostProtocolCode.IPV4_UDP) {
      return { valid: false, protocolError: true };
    }
    const ok = this.resolveRouteBack(hpai, ctx.rinfo!);
    return { valid: ok, protocolError: false };
  }

  private isChannelOwnedByContext(conn: TunnelConnection, ctx: RequestContext): boolean {
    if (ctx.transport === "tcp") {
      if (!conn.isTcp || conn.tcpConnectionId !== ctx.tcpContext?.id) {
        return false;
      }
      const expectedSid = ctx.secureSession ? ctx.secureSession.sessionId : null;
      return conn.secureSessionId === expectedSid;
    }
    return !conn.isTcp;
  }

  private getLocalIpForContext(ctx: RequestContext): string {
    if (ctx.transport === "tcp" && ctx.tcpContext) {
      const local = ctx.tcpContext.socket.localAddress;
      if (local) {
        return local.startsWith("::ffff:") ? local.slice(7) : local;
      }
    }
    return this.getHPAI(ctx.rinfo).ipAddress;
  }

  private handleTunnelingAck(msg: Buffer, ctx: RequestContext) {
    // 03_08_04 §2.6.2: On TCP, received TUNNELLING_ACK frames shall be ignored
    if (ctx.transport === "tcp") return;

    const channelId = msg.readUInt8(7);
    const seq = msg.readUInt8(8);
    const status = msg.readUInt8(9);
    this.logger.debug(`Received Tunnelling ACK for channel ${channelId}, seq ${seq}, status ${status}`);
    const conn = this._tunnelConnections.get(channelId);
    if (conn && this.isChannelOwnedByContext(conn, ctx)) {
      conn.handleAck(seq, status);
    }
  }

  private parseAndMatchSearchSrps(msg: Buffer): { matched: boolean; requestedDibs?: number[] } {
    let offset = KNXnetIPHeader.HEADER_SIZE_10 + 8;
    let requestedDibs: number[] | undefined;

    while (offset < msg.length) {
      if (offset + 2 > msg.length) {
        return { matched: false };
      }
      const len = msg.readUInt8(offset);
      if (len < 2 || offset + len > msg.length) {
        return { matched: false };
      }
      const srp = SRP.fromBuffer(msg.subarray(offset, offset + len));
      offset += len;

      switch (srp.type) {
        case SRPType.SELECT_BY_PROGRAMMING_MODE:
          // DeviceInformationDIB currently always reports deviceStatus = 0 (not in programming mode)
          return { matched: false };

        case SRPType.SELECT_BY_MAC_ADDRESS: {
          if (srp.data.length !== 6) return { matched: false };
          if (this.serverMacBuffer.length !== 6 || !srp.data.equals(this.serverMacBuffer)) {
            return { matched: false };
          }
          break;
        }

        case SRPType.SELECT_BY_SERVICE: {
          if (srp.data.length !== 2) return { matched: false };
          const familyId = srp.data.readUInt8(0);
          const minVersion = srp.data.readUInt8(1);
          const supported = this.getSupportedServiceFamilies(true).find((s) => s.family === familyId);
          if (!supported || supported.version < minVersion) {
            return { matched: false };
          }
          break;
        }

        case SRPType.REQUEST_DIBS:
          if (!requestedDibs) requestedDibs = [];
          for (let i = 0; i < srp.data.length; i++) {
            const dibType = srp.data.readUInt8(i);
            if (dibType !== 0x00 && !requestedDibs.includes(dibType)) {
              requestedDibs.push(dibType);
            }
          }
          break;

        default:
          // 03_08_02 §7.6.3.3.1: Unknown SRP with M bit set -> do not respond; otherwise ignore
          if (srp.isMandatory) {
            return { matched: false };
          }
          break;
      }
    }

    return { matched: true, requestedDibs };
  }

  private handleSearchRequest(msg: Buffer, ctx: RequestContext, isExtended: boolean) {
    if (msg.length < KNXnetIPHeader.HEADER_SIZE_10 + 8) return;
    const clientHPAI = HPAI.fromBuffer(msg.subarray(6));

    // 03_08_02 §7.6.1 / §7.6.3.1: Validate host protocol and Route Back HPAI
    const check = this.validateHPAIForContext(clientHPAI, ctx);
    if (!check.valid) return;

    let requestedDibs: number[] | undefined;
    if (isExtended) {
      const srpEval = this.parseAndMatchSearchSrps(msg);
      if (!srpEval.matched) return;
      requestedDibs = srpEval.requestedDibs;
    }

    const responseType = isExtended
      ? KNXnetIPServiceType.SEARCH_RESPONSE_EXTENDED
      : KNXnetIPServiceType.SEARCH_RESPONSE;

    // 03_08_02 §7.6.2 / §7.6.4.1: Always announce the UDP control endpoint HPAI
    const localIp = this.getLocalIpForContext(ctx);
    const udpPort = this._udpPort || (this.socket ? (this.socket as dgram.Socket).address().port : 0);
    const serverHPAI = new HPAI(HostProtocolCode.IPV4_UDP, localIp, udpPort);

    this.logger.debug(
      `Responding to ${isExtended ? "extended " : ""}search on ${ctx.transport} from ${clientHPAI.ipAddress}:${clientHPAI.port} with ${localIp}:${udpPort}`,
    );

    const dibs = this.getIdentificationDIBs(responseType, localIp, requestedDibs, !!ctx.secureSession);
    const body = Buffer.concat([serverHPAI.toBuffer(), ...dibs.map((d) => d.toBuffer())]);
    const totalLen = KNXnetIPHeader.HEADER_SIZE_10 + body.length;
    const response = Buffer.alloc(totalLen);
    KNXnetIPHeader.writeTo(response, 0, responseType, totalLen);
    body.copy(response, 6);

    this.sendToContext(ctx, response, clientHPAI);
  }

  private handleDescriptionRequest(msg: Buffer, ctx: RequestContext) {
    const clientHPAI = HPAI.fromBuffer(msg.subarray(6));
    const check = this.validateHPAIForContext(clientHPAI, ctx);
    if (!check.valid) return;

    const localIp = this.getLocalIpForContext(ctx);
    const dibs = this.getIdentificationDIBs(
      KNXnetIPServiceType.DESCRIPTION_RESPONSE,
      localIp,
      undefined,
      !!ctx.secureSession,
    );
    const body = Buffer.concat(dibs.map((d) => d.toBuffer()));
    const totalLen = KNXnetIPHeader.HEADER_SIZE_10 + body.length;
    const response = Buffer.alloc(totalLen);
    KNXnetIPHeader.writeTo(response, 0, KNXnetIPServiceType.DESCRIPTION_RESPONSE, totalLen);
    body.copy(response, 6);

    this.logger.debug(
      `Responding to description request on ${ctx.transport} from ${ctx.remoteAddress}:${ctx.remotePort}`,
    );

    // 03_08_02 §7.7.2: On TCP, server sends DESCRIPTION_RESPONSE on the same TCP socket and keeps it open
    this.sendToContext(ctx, response, clientHPAI);
  }

  private getHPAI(rinfo?: dgram.RemoteInfo): HPAI {
    const defaultNet = this.cachedDefaultNetInfo ?? getNetworkInfo();
    let localIp = this.options.localIp!;
    if (localIp === "0.0.0.0") {
      localIp = defaultNet.address;
    }

    // [MEJORA] Multi-homed IP matching.
    // Ensure we report the local IP of the interface that can actually route back to the client.
    if (rinfo && rinfo.address) {
      const rinfoNum = parseIpv4ToInt(rinfo.address);
      if (rinfoNum >= 0) {
        const interfaces = this.getCachedInterfaces();
        for (let i = 0; i < interfaces.length; i++) {
          const iface = interfaces[i];
          if ((rinfoNum & iface.netmaskInt) === iface.networkInt) {
            localIp = iface.address;
          }
        }
      }
    }

    const udpPort = this._udpPort || (this.socket ? (this.socket as dgram.Socket).address().port : 0);
    return new HPAI(HostProtocolCode.IPV4_UDP, localIp, udpPort);
  }

  private handleConnectRequest(msg: Buffer, ctx: RequestContext) {
    const clientControlHPAI = HPAI.fromBuffer(msg.subarray(6));
    const clientDataHPAI = HPAI.fromBuffer(msg.subarray(14));

    const ctrlCheck = this.validateHPAIForContext(clientControlHPAI, ctx);
    if (!ctrlCheck.valid) {
      if (ctrlCheck.protocolError && ctx.transport === "tcp") {
        const errResp = Buffer.alloc(8);
        KNXnetIPHeader.writeTo(errResp, 0, KNXnetIPServiceType.CONNECT_RESPONSE, 8);
        errResp[6] = 0x00;
        errResp[7] = KNXnetIPErrorCodes.E_HOST_PROTOCOL_TYPE;
        this.sendToContext(ctx, errResp);
      } else {
        this.logger.warn(`Invalid Control HPAI from ${ctx.remoteAddress}. Dropping.`);
      }
      return;
    }

    const dataCheck = this.validateHPAIForContext(clientDataHPAI, ctx);
    if (!dataCheck.valid) {
      if (dataCheck.protocolError) {
        const errResp = Buffer.alloc(8);
        KNXnetIPHeader.writeTo(errResp, 0, KNXnetIPServiceType.CONNECT_RESPONSE, 8);
        errResp[6] = 0x00;
        errResp[7] = KNXnetIPErrorCodes.E_HOST_PROTOCOL_TYPE;
        this.sendToContext(ctx, errResp, clientControlHPAI);
      } else {
        this.logger.warn(`Invalid Data HPAI from ${ctx.remoteAddress}. Dropping.`);
      }
      return;
    }

    const cri = CRI.fromBuffer(msg.subarray(22));
    let status = KNXnetIPErrorCodes.E_NO_ERROR;
    let channelId = 0;

    // 03_08_02 §8.4.3.4.3: On TCP, server responds with Null TCP HPAI (0.0.0.0:0)
    const serverDataHPAI = ctx.transport === "tcp" ? HPAI.NULL_TCP_HPAI : this.getHPAI(ctx.rinfo);

    this.logger.info(
      `Connect Request (${ctx.transport}${ctx.secureSession ? "/secure" : ""}) from ${ctx.remoteAddress}, Type: ${cri.connectionType}, IA: ${cri.individualAddress}, Layer: ${cri.knxLayer}`,
    );

    // 03_08_09 §2.2.3.8.3: Device Management connection in a Secure Session requires Management Level (userId === 1)
    if (cri.connectionType === ConnectionType.DEVICE_MGMT_CONNECTION && ctx.secureSession && ctx.secureUserId !== 1) {
      this.logger.warn(
        `Connect Request refused: userId=${ctx.secureUserId} is not authorized for DEVICE_MGMT_CONNECTION (requires userId=1)`,
      );
      const errResp = Buffer.alloc(8);
      KNXnetIPHeader.writeTo(errResp, 0, KNXnetIPServiceType.CONNECT_RESPONSE, 8);
      errResp[6] = 0x00;
      errResp[7] = KNXnetIPErrorCodes.E_AUTHORISATION_ERROR;
      this.sendToContext(ctx, errResp, clientControlHPAI);
      return;
    }

    // Check if a stale connection from the same remote IP already exists with the same IA (UDP / same host)
    const knxAddress = cri.individualAddress;
    if (knxAddress !== null && knxAddress !== 0) {
      for (const [cid, conn] of this._tunnelConnections.entries()) {
        if (
          conn.knxAddress === knxAddress &&
          ((ctx.transport === "udp" && !conn.isTcp && conn.controlHPAI.ipAddress === ctx.remoteAddress) ||
            (ctx.transport === "tcp" && conn.tcpConnectionId === ctx.tcpContext?.id))
        ) {
          this.logger.warn(`IA ${knxAddress} already in use by stale connection on channel ${cid}. Replacing channel.`);
          this.closeConnection(cid, true);
          break;
        }
      }
    }

    for (let i = 1; i <= this.maxTunnelConnections; i++) {
      if (!this._tunnelConnections.has(i)) {
        channelId = i;
        break;
      }
    }

    const transportTarget: TunnelTransportTarget =
      ctx.transport === "tcp"
        ? {
            kind: "tcp",
            tcpConnectionId: ctx.tcpContext!.id,
            secureSessionId: ctx.secureSession?.sessionId,
            secureUserId: ctx.secureUserId,
            sendPacket: (packet: Buffer) => this.sendToContext(ctx, packet),
          }
        : {
            kind: "udp",
            socket: this.socket as dgram.Socket,
          };

    if (channelId === 0) {
      this.logger.warn("Connect Request refused: No more channels available.");
      status = KNXnetIPErrorCodes.E_NO_MORE_CONNECTIONS;
    } else if (cri.connectionType === ConnectionType.DEVICE_MGMT_CONNECTION) {
      // Management connections don't usually have a dedicated IA assigned in the CRD
      this.logger.info(`Management Connection established! Channel: ${channelId} (${ctx.transport})`);
      this._tunnelConnections.set(
        channelId,
        new TunnelConnection(
          channelId,
          clientControlHPAI,
          clientDataHPAI,
          0,
          "0.0.0",
          cri.knxLayer,
          transportTarget,
          this.HEARTBEAT_TIMEOUT,
          this.RETRANSMIT_TIMEOUT,
          this.MAX_PENDING_REQUESTS_PER_CLIENT,
          this.ignoreACKTimeout,
          (cid: number, sendDisconnect: boolean) => this.closeConnection(cid, sendDisconnect),
          this.logger,
        ),
      );
      if (ctx.tcpContext) this.refreshTcpIdleTimer(ctx.tcpContext);

      const hpaiBuf = serverDataHPAI.toBuffer();
      const totalLen = KNXnetIPHeader.HEADER_SIZE_10 + 2 + hpaiBuf.length + 2;
      const resp = Buffer.alloc(totalLen);
      KNXnetIPHeader.writeTo(resp, 0, KNXnetIPServiceType.CONNECT_RESPONSE, totalLen);
      resp[6] = channelId;
      resp[7] = status;
      hpaiBuf.copy(resp, 8);
      resp[8 + hpaiBuf.length] = 0x02;
      resp[9 + hpaiBuf.length] = ConnectionType.DEVICE_MGMT_CONNECTION;
      this.sendToContext(ctx, resp, clientControlHPAI);
      return;
    } else if (cri.connectionType === ConnectionType.TUNNEL_CONNECTION) {
      let assignedAddress: number = knxAddress ?? 0;
      if (assignedAddress === 0) {
        const occupied = this.getOccupiedTunnelAddresses();
        for (let i = 0; i < this.maxTunnelConnections; i++) {
          const candidate = this.clientAddrsStartInt + i;
          if (!occupied.has(candidate)) {
            assignedAddress = candidate;
            break;
          }
        }
        if (assignedAddress === 0) {
          status = KNXnetIPErrorCodes.E_NO_MORE_UNIQUE_CONNECTIONS;
        }
      }

      if (
        status === KNXnetIPErrorCodes.E_NO_ERROR &&
        cri.knxLayer !== KNXLayer.LINK_LAYER &&
        cri.knxLayer !== KNXLayer.BUSMONITOR_LAYER &&
        cri.knxLayer !== KNXLayer.RAW_LAYER
      ) {
        this.logger.warn(`Connect Request refused: Invalid layer ${cri.knxLayer}`);
        status = KNXnetIPErrorCodes.E_TUNNELLING_LAYER;
      }

      if (status === KNXnetIPErrorCodes.E_NO_ERROR) {
        for (const [cid, conn] of this._tunnelConnections.entries()) {
          if (conn.knxAddress === assignedAddress) {
            this.logger.warn(`Connect Request refused: IA ${assignedAddress} already in use by channel ${cid}`);
            status = KNXnetIPErrorCodes.E_NO_MORE_UNIQUE_CONNECTIONS;
            break;
          }
        }
      }

      if (status === KNXnetIPErrorCodes.E_NO_ERROR) {
        const knxAddressStr = KNXHelper.individualAddressToString(assignedAddress);

        this.logger.info(
          `Tunnel Connection established! Channel: ${channelId}, IA: ${knxAddressStr}, Layer: ${cri.knxLayer} (${ctx.transport})`,
        );
        this._tunnelConnections.set(
          channelId,
          new TunnelConnection(
            channelId,
            clientControlHPAI,
            clientDataHPAI,
            assignedAddress,
            knxAddressStr,
            cri.knxLayer,
            transportTarget,
            this.HEARTBEAT_TIMEOUT,
            this.RETRANSMIT_TIMEOUT,
            this.MAX_PENDING_REQUESTS_PER_CLIENT,
            this.ignoreACKTimeout,
            (cid: number, sendDisconnect: boolean) => this.closeConnection(cid, sendDisconnect),
            this.logger,
          ),
        );
        if (ctx.tcpContext) this.refreshTcpIdleTimer(ctx.tcpContext);

        const crdBuf = new CRD(cri.connectionType, assignedAddress).toBuffer();
        const hpaiBuf = serverDataHPAI.toBuffer();
        const totalLen = KNXnetIPHeader.HEADER_SIZE_10 + 2 + hpaiBuf.length + crdBuf.length;
        const resp = Buffer.alloc(totalLen);
        KNXnetIPHeader.writeTo(resp, 0, KNXnetIPServiceType.CONNECT_RESPONSE, totalLen);
        resp[6] = channelId;
        resp[7] = status;
        hpaiBuf.copy(resp, 8);
        crdBuf.copy(resp, 8 + hpaiBuf.length);
        this.sendToContext(ctx, resp, clientControlHPAI);
        return;
      }
    } else {
      status = KNXnetIPErrorCodes.E_CONNECTION_TYPE;
    }

    const errResp = Buffer.alloc(8);
    KNXnetIPHeader.writeTo(errResp, 0, KNXnetIPServiceType.CONNECT_RESPONSE, 8);
    errResp[6] = 0x00;
    errResp[7] = status;
    this.sendToContext(ctx, errResp, clientControlHPAI);
  }

  private resetHeartbeat(channelId: number) {
    const conn = this._tunnelConnections.get(channelId);
    if (conn) {
      conn.resetHeartbeat();
    }
  }

  private closeConnection(channelId: number, sendDisconnect: boolean = false) {
    const conn = this._tunnelConnections.get(channelId);
    if (conn) {
      const controlHPAI = conn.controlHPAI;
      const tcpConnId = conn.tcpConnectionId;
      conn.close();

      if (sendDisconnect) {
        if (conn.isTcp && tcpConnId) {
          const ctx = this.tcpClients.get(tcpConnId);
          if (ctx && !ctx.closed && !ctx.socket.destroyed) {
            const body = Buffer.concat([Buffer.from([channelId, 0x00]), HPAI.NULL_TCP_HPAI.toBuffer()]);
            const header = new KNXnetIPHeader(
              KNXnetIPServiceType.DISCONNECT_REQUEST,
              KNXnetIPHeader.HEADER_SIZE_10 + body.length,
            );
            const frame = Buffer.concat([header.toBuffer(), body]);
            const session = conn.secureSessionId ? ctx.sessions.get(conn.secureSessionId) : undefined;
            try {
              if (session && session.isAuthenticated) {
                ctx.socket.write(session.wrap(frame));
              } else if (!conn.secureSessionId) {
                ctx.socket.write(frame);
              }
            } catch {
              /* Ignore send error during disconnect */
            }
          }
        } else if (!conn.isTcp && this.socket) {
          // Send DISCONNECT_REQUEST to UDP client (Spec 5.4/5.5)
          const body = Buffer.concat([Buffer.from([channelId, 0x00]), this.getHPAI().toBuffer()]);
          const header = new KNXnetIPHeader(
            KNXnetIPServiceType.DISCONNECT_REQUEST,
            KNXnetIPHeader.HEADER_SIZE_10 + body.length,
          );
          (this.socket as dgram.Socket).send(
            Buffer.concat([header.toBuffer(), body]),
            controlHPAI.port,
            controlHPAI.ipAddress,
          );
        }
      }

      this._tunnelConnections.delete(channelId);
      if (tcpConnId) {
        this.refreshTcpIdleTimer(this.tcpClients.get(tcpConnId));
      }
      this.emit("disconnected_client", channelId);
    }
  }

  private handleConnectionStateRequest(msg: Buffer, ctx: RequestContext) {
    const channelId = msg.readUInt8(6);
    const clientControlHPAI = HPAI.fromBuffer(msg.subarray(8));

    const check = this.validateHPAIForContext(clientControlHPAI, ctx);
    if (!check.valid) return;

    const conn = this._tunnelConnections.get(channelId);
    let status = KNXnetIPErrorCodes.E_CONNECTION_ID;
    if (conn && this.isChannelOwnedByContext(conn, ctx)) {
      status = KNXnetIPErrorCodes.E_NO_ERROR;
      this.resetHeartbeat(channelId);
    }

    const resp = Buffer.alloc(8);
    KNXnetIPHeader.writeTo(resp, 0, KNXnetIPServiceType.CONNECTIONSTATE_RESPONSE, 8);
    resp[6] = channelId;
    resp[7] = status;
    this.sendToContext(ctx, resp, clientControlHPAI);
  }

  private handleDisconnectRequest(msg: Buffer, ctx: RequestContext) {
    const channelId = msg.readUInt8(6);
    const clientControlHPAI = HPAI.fromBuffer(msg.subarray(8));

    const check = this.validateHPAIForContext(clientControlHPAI, ctx);
    if (!check.valid) return;

    const conn = this._tunnelConnections.get(channelId);
    let status = KNXnetIPErrorCodes.E_CONNECTION_ID;
    if (conn && this.isChannelOwnedByContext(conn, ctx)) {
      status = KNXnetIPErrorCodes.E_NO_ERROR;
      this.closeConnection(channelId, false);
    }

    const resp = Buffer.alloc(8);
    KNXnetIPHeader.writeTo(resp, 0, KNXnetIPServiceType.DISCONNECT_RESPONSE, 8);
    resp[6] = channelId;
    resp[7] = status;
    this.sendToContext(ctx, resp, clientControlHPAI);
  }

  private handleTunnelingRequest(msg: Buffer, ctx: RequestContext) {
    const headerLen = msg.readUInt8(6);
    const channelId = msg.readUInt8(7);
    const seq = msg.readUInt8(8);

    const conn = this._tunnelConnections.get(channelId);
    if (!conn || !this.isChannelOwnedByContext(conn, ctx)) {
      if (ctx.transport === "udp") {
        this.sendTunnelACK(channelId, seq, KNXnetIPErrorCodes.E_CONNECTION_ID, ctx.rinfo);
      }
      return;
    }

    // [MEJORA] Rate Limiting (Pacing) para evitar Flooding por parte del cliente
    const now = Date.now();
    if (now - conn.lastRxTime > 1000) {
      conn.rxCount = 0;
      conn.lastRxTime = now;
    }
    conn.rxCount++;
    if (this.MAX_PENDING_REQUESTS_PER_CLIENT > 0 && conn.rxCount > this.MAX_PENDING_REQUESTS_PER_CLIENT) {
      this.logger.warn(
        `Client ${ctx.remoteAddress} is flooding (${conn.rxCount} req/s). Terminating connection on channel ${channelId}.`,
      );
      this.closeConnection(channelId, true);
      return;
    }

    const { action, status } = conn.validateRequest(seq);

    if (action === "retransmit_ack") {
      if (ctx.transport === "udp") {
        this.sendTunnelACK(channelId, seq, status, ctx.rinfo);
      }
      return;
    }

    if (action === "discard") return;

    // 03_08_04 §2.6.2: On TCP, no TUNNELLING_ACK shall be sent
    if (ctx.transport === "udp") {
      this.sendTunnelACK(channelId, seq, status, ctx.rinfo);
    }

    const cemiView = msg.subarray(6 + headerLen);
    if (cemiView.length < 2) return;

    const msgCode = cemiView[0];
    const addInfoLen = cemiView[1];

    if (conn.knxLayer === KNXLayer.BUSMONITOR_LAYER && (msgCode === 0x11 || msgCode === 0x10)) return;

    const cemiBuffer = Buffer.from(cemiView);
    if (msgCode === 0x11) {
      const srcIAOffset = 2 + addInfoLen + 2;
      if (cemiBuffer.readUInt16BE(srcIAOffset) === 0) {
        cemiBuffer.writeUInt16BE(conn.knxAddress, srcIAOffset);
      }
    }

    const needIndication = this.listenerCount("indication") > 0;
    const needSend = this.listenerCount("send") > 0;
    const needDestEvent = !this.isEventsDelegated;

    let parsedCemi: CEMIInstance | undefined = undefined;
    if (needIndication || needSend || needDestEvent) {
      parsedCemi = CEMI.fromBuffer(cemiBuffer);
      if (needIndication) {
        this.emit("indication", parsedCemi);
      }
    }

    if (msgCode === 0x11 || msgCode === 0x10) {
      cemiBuffer[0] = msgCode === 0x11 ? 0x29 : 0x2d;
      void this.sendRawInternal(cemiBuffer, parsedCemi, true);

      cemiBuffer[0] = msgCode + 0x1d; // 0x11 -> 0x2E, 0x10 -> 0x2F
      cemiBuffer[2 + addInfoLen] &= 0xfe;
      conn.enqueue(cemiBuffer, KNXnetIPServiceType.TUNNELLING_REQUEST);
    } else {
      void this.sendRawInternal(cemiBuffer, parsedCemi, true);
    }
  }

  private sendTunnelACK(channelId: number, seq: number, status: number, rinfo?: dgram.RemoteInfo) {
    const conn = this._tunnelConnections.get(channelId);
    if (conn?.isTcp) return;
    if (this.socket) {
      const port = conn ? conn.dataHPAI.port : rinfo ? rinfo.port : 0;
      const addr = conn ? conn.dataHPAI.ipAddress : rinfo ? rinfo.address : "";
      if (port > 0 && addr !== "") {
        const packet = Buffer.alloc(10);
        KNXnetIPHeader.writeTo(packet, 0, KNXnetIPServiceType.TUNNELLING_ACK, 10);
        packet[6] = 0x04;
        packet[7] = channelId;
        packet[8] = seq;
        packet[9] = status;
        (this.socket as dgram.Socket).send(packet, port, addr);
      }
    }
  }

  /**
   * Validates connection header, channel ownership, sequence number and sends UDP TUNNELLING_ACK
   * for TUNNELLING_FEATURE_GET / TUNNELLING_FEATURE_SET (03_08_04 §3.1, §3.5).
   */
  private validateFeatureRequest(
    msg: Buffer,
    ctx: RequestContext,
  ): { conn: TunnelConnection; featId: number; payload: Buffer } | null {
    if (msg.length < KNXnetIPHeader.HEADER_SIZE_10 + 6) return null;
    const headerLen = msg.readUInt8(6);
    if (headerLen < 4 || msg.length < 6 + headerLen + 2) return null;

    const channelId = msg.readUInt8(7);
    const seq = msg.readUInt8(8);
    const conn = this._tunnelConnections.get(channelId);

    // 03_08_04 §3.5: Unknown communication channel ID shall be ignored
    if (!conn || !this.isChannelOwnedByContext(conn, ctx)) {
      return null;
    }

    const { action, status } = conn.validateRequest(seq);
    if (action === "retransmit_ack") {
      if (ctx.transport === "udp") {
        this.sendTunnelACK(channelId, seq, status, ctx.rinfo);
      }
      return null;
    }
    if (action === "discard") return null;

    if (ctx.transport === "udp") {
      this.sendTunnelACK(channelId, seq, KNXnetIPErrorCodes.E_NO_ERROR, ctx.rinfo);
    }

    const featOffset = 6 + headerLen;
    return {
      conn,
      featId: msg.readUInt8(featOffset),
      payload: msg.subarray(featOffset + 2),
    };
  }

  private isReadOnlyInterfaceFeature(featId: number): boolean {
    switch (featId) {
      case InterfaceFeatureId.SUPPORTED_EMI_TYPE:
      case InterfaceFeatureId.DEVICE_DESCRIPTOR_TYPE_0:
      case InterfaceFeatureId.BUS_CONNECTION_STATUS:
      case InterfaceFeatureId.KNX_MANUFACTURER_CODE:
      case InterfaceFeatureId.ACTIVE_EMI_TYPE:
      case InterfaceFeatureId.MAX_APDU_LENGTH:
        return true;
      case InterfaceFeatureId.INTERFACE_INDIVIDUAL_ADDRESS:
        // 03_08_04 §3.6.7 Table 6: read-only when Security Mode is enabled
        return this.hasUnicastSecurity;
      default:
        return false;
    }
  }

  private getInterfaceFeatureValue(conn: TunnelConnection, featId: number): Buffer | null {
    switch (featId) {
      case InterfaceFeatureId.SUPPORTED_EMI_TYPE:
        return Buffer.from([0x00, 0x04]); // cEMI bitmask (03_08_04 §3.6.2, 08_TSSK §2.7.1)
      case InterfaceFeatureId.DEVICE_DESCRIPTOR_TYPE_0: {
        const buf = Buffer.alloc(2);
        buf.writeUInt16BE(DeviceDescriptorType0.KNXNET_IP_ROUTER.value);
        return buf;
      }
      case InterfaceFeatureId.BUS_CONNECTION_STATUS:
        return Buffer.from([0x01]); // Active (03_08_04 §3.6.4)
      case InterfaceFeatureId.KNX_MANUFACTURER_CODE:
        return Buffer.from([0x00, 0x00]); // U16 (03_08_04 §3.6.5)
      case InterfaceFeatureId.ACTIVE_EMI_TYPE:
        return Buffer.from([0x03]); // cEMI (03_08_04 §3.6.6, 08_TSSK §2.7.1)
      case InterfaceFeatureId.INTERFACE_INDIVIDUAL_ADDRESS: {
        const buf = Buffer.alloc(2);
        buf.writeUInt16BE(conn.knxAddress);
        return buf;
      }
      case InterfaceFeatureId.MAX_APDU_LENGTH: {
        const buf = Buffer.alloc(2);
        buf.writeUInt16BE(254);
        return buf;
      }
      case InterfaceFeatureId.INTERFACE_FEATURE_INFO_ENABLE:
        return Buffer.from([conn.featureInfoEnabled ? 0x01 : 0x00]);
      default:
        return null;
    }
  }

  private handleTunnelingFeatureGet(msg: Buffer, ctx: RequestContext) {
    const parsed = this.validateFeatureRequest(msg, ctx);
    if (!parsed) return;

    const { conn, featId } = parsed;
    this.logger.debug(`Feature Get for channel ${conn.channelId}, feat: ${featId}`);

    const val = this.getInterfaceFeatureValue(conn, featId);
    const retCode = val ? TunnellingFeatureReturnCode.E_NO_ERROR : TunnellingFeatureReturnCode.E_ADDRESS_VOID;
    const featBody = Buffer.concat([Buffer.from([featId, retCode]), val ?? Buffer.alloc(0)]);
    conn.enqueue(featBody, KNXnetIPServiceType.TUNNELLING_FEATURE_RESPONSE);
  }

  private handleTunnelingFeatureSet(msg: Buffer, ctx: RequestContext) {
    const parsed = this.validateFeatureRequest(msg, ctx);
    if (!parsed) return;

    const { conn, featId, payload } = parsed;
    this.logger.debug(`Feature Set for channel ${conn.channelId}, feat: ${featId}, len: ${payload.length}`);

    let retCode: TunnellingFeatureReturnCode;
    let respVal: Buffer = Buffer.alloc(0);

    if (featId < InterfaceFeatureId.SUPPORTED_EMI_TYPE || featId > InterfaceFeatureId.INTERFACE_FEATURE_INFO_ENABLE) {
      // 03_08_04 §3.5: Unknown/unsupported feature -> E_ADDRESS_VOID, Feature Value omitted
      retCode = TunnellingFeatureReturnCode.E_ADDRESS_VOID;
    } else if (this.isReadOnlyInterfaceFeature(featId)) {
      // 03_08_04 §3.3 & §3.6: Read-only feature -> E_ACCESS_READ_ONLY
      retCode = TunnellingFeatureReturnCode.E_ACCESS_READ_ONLY;
    } else if (featId === InterfaceFeatureId.INTERFACE_INDIVIDUAL_ADDRESS) {
      if (payload.length !== 2) {
        retCode = TunnellingFeatureReturnCode.E_DATA_TYPE_CONFLICT;
      } else {
        const newIA = payload.readUInt16BE(0);
        const isInPool =
          newIA >= this.clientAddrsStartInt && newIA < this.clientAddrsStartInt + this.maxTunnelConnections;
        const usedByOther = Array.from(this._tunnelConnections.values()).some(
          (c) => c.channelId !== conn.channelId && c.knxAddress === newIA,
        );

        // 03_08_04 §3.6.7: Host IA or PID_ADDITIONAL_INDIVIDUAL_ADDRESSES (or already in use) -> E_DATA_VOID + copy value
        if (newIA === this.serverIAInt || (isInPool && newIA !== conn.knxAddress) || usedByOther) {
          retCode = TunnellingFeatureReturnCode.E_DATA_VOID;
          respVal = payload;
        } else {
          const changed = conn.knxAddress !== newIA;
          conn.knxAddress = newIA;
          conn.knxAddressStr = KNXHelper.individualAddressToString(newIA);
          retCode = TunnellingFeatureReturnCode.E_NO_ERROR;
          respVal = payload;

          const featBody = Buffer.concat([Buffer.from([featId, retCode]), respVal]);
          conn.enqueue(featBody, KNXnetIPServiceType.TUNNELLING_FEATURE_RESPONSE);

          if (changed && conn.featureInfoEnabled) {
            const infoBody = Buffer.concat([Buffer.from([featId, 0x00]), payload]);
            conn.enqueue(infoBody, KNXnetIPServiceType.TUNNELLING_FEATURE_INFO);
          }
          return;
        }
      }
    } else {
      // InterfaceFeatureId.INTERFACE_FEATURE_INFO_ENABLE (0x08, 03_08_04 §3.6.9)
      if (payload.length !== 1) {
        retCode = TunnellingFeatureReturnCode.E_DATA_TYPE_CONFLICT;
      } else {
        const enableVal = payload.readUInt8(0);
        if (enableVal > 1) {
          retCode = TunnellingFeatureReturnCode.E_DATA_VOID;
          respVal = payload;
        } else {
          conn.featureInfoEnabled = enableVal === 1;
          retCode = TunnellingFeatureReturnCode.E_NO_ERROR;
          respVal = payload;
        }
      }
    }

    const featBody = Buffer.concat([Buffer.from([featId, retCode]), respVal]);
    conn.enqueue(featBody, KNXnetIPServiceType.TUNNELLING_FEATURE_RESPONSE);
  }

  private handleDeviceConfigurationRequest(msg: Buffer, ctx: RequestContext) {
    const headerLen = msg.readUInt8(6);
    const channelId = msg.readUInt8(7);
    const seq = msg.readUInt8(8);
    const cemiBuffer = msg.subarray(6 + headerLen);

    const conn = this._tunnelConnections.get(channelId);
    if (!conn || !this.isChannelOwnedByContext(conn, ctx)) {
      if (ctx.transport === "udp") {
        this.sendDeviceConfigACK(channelId, seq, KNXnetIPErrorCodes.E_CONNECTION_ID);
      }
      return;
    }

    const { action, status } = conn.validateRequest(seq);
    if (action === "retransmit_ack") {
      if (ctx.transport === "udp") {
        this.sendDeviceConfigACK(channelId, seq, status);
      }
      return;
    }
    if (action === "discard") return;

    if (ctx.transport === "udp") {
      this.sendDeviceConfigACK(channelId, seq, KNXnetIPErrorCodes.E_NO_ERROR);
    }

    try {
      const msgCode = cemiBuffer.readUInt8(0);
      if (msgCode === 0xfc) {
        // M_PropRead.req
        const req = CEMI.ManagementCEMI["M_PropRead.req"].fromBuffer(cemiBuffer);
        this.logger.debug(
          `Management PropRead: Obj=${req.interfaceObjectType}, Prop=${req.propertyId} on channel ${channelId}`,
        );

        let data = Buffer.alloc(0);
        const routingOptions = this.options;

        // Respond to Individual Address (Prop 1) of Device Object (Obj 0)
        if (req.interfaceObjectType === 0 && req.propertyId === 1) {
          data = Buffer.alloc(2);
          data.writeUInt16BE(KNXHelper.GetAddress(routingOptions.individualAddress!, ".").readUInt16BE());
        }

        const resCemi = new CEMI.ManagementCEMI["M_PropRead.con"](
          req.interfaceObjectType,
          req.objectInstance,
          req.propertyId,
          req.numberOfElements,
          req.startIndex,
          data,
        );

        conn.enqueue(resCemi.toBuffer(), KNXnetIPServiceType.DEVICE_CONFIGURATION_REQUEST);
      }
    } catch (e: any) {
      this.logger.error(`Error processing management config request on channel ${channelId}: ${e.message}`);
    }
  }

  private handleDeviceConfigAck(msg: Buffer, ctx: RequestContext) {
    if (ctx.transport === "tcp") return;
    const channelId = msg.readUInt8(7);
    const seq = msg.readUInt8(8);
    const status = msg.readUInt8(9);
    this.logger.debug(`Received Management ACK for channel ${channelId}, seq ${seq}, status ${status}`);
    const conn = this._tunnelConnections.get(channelId);
    if (conn && this.isChannelOwnedByContext(conn, ctx)) {
      conn.handleAck(seq, status);
    }
  }

  private sendDeviceConfigACK(channelId: number, seq: number, status: number) {
    const conn = this._tunnelConnections.get(channelId);
    if (conn && !conn.isTcp && this.socket) {
      const packet = Buffer.alloc(10);
      KNXnetIPHeader.writeTo(packet, 0, KNXnetIPServiceType.DEVICE_CONFIGURATION_ACK, 10);
      packet[6] = 0x04;
      packet[7] = channelId;
      packet[8] = seq;
      packet[9] = status;
      (this.socket as dgram.Socket).send(packet, conn.dataHPAI.port, conn.dataHPAI.ipAddress);
    }
  }

  private get hasSecurityEnabled(): boolean {
    return this.hasUnicastSecurity || !!this.secureRoutingTimer;
  }

  /**
   * Returns the KNXnet/IP service family versions supported by this server.
   * Per 03_08_02 §7.5.4.3, §7.6.2, §7.7.2 & 08_TSSK §2.6.20:
   * - Core v2 (02h) is reported when TCP + Extended Search are enabled.
   * - Security (09h) is only included in SEARCH_RESPONSE_EXTENDED (Table 3).
   */
  private getSupportedServiceFamilies(includeSecurity: boolean): { family: number; version: number }[] {
    const services: { family: number; version: number }[] = [
      { family: AllowedSupportedServiceFamilies.Core, version: this.tcpEnabled ? 2 : 1 },
      { family: AllowedSupportedServiceFamilies.DeviceManagement, version: 1 },
      { family: AllowedSupportedServiceFamilies.Tunnelling, version: 2 },
      { family: AllowedSupportedServiceFamilies.Routing, version: this.secureRoutingTimer ? 2 : 1 },
    ];
    if (includeSecurity && this.hasSecurityEnabled) {
      services.push({ family: AllowedSupportedServiceFamilies.Security, version: 1 });
    }
    return services;
  }

  private getOccupiedTunnelAddresses(): Set<number> {
    const occupied = new Set<number>();
    for (const conn of this._tunnelConnections.values()) {
      if (conn.knxAddress > 0) {
        occupied.add(conn.knxAddress);
      }
    }
    return occupied;
  }

  private getIdentificationDIBs(
    serviceType?: KNXnetIPServiceType,
    requestLocalIp?: string,
    requestedDibs?: number[],
    inSecureSession: boolean = false,
  ): DIB[] {
    const routingOptions = this.options;
    const netInfo = this.cachedDefaultNetInfo ?? getNetworkInfo();
    const effectiveLocalIp = requestLocalIp || netInfo.address;
    let effectiveNetmask = netInfo.netmask;

    if (requestLocalIp && requestLocalIp !== netInfo.address) {
      const interfaces = this.getCachedInterfaces();
      for (let i = 0; i < interfaces.length; i++) {
        if (interfaces[i].address === requestLocalIp) {
          effectiveNetmask = interfaces[i].netmask;
          break;
        }
      }
    }

    const devInfo = new DeviceInformationDIB(
      KNXMedium.KNXIP,
      0,
      this.serverIAInt,
      0,
      routingOptions.serialNumber!,
      this.options.ip!,
      routingOptions.macAddress!,
      routingOptions.friendlyName!,
    );

    const isExtendedSearch = serviceType === KNXnetIPServiceType.SEARCH_RESPONSE_EXTENDED;
    const suppSvc = new SupportedServicesDIB(this.getSupportedServiceFamilies(isExtendedSearch));

    // 03_08_02 §7.6.2 & 06 Profiles note 20: SEARCH_RESPONSE strictly carries Device Info + Supported Services
    if (serviceType === KNXnetIPServiceType.SEARCH_RESPONSE) {
      return [devInfo, suppSvc];
    }

    const ipConfig = new IPConfigDIB(effectiveLocalIp, effectiveNetmask, "0.0.0.0", 0x01, 0x02);
    const ipCurrent = new IPCurrentConfigDIB(effectiveLocalIp, effectiveNetmask, "0.0.0.0", "0.0.0.0", 0x02);
    const additionalAddresses: number[] = [];
    for (let i = 0; i < this.maxTunnelConnections; i++) {
      additionalAddresses.push(this.clientAddrsStartInt + i);
    }
    const knxAddresses = new KNXAddressesDIB(this.serverIAInt, additionalAddresses);

    // 03_08_02 Tables 3, 4, 5 & 08_TSSK §2.6.20: DESCRIPTION_RESPONSE only carries pre-security DIBs
    if (!isExtendedSearch) {
      return [devInfo, suppSvc, ipConfig, ipCurrent, knxAddresses];
    }

    const deviceDescriptorType0 = DeviceDescriptorType0.KNXNET_IP_ROUTER;
    const extDevInfo = new ExtendedDeviceInformationDIB(false, 254, deviceDescriptorType0);
    const occupiedAddresses = this.getOccupiedTunnelAddresses();
    const slots: { address: number; status: StatusTunnelingSlot }[] = [];
    for (let i = 0; i < this.maxTunnelConnections; i++) {
      const slotAddress = this.clientAddrsStartInt + i;
      const status = new StatusTunnelingSlot();
      status.authorised = inSecureSession || !this.hasUnicastSecurity;
      status.usable = true;
      status.free = !occupiedAddresses.has(slotAddress);
      slots.push({
        address: slotAddress,
        status,
      });
    }
    const tunnellingInfo = new TunnellingInfoDIB(254, slots);

    let securedDib: SecuredServiceFamiliesDIB | null = null;
    if (this.hasSecurityEnabled) {
      let securedList: { family: number; securityVersion: number }[];
      if (this.options.secure?.securedServiceFamilies) {
        securedList = this.options.secure.securedServiceFamilies.map((s) => ({
          family: s.family,
          securityVersion: s.version,
        }));
      } else {
        securedList = [];
        if (this.hasUnicastSecurity) {
          securedList.push(
            { family: AllowedSupportedServiceFamilies.Core, securityVersion: 1 },
            { family: AllowedSupportedServiceFamilies.DeviceManagement, securityVersion: 1 },
            { family: AllowedSupportedServiceFamilies.Tunnelling, securityVersion: 1 },
          );
        } else if (this.secureRoutingTimer) {
          securedList.push({ family: AllowedSupportedServiceFamilies.Core, securityVersion: 1 });
        }
        if (this.secureRoutingTimer) {
          securedList.push({ family: AllowedSupportedServiceFamilies.Routing, securityVersion: 1 });
        }
      }
      securedDib = new SecuredServiceFamiliesDIB(securedList);
    }

    if (requestedDibs && requestedDibs.length > 0) {
      const dibByType = new Map<number, DIB>([
        [DescriptionType.DEVICE_INFO, devInfo],
        [DescriptionType.SUPP_SVC_FAMILIES, suppSvc],
        [DescriptionType.IP_CONFIG, ipConfig],
        [DescriptionType.IP_CUR_CONFIG, ipCurrent],
        [DescriptionType.KNX_ADDRESSES, knxAddresses],
        [DescriptionType.TUNNELLING_INFO, tunnellingInfo],
        [DescriptionType.DEVICE_INFO_EXTENDED, extDevInfo],
      ]);
      if (securedDib) {
        dibByType.set(DescriptionType.SECURED_SERVICE_FAMILIES, securedDib);
      }
      const filtered: DIB[] = [];
      for (const dibType of requestedDibs) {
        const dib = dibByType.get(dibType);
        if (dib) filtered.push(dib);
      }
      return filtered;
    }

    const dibs: DIB[] = [devInfo, suppSvc, extDevInfo, ipConfig, ipCurrent, knxAddresses, tunnellingInfo];
    if (securedDib) {
      dibs.push(securedDib);
    }
    return dibs;
  }

  private handleRoutingBusy(busy: RoutingBusy) {
    const now = Date.now();
    if (this.busyCounter > 0 && this.lastBusyTime > 0) {
      const elapsed = now - this.lastBusyTime;
      const holdMs = this.busyCounter * 100;
      if (elapsed > holdMs) {
        const decayed = Math.floor((elapsed - holdMs) / 5);
        this.busyCounter = Math.max(0, this.busyCounter - decayed);
      }
    }
    if (now - this.lastBusyTime > 10) {
      this.busyCounter++;
    }
    this.lastBusyTime = now;
    if (busy.routingBusyControl === 0x0000) {
      this.pauseSending(busy.waitTime + Math.floor(Math.random() * this.busyCounter * 50));
    }
    this.emit("routing_busy", busy);
  }

  private pauseSending(waitTime: number) {
    this.isRoutingBusy = true;
    if (this.routingBusyTimer) clearTimeout(this.routingBusyTimer);
    this.routingBusyTimer = setTimeout(() => {
      this.isRoutingBusy = false;
      this.routingBusyTimer = null;
      this.emit("routing_ready");
      this.processQueue();
    }, waitTime);
  }

  private convertDataIndToBusmonInd(cemiBuffer: Buffer): Buffer {
    if (cemiBuffer.length < 2) return cemiBuffer;
    const msgCode = cemiBuffer[0];
    const addInfoLen = cemiBuffer[1];
    const baseOffset = 2 + addInfoLen;

    if (msgCode === 0x2b) return cemiBuffer;

    // L_Raw.ind (0x2D) / L_Raw.req (0x10) already carry the raw medium frame including FCS (03_06_03 §4.1.5.7)
    if (msgCode === 0x2d || msgCode === 0x10) {
      return new CEMI.DataLinkLayerCEMI["L_Busmon.ind"](null, cemiBuffer.subarray(baseOffset)).toBuffer();
    }

    if (msgCode !== 0x29 && msgCode !== 0x2e && msgCode !== 0x11) {
      return cemiBuffer;
    }
    if (cemiBuffer.length < baseOffset + 8) return cemiBuffer;

    const cf1 = cemiBuffer[baseOffset];
    const cf2 = cemiBuffer[baseOffset + 1];
    const dataLen = cemiBuffer[baseOffset + 6];
    const tpduStart = baseOffset + 7;
    const tpduEnd = Math.min(cemiBuffer.length, baseOffset + 8 + dataLen);
    const tpduLen = tpduEnd - tpduStart;

    // 03_02_02 §2.2.4 (Standard FT=1, dataLen <= 15) vs §2.2.5 (Extended FT=0)
    const isStandardFrame = (cf1 & 0x80) !== 0 && dataLen <= 15;
    const lpduLen = (isStandardFrame ? 6 : 7) + tpduLen;
    const lpdu = Buffer.alloc(lpduLen + 1);

    if (isStandardFrame) {
      lpdu[0] = cf1;
      cemiBuffer.copy(lpdu, 1, baseOffset + 2, baseOffset + 6);
      lpdu[5] = (cf2 & 0xf0) | (dataLen & 0x0f);
      cemiBuffer.copy(lpdu, 6, tpduStart, tpduEnd);
    } else {
      lpdu[0] = cf1 & 0x7f;
      lpdu[1] = cf2;
      cemiBuffer.copy(lpdu, 2, baseOffset + 2, baseOffset + 6);
      lpdu[6] = dataLen;
      cemiBuffer.copy(lpdu, 7, tpduStart, tpduEnd);
    }

    let xor = 0;
    for (let i = 0; i < lpduLen; i++) xor ^= lpdu[i];
    lpdu[lpduLen] = ~xor & 0xff;

    return new CEMI.DataLinkLayerCEMI["L_Busmon.ind"](null, lpdu).toBuffer();
  }
}
