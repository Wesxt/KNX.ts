import { EventEmitter } from "events";
import { KNXService } from "./KNXService";
import { TPUARTConnection } from "./TPUART";
import { KNXTunneling } from "./KNXTunneling";
import { KNXUSBConnection } from "./KNXUSBConnection";
import { KNXUSBOptions, RouterConnOptions, TPUARTOptions } from "../@types/interfaces/connection";
import { knxLogger, Logger, setupLogger } from "../utils/Logger";
import { CEMI, CEMIInstance } from "../core/CEMI";
import { KNXnetIPServer } from "./KNXnetIPServer";
import { GroupAddressCache } from "../core/cache/GroupAddressCache";
import { KnxDataEncoder } from "../core/data/KNXDataEncode";
import { AllDpts } from "../@types/types/AllDpts";
import { ControlField } from "../core/ControlField";
import { ExtendedControlField } from "../core/ControlFieldExtended";
import { TPDU } from "../core/layers/data/TPDU";
import { TPCI, TPCIType } from "../core/layers/interfaces/TPCI";
import { APDU } from "../core/layers/data/APDU";
import { APCI } from "../core/layers/interfaces/APCI";
import { APCIEnum } from "../core/enum/APCIEnum";

/**
 * Router: A robust, high-performance learning bridge.
 * The architecture is based on the patterns in the knxd repository at knxd/src/libserver/router.cpp:
 * 1. Loop prevention through destination address tracking.
 * 2. AI learning and selective routing.
 * 3. Source address correction and sanitization.
 * 4. Address filtering between KNXnetIP and other connections, and vice versa.
 */
interface RegisteredLinkEntry {
  link: KNXService;
  onIndication: (cemi: CEMIInstance) => void;
  onError: (err: unknown) => void;
  onDisconnected: () => void;
  onConnected: () => void;
}

export class Router extends EventEmitter {
  public readonly links: Map<string, KNXService> = new Map();
  public readonly addressTable: Map<string, { link: KNXService; key: string }> = new Map();
  private readonly linkRegistrations: Map<string, RegisteredLinkEntry> = new Map();

  // knxd 'ignore' list: prevents infinite loops across different physical paths
  // Only ignores frames if they are marked as repeated in the KNX Control Field.
  private recentDestinationAddress: Map<string, number> = new Map();
  private readonly MAX_SIGNATURES_SIZE = 10000;

  public readonly individualAddress: string = "15.15.0"; // Default, should be configurable
  private isUseSingleIA = true;
  private logger: Logger;
  private gcInterval: NodeJS.Timeout;
  private handleHopCount = false;

  public readonly toIPFilter: RouterConnOptions["toIpFilter"] = {};
  public readonly toLocalFilter: RouterConnOptions["toLocalFilter"] = {};
  constructor(options: RouterConnOptions) {
    super();
    this.handleHopCount = options.handleHopCount ?? false;
    if (options.logOptions) {
      this.logger = setupLogger(options.logOptions);
    }
    this.logger = knxLogger.child({ module: "Router" });

    if (options.individualAddress) this.individualAddress = options.individualAddress;
    if (options.isUseSingleIA !== undefined) this.isUseSingleIA = options.isUseSingleIA;
    if (options.toIpFilter) {
      this.toIPFilter = options.toIpFilter;
    }
    if (options.toLocalFilter) {
      this.toLocalFilter = options.toLocalFilter;
    }
    if (options.knxNetIpServer) {
      if (this.isUseSingleIA) (options.knxNetIpServer as any).individualAddress = this.individualAddress;
      const ipServer = new KNXnetIPServer(options.knxNetIpServer);
      this.addLink(ipServer);
    }
    if (options.tpuart) {
      if (this.isUseSingleIA) (options.tpuart as any).individualAddress = this.individualAddress;
      const link = new TPUARTConnection(options.tpuart as TPUARTOptions);
      this.addLink(link);
    }
    if (options.tunneling) {
      options.tunneling.forEach((c) => {
        // * Tunneling doesn't support individualAddress, is assigned by the tunnel connection
        // c.individualAddress = this.routerAddress;
        const client = new KNXTunneling(c);
        this.addLink(client);
      });
    }
    if (options.usb) {
      if (this.isUseSingleIA) (options.usb as any).individualAddress = this.individualAddress;
      const link = new KNXUSBConnection(options.usb as KNXUSBOptions);
      this.addLink(link);
    }

    this.logger.info(`Router initialized`);

    // Periodically clean the signature cache (knxd pattern)
    this.gcInterval = setInterval(() => this.gcDestinationAddress(), 1000);
  }

  private clearAddressTableForKey(key: string): void {
    for (const [addr, l] of this.addressTable.entries()) {
      if (l.key === key) {
        this.addressTable.delete(addr);
      }
    }
  }

  private detachLinkRegistration(key: string): RegisteredLinkEntry | undefined {
    const entry = this.linkRegistrations.get(key);
    if (!entry) return undefined;
    entry.link.off("indication", entry.onIndication);
    entry.link.off("error", entry.onError);
    entry.link.off("disconnected", entry.onDisconnected);
    entry.link.off("connected", entry.onConnected);
    this.linkRegistrations.delete(key);
    return entry;
  }

  private registerLink(key: string, link: KNXService) {
    const existingReg = this.linkRegistrations.get(key);
    if (existingReg) {
      if (existingReg.link === link) {
        // Idempotent re-registration of the exact same link (e.g. after reconnect):
        // restore it in `this.links` without duplicating event listeners.
        link.isCacheDelegated = true;
        link.isEventsDelegated = true;
        if (!this.links.has(key)) {
          this.links.set(key, link);
          this.logger.info(`Link re-registered: ${key}`);
        }
        return;
      }

      // Replacing a different link instance under the same key: detach old listeners and disconnect it.
      this.logger.info(
        `This link (${key}) already exist, the link register it will be disconnect to start the new link`,
      );
      this.detachLinkRegistration(key);
      this.clearAddressTableForKey(key);
      this.links.delete(key);
      existingReg.link.disconnect();
    }

    link.isCacheDelegated = true;
    link.isEventsDelegated = true;
    this.links.set(key, link);
    this.logger.info(`Link registered: ${key}`);

    const onIndication = (cemi: CEMIInstance) => {
      if (this.links.get(key) !== link) return;
      this.processIncoming(cemi, link, key);
    };

    const onError = (err: unknown) => {
      this.logger.error({ link: key, err }, "Link error");
      this.emit("error", { link: key, error: err });
    };

    // knxd pattern: deactivate link while disconnected, keeping registration so auto-reconnect
    // automatically restores routing when `connected` fires again without listener duplication.
    const onDisconnected = () => {
      if (this.links.get(key) !== link) return;
      this.logger.info(`Link disconnected: ${key}`);
      this.clearAddressTableForKey(key);
      this.links.delete(key);
    };

    const onConnected = () => {
      if (this.linkRegistrations.get(key)?.link !== link) return;
      if (!this.links.has(key)) {
        this.links.set(key, link);
        this.logger.info(`Link re-registered after reconnect: ${key}`);
      }
    };

    this.linkRegistrations.set(key, {
      link,
      onIndication,
      onError,
      onDisconnected,
      onConnected,
    });

    link.on("indication", onIndication);
    link.on("error", onError);
    link.on("disconnected", onDisconnected);
    link.on("connected", onConnected);
  }

  /**
   * Add the link and return his key
   * @param link Link soported for the Router
   * @returns Key of the link
   */
  public addLink(link: KNXService) {
    let key = "";
    if (link instanceof KNXnetIPServer) {
      key = `IP KNXnet/IP Server: ${link.options.localIp}:${link.options.port}`;
      this.registerLink(key, link);
    } else if (link instanceof KNXTunneling) {
      key = `IP Tunneling: ${link.options.ip}:${link.options.port}`;
      this.registerLink(key, link);
    } else if (link instanceof TPUARTConnection) {
      key = "TPUART";
      this.registerLink(key, link);
    } else if (link instanceof KNXUSBConnection) {
      key = "KNXUSB";
      this.registerLink(key, link);
    } else {
      throw new TypeError(`This link is not supported`);
    }
    return key;
  }

  public unregisterLink(key: string | "TPUART" | "KNXUSB") {
    if (!this.links.has(key) && !this.linkRegistrations.has(key)) {
      throw new Error(`This key is not yet registered: ${key}`);
    }

    this.detachLinkRegistration(key);
    this.clearAddressTableForKey(key);
    this.links.delete(key);
  }

  /**
   * Main entry point for any packet received from any link.
   * Based on knxd's Router::recv_L_Data and Router::trigger_cb logic.
   */
  private processIncoming(cemi: CEMIInstance, source: KNXService, keySource: string | "TPUART" | "KNXUSB") {
    GroupAddressCache.getInstance().processCEMI(cemi);

    const src = "sourceAddress" in cemi ? cemi.sourceAddress : "";
    const msgCode = "messageCode" in cemi ? cemi.messageCode : undefined;
    const isConfirmation = msgCode === 0x2e || msgCode === 0x2f;

    // 1. Source Validation (knxd pattern):
    // If we know this IA is on another link, discard to prevent loops/spoofing.
    if (!isConfirmation && src && src !== "0.0.0") {
      // if (src === this.routerAddress) {
      //   // We shouldn't receive a packet claiming to be us from the outside.
      //   return;
      // }
      const existingLink = this.addressTable.get(src);
      if (existingLink && existingLink.key !== keySource) {
        return; // Ignore packet from "wrong" interface
      }
    }

    // 2. IA Learning
    if (!isConfirmation) {
      this.learnAddress(src, source, keySource);
    }

    // 3. Loop Prevention (knxd strict pattern)

    // KNX Standard: Repeat bit is bit 5 (0x20). Active LOW (0 = repeated frame).
    const isRepeated = "controlField1" in cemi ? !cemi.controlField1.repeat : false;
    const destinationAddress = "destinationAddress" in cemi ? cemi.destinationAddress : "";

    if (isRepeated) {
      if (this.recentDestinationAddress.has(destinationAddress)) {
        this.logger.debug({ signature: destinationAddress, src }, "Loop prevented: duplicated repeated frame dropped");
        return; // Drop repeated packet we've recently seen on the bus
      }
    }

    // Always record the signature. If a loop occurs, the echoed packet will have
    // the repeat flag set to 0 (since it failed to ACK or was physically echoed),
    // and we will drop it next time.
    if (this.recentDestinationAddress.size >= this.MAX_SIGNATURES_SIZE) {
      const firstKey = this.recentDestinationAddress.keys().next().value;
      if (firstKey !== undefined) this.recentDestinationAddress.delete(firstKey);
    }
    this.recentDestinationAddress.set(destinationAddress, Date.now());

    // 5. Route
    this.route(cemi, source, keySource);
  }

  private learnAddress(src: string, source: KNXService, keySource: string) {
    // knxd pattern: don't learn 0.0.0 or special 15.15.255 (0xFFFF) addresses
    if (src !== "0.0.0" && src !== "15.15.255") {
      if (this.addressTable.get(src)?.key !== keySource) {
        this.addressTable.set(src, { link: source, key: keySource });
        this.logger.debug(`Learned IA ${src} on link ${keySource}`);
      }
    }
  }

  private route(data: CEMIInstance, source: KNXService, keySource: string | "TPUART" | "KNXUSB") {
    // Hop Count Management (Protect the whole network)
    if ("controlField2" in data && data.controlField2 && this.handleHopCount) {
      const hops = data.controlField2.hopCount;
      if (hops === 0) {
        this.logger.debug(
          { src: data.sourceAddress, dst: data.destinationAddress },
          "Packet dropped: hop count reached 0",
        );
        return; // Drop packet
      }
      if (hops < 7 && hops > 0) data.controlField2.hopCount = hops - 1;
    }

    const isGroup = "controlField2" in data ? data.controlField2?.addressType === 1 : false;
    const dest = "destinationAddress" in data ? data.destinationAddress : "";

    // Selective Routing (IA)
    if (!isGroup && dest && dest !== "0.0.0" && dest !== "15.15.255") {
      const target = this.addressTable.get(dest);
      if (target) {
        if (target.key !== keySource) {
          target.link.send(data).catch((err: any) => {
            this.logger.debug({ target: target.key, err: err.message }, "Selective routing failed");
          });
        }
        // Send to upper layers (KNXnet/IP server core)
        this.emit("indication_link", { src: keySource, msg: data });
        return; // Do not flood
      }
      // If target is unknown, knxd broadcasts it to all interfaces
    }
    const isSourceIP = keySource.includes("IP");
    // Flood to all links except source, respecting filters (knxd pattern)
    for (const [key, link] of this.links) {
      if (key === keySource) continue;

      // Avoid looping back to the physical source address if known via another route
      // if (this.addressTable.get(data.sourceAddress)?.key === keySource) continue;

      // Check if the link should filter this message
      const shouldSend = this.evaluateFilter(dest, isGroup, isSourceIP);
      if (!shouldSend) continue;

      // Notify upper layers
      this.emit("indication_link", { src: keySource, msg: data });
      // Send to link
      this.sendToLink(link, data);
    }
  }

  /**
   * Evaluates if a message should be sent to a link based on configured filters.
   * Logic: Skip if the policy is "discard all" and the address matches.
   * Otherwise, send if the address is in the filter list or no filter exists.
   */
  private evaluateFilter(dest: string, isGroup: boolean, isSourceIP: boolean): boolean {
    if (isSourceIP) {
      return this.evaluateLocalFilter(dest, isGroup);
    } else {
      return this.evaluateIpFilter(dest, isGroup);
    }
  }

  private evaluateLocalFilter(dest: string, isGroup: boolean): boolean {
    if (isGroup) {
      const filter = this.toLocalFilter?.groupAddress;
      if (!filter?.addresses?.includes(dest)) return true;
      return filter.groupAddressToLocalFilterPolicie !== "discard all";
    } else {
      const filter = this.toLocalFilter?.individualAddress;
      if (!filter?.addresses?.includes(dest)) return true;
      return filter.individualAddressToLocalFilterPolicie !== "discard all";
    }
  }

  private evaluateIpFilter(dest: string, isGroup: boolean): boolean {
    if (isGroup) {
      const filter = this.toIPFilter?.groupAddress;
      if (!filter?.addresses?.includes(dest)) return true;
      return filter.groupAddressToIpFilterPolicie !== "discard all";
    } else {
      const filter = this.toIPFilter?.individualAddress;
      if (!filter?.addresses?.includes(dest)) return true;
      return filter.individualAddressToIpFilterPolicie !== "discard all";
    }
  }

  /**
   * Sends data to a link with error handling.
   */
  private sendToLink(link: KNXService, data: CEMIInstance): void {
    link.send(data).catch((err: any) => {
      this.logger.debug({ link: link.constructor.name, err: err.message }, "Flooding routing failed for link");
    });
  }

  /**
   * Broadcasts a CEMI message to all registered links.
   * When `replaceIA` is true, clones the frame per link before rewriting `sourceAddress`
   * so concurrent sends across links cannot race on the same CEMI instance.
   */
  public async send(cemi: CEMIInstance, replaceIA = false): Promise<void> {
    const rawBuf =
      replaceIA && "sourceAddress" in cemi && typeof (cemi as { toBuffer?: () => Buffer }).toBuffer === "function"
        ? (cemi as { toBuffer: () => Buffer }).toBuffer()
        : null;

    const promises = Array.from(this.links.entries()).map(async ([key, link]) => {
      let frameToSend: CEMIInstance = cemi;
      if (replaceIA && "sourceAddress" in cemi) {
        if (rawBuf) {
          const cloned = CEMI.fromBuffer(rawBuf);
          if (cloned && "sourceAddress" in cloned) {
            cloned.sourceAddress = link.individualAddress;
            frameToSend = cloned;
          }
        } else {
          cemi.sourceAddress = link.individualAddress;
        }
      }
      try {
        await link.send(frameToSend);
      } catch (err: any) {
        this.logger.debug({ link: key, err: err.message }, "Broadcast failed for link");
      }
    });
    await Promise.all(promises);
  }

  /**
   * Send a GroupValue_Write telegram using an already-encoded DPT payload buffer to all registered links.
   */
  public async writeGroupRaw(destination: string, data: Buffer, isShort: boolean): Promise<void> {
    const cf1 = new ControlField(0xbc);
    const cf2 = new ExtendedControlField(0xe0);
    const tpci = new TPCI(TPCIType.T_DATA_GROUP_PDU);
    const tpdu = new TPDU(
      tpci,
      new APDU(tpci, new APCI(APCIEnum.A_GroupValue_Write_Protocol_Data_Unit), data, isShort),
      data,
    );

    const cemi = new CEMI.DataLinkLayerCEMI["L_Data.req"](null, cf1, cf2, "0.0.0", destination, tpdu);
    this.logger.debug({ service: cemi.constructor.name }, "Sending GroupValue_Write");

    return this.send(cemi, true);
  }

  /**
   * Send a GroupValue_Read telegram to a group address to all registered links.
   * @param destination The group address (e.g., "1/1/1")
   */
  public async read(destination: string): Promise<void> {
    const cf1 = new ControlField(0xbc);
    const cf2 = new ExtendedControlField(0xe0);
    const tpdu = new TPDU(
      new TPCI(TPCIType.T_DATA_GROUP_PDU),
      new APDU(
        new TPCI(TPCIType.T_DATA_GROUP_PDU),
        new APCI(APCIEnum.A_GroupValue_Read_Protocol_Data_Unit),
        Buffer.alloc(1),
        true,
      ),
      Buffer.alloc(1),
    );

    const cemi = new CEMI.DataLinkLayerCEMI["L_Data.req"](null, cf1, cf2, "0.0.0", destination, tpdu);
    this.logger.debug({ service: cemi.constructor.name }, "Sending GroupValue_Read");

    return this.send(cemi);
  }

  /**
   * Send a GroupValue_Write telegram to a group address.
   * @param destination The group address (e.g., "1/1/1")
   * @param value The value to write.
   * @param dpt Optional Datapoint Type to help with encoding.
   */
  public async write<T extends (typeof KnxDataEncoder.dptEnum)[number] | string | null>(
    destination: string,
    dpt: T,
    value: AllDpts<T>,
  ): Promise<void> {
    let data: Buffer;
    let isShort = false;
    // data validation
    if (dpt !== undefined) {
      data = KnxDataEncoder.encodeThis(dpt, value);
      isShort = KnxDataEncoder.isShortDpt(dpt);
    } else if (typeof value === "boolean") {
      data = Buffer.from([value ? 1 : 0]);
      isShort = true;
    } else if (Buffer.isBuffer(value)) {
      data = value;
      isShort = data.length === 1 && data[0] <= 0x3f;
    } else if (typeof value === "number") {
      data = Buffer.from([value]);
      isShort = value <= 0x3f;
    } else {
      throw new Error("Cannot encode value without DPT or basic type (boolean/number/Buffer)");
    }

    return this.writeGroupRaw(destination, data, isShort);
  }

  private gcDestinationAddress() {
    const now = Date.now();
    for (const [sig, time] of this.recentDestinationAddress) {
      // knxd keeps them for 1 second
      if (now - time > 1000) this.recentDestinationAddress.delete(sig);
    }
  }

  async connect(): Promise<void> {
    const targets = new Set<KNXService>([
      ...this.links.values(),
      ...Array.from(this.linkRegistrations.values(), (r) => r.link),
    ]);
    await Promise.all(Array.from(targets).map((link) => link.connect()));
  }

  disconnect(): void {
    clearInterval(this.gcInterval);
    const targets = new Set<KNXService>([
      ...this.links.values(),
      ...Array.from(this.linkRegistrations.values(), (r) => r.link),
    ]);
    for (const key of Array.from(this.linkRegistrations.keys())) {
      this.detachLinkRegistration(key);
    }
    this.links.clear();
    this.addressTable.clear();
    targets.forEach((l) => l.disconnect());
  }
}
