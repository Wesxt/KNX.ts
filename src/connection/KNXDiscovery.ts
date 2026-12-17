import dgram from "dgram";
import net from "node:net";
import { KNXDiscoveredDevice, KNXDiscoverOptions } from "../@types/interfaces/connection";
import {
  AllowedSupportedServiceFamilies,
  DescriptionType,
  HostProtocolCode,
  KNXMedium,
  KNXnetIPServiceType,
  SRPType,
} from "../core/enum/KNXnetIPEnum";
import { KNXnetIPHeader } from "../core/KNXnetIPHeader";
import {
  DIB,
  DeviceInformationDIB,
  ExtendedDeviceInformationDIB,
  HPAI,
  IPConfigDIB,
  IPCurrentConfigDIB,
  KNXAddressesDIB,
  MfrDataDIB,
  SRP,
  SecuredServiceFamiliesDIB,
  SupportedServicesDIB,
  TunnellingInfoDIB,
} from "../core/KNXnetIPStructures";
import {
  getNetworkInfo,
  isBroadcastIpv4,
  isMulticastIpv4,
  isValidIpv4,
  listCandidateLocalInterfaces,
  LocalIpv4Interface,
} from "../utils/localIp";
import { TcpFrameReader } from "./TcpFrameReader";
import { KNXHelper } from "../utils/KNXHelper";
import { DeviceDescriptorType0 } from "../core/resources/DeviceDescriptorType";

const DEFAULT_MULTICAST_IP = "224.0.23.12";
const DEFAULT_KNX_PORT = 3671;

const ALL_DIB_TYPES: number[] = [
  DescriptionType.DEVICE_INFO,
  DescriptionType.SUPP_SVC_FAMILIES,
  DescriptionType.IP_CONFIG,
  DescriptionType.IP_CUR_CONFIG,
  DescriptionType.KNX_ADDRESSES,
  DescriptionType.SECURED_SERVICE_FAMILIES,
  DescriptionType.TUNNELLING_INFO,
  DescriptionType.DEVICE_INFO_EXTENDED,
  DescriptionType.MFR_DATA,
];

const MEDIUM_NAMES: Record<number, string> = {
  [KNXMedium.TP1]: "TP1",
  [KNXMedium.PL110]: "PL110",
  [KNXMedium.RF]: "RF",
  [KNXMedium.KNXIP]: "KNXIP",
};

const SERVICE_FAMILY_NAMES: Record<number, string> = {
  [AllowedSupportedServiceFamilies.Core]: "Core",
  [AllowedSupportedServiceFamilies.DeviceManagement]: "DeviceManagement",
  [AllowedSupportedServiceFamilies.Tunnelling]: "Tunnelling",
  [AllowedSupportedServiceFamilies.Routing]: "Routing",
  [AllowedSupportedServiceFamilies.RemoteLogging]: "RemoteLogging",
  [AllowedSupportedServiceFamilies.RemoteConfigurationAndDiagnosis]: "RemoteConfigurationAndDiagnosis",
  [AllowedSupportedServiceFamilies.ObjectServer]: "ObjectServer",
  [AllowedSupportedServiceFamilies.Security]: "Security",
};

function getServiceFamilyName(family: number): string {
  return SERVICE_FAMILY_NAMES[family] ?? `Unknown(0x${family.toString(16).padStart(2, "0")})`;
}

function formatIpCapabilities(caps: number): string[] {
  const result: string[] = [];
  if (caps & 0x01) result.push("BootP");
  if (caps & 0x02) result.push("DHCP");
  if (caps & 0x04) result.push("AutoIP");
  return result.length > 0 ? result : ["Fixed"];
}

function formatIpAssignmentMethod(method: number): string {
  switch (method) {
    case 0x01:
      return "Manual";
    case 0x02:
      return "BootP";
    case 0x04:
      return "DHCP";
    case 0x08:
      return "AutoIP";
    default:
      return `Unknown(0x${method.toString(16).padStart(2, "0")})`;
  }
}

function ipToInt(ip: string): number {
  const [a, b, c, d] = ip.split(".").map(Number);
  return (((a << 24) >>> 0) | (b << 16) | (c << 8) | d) >>> 0;
}

function intToIp(num: number): string {
  return [(num >>> 24) & 0xff, (num >>> 16) & 0xff, (num >>> 8) & 0xff, num & 0xff].join(".");
}

/**
 * Expands a `/24`..`/32` IPv4 CIDR notation string into individual host IP addresses.
 * Returns `null` if the string is not a valid supported CIDR range.
 */
export function expandCidrHosts(cidr: string, maxHosts = 254): string[] | null {
  const match = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(cidr.trim());
  if (!match) return null;
  const baseIp = match[1];
  const prefix = Number(match[2]);
  if (!isValidIpv4(baseIp) || prefix < 24 || prefix > 32) {
    return null;
  }
  if (prefix === 32) return [baseIp];

  const mask = (~0 << (32 - prefix)) >>> 0;
  const network = (ipToInt(baseIp) & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const hosts: string[] = [];
  for (let addr = network + 1; addr < broadcast && hosts.length < maxHosts; addr++) {
    hosts.push(intToIp(addr >>> 0));
  }
  return hosts;
}

function expandInterfaceSubnetHosts(address: string, netmask: string, maxHosts = 254): string[] {
  if (!isValidIpv4(address) || !isValidIpv4(netmask)) return [];
  const maskInt = ipToInt(netmask);
  const hostBits = ~maskInt >>> 0;
  // Only auto-sweep /24 or smaller LAN subnets to avoid huge /16 scans
  if (hostBits === 0 || hostBits > 255) return [];
  const network = (ipToInt(address) & maskInt) >>> 0;
  const broadcast = (network | hostBits) >>> 0;
  const selfInt = ipToInt(address);
  const hosts: string[] = [];
  for (let addr = network + 1; addr < broadcast && hosts.length < maxHosts; addr++) {
    if (addr >>> 0 === selfInt) continue;
    hosts.push(intToIp(addr >>> 0));
  }
  return hosts;
}

function buildSearchSrps(options: KNXDiscoverOptions): { srps: SRP[]; hasUserFilters: boolean } {
  const srps: SRP[] = [...(options.srps ?? [])];
  let hasUserFilters = srps.length > 0;

  if (options.programmingModeOnly) {
    srps.push(SRP.selectByProgrammingMode(true));
    hasUserFilters = true;
  }
  if (options.macAddress) {
    srps.push(SRP.selectByMacAddress(options.macAddress, true));
    hasUserFilters = true;
  }
  if (options.minService) {
    srps.push(
      SRP.selectByService(options.minService.family, options.minService.version, options.minService.mandatory ?? true),
    );
    hasUserFilters = true;
  }

  if (options.requestDibs && options.requestDibs.length > 0) {
    srps.push(SRP.requestDibs(options.requestDibs, false));
    hasUserFilters = true;
  } else if (!srps.some((s) => s.type === SRPType.REQUEST_DIBS)) {
    // Request all known DIBs by default (optional M=0) so Core v2 servers return maximum info
    srps.push(SRP.requestDibs(ALL_DIB_TYPES, false));
  }

  return { srps, hasUserFilters };
}

function buildSearchPacket(serviceType: KNXnetIPServiceType, clientHPAI: HPAI, srps: SRP[]): Buffer {
  const body =
    serviceType === KNXnetIPServiceType.SEARCH_REQUEST_EXTENDED && srps.length > 0
      ? Buffer.concat([clientHPAI.toBuffer(), ...srps.map((s) => s.toBuffer())])
      : clientHPAI.toBuffer();
  const header = new KNXnetIPHeader(serviceType, KNXnetIPHeader.HEADER_SIZE_10 + body.length);
  return Buffer.concat([header.toBuffer(), body]);
}

function buildDescriptionPacket(clientHPAI: HPAI): Buffer {
  const body = clientHPAI.toBuffer();
  const header = new KNXnetIPHeader(
    KNXnetIPServiceType.DESCRIPTION_REQUEST,
    KNXnetIPHeader.HEADER_SIZE_10 + body.length,
  );
  return Buffer.concat([header.toBuffer(), body]);
}

function parseDiscoveryResponseIntoMap(
  msg: Buffer,
  discoveredDevices: Map<string, KNXDiscoveredDevice>,
  rinfo?: { address: string; port: number },
): boolean {
  const header = KNXnetIPHeader.fromBuffer(msg);
  const body = msg.subarray(KNXnetIPHeader.HEADER_SIZE_10);

  let ip = rinfo?.address ?? "0.0.0.0";
  let port = rinfo?.port ?? DEFAULT_KNX_PORT;
  let offset = 0;

  if (
    header.serviceType === KNXnetIPServiceType.SEARCH_RESPONSE ||
    header.serviceType === KNXnetIPServiceType.SEARCH_RESPONSE_EXTENDED
  ) {
    if (body.length < 8) return false;
    const hpaiLen = body.readUInt8(0);
    if (hpaiLen >= 8 && body.length >= hpaiLen) {
      const hpai = HPAI.fromBuffer(body);
      if (hpai.ipAddress !== "0.0.0.0") ip = hpai.ipAddress;
      if (hpai.port > 0) port = hpai.port;
    }
    offset = hpaiLen >= 8 ? hpaiLen : 8;
  } else if (header.serviceType === KNXnetIPServiceType.DESCRIPTION_RESPONSE) {
    offset = 0;
  } else {
    return false;
  }

  const deviceKey = `${ip}:${port}`;
  const entry: KNXDiscoveredDevice = discoveredDevices.get(deviceKey) ?? {
    ip,
    port,
    knxMediumRaw: 0,
    knxMedium: "Unknown",
    deviceStatusRaw: 0,
    deviceStatus: "Unknown",
    individualAddress: 0,
    individualAddressText: "0.0.0",
    projectInstallationId: 0,
    serialNumber: Buffer.alloc(6),
    serialNumberHex: "000000000000",
    routingMulticastAddress: "0.0.0.0",
    macAddress: "00:00:00:00:00:00",
    friendlyName: "",
  };

  let parsedAnyDib = false;

  while (offset + 2 <= body.length) {
    const dibLen = body.readUInt8(offset);
    if (dibLen < 2 || offset + dibLen > body.length) break;
    const dib = DIB.fromBuffer(body.subarray(offset, offset + dibLen));
    offset += dibLen;

    if (dib instanceof DeviceInformationDIB) {
      parsedAnyDib = true;
      entry.knxMediumRaw = dib.knxMedium;
      entry.knxMedium = MEDIUM_NAMES[dib.knxMedium] ?? `Unknown (${dib.knxMedium})`;
      entry.deviceStatusRaw = dib.deviceStatus;
      entry.deviceStatus =
        dib.deviceStatus === 1
          ? "Programmed"
          : dib.deviceStatus === 0
            ? "Not Programmed"
            : `Unknown (${dib.deviceStatus})`;
      entry.individualAddress = dib.individualAddress;
      entry.individualAddressText = KNXHelper.individualAddressToString(dib.individualAddress);
      entry.projectInstallationId = dib.projectInstallationId;
      entry.serialNumber = dib.serialNumber;
      entry.serialNumberHex = dib.serialNumber.toString("hex");
      entry.routingMulticastAddress = dib.routingMulticastAddress;
      entry.macAddress = dib.macAddress;
      if (dib.friendlyName || !entry.friendlyName) {
        entry.friendlyName = dib.friendlyName;
      }
    } else if (dib instanceof SupportedServicesDIB) {
      parsedAnyDib = true;
      const mappedServices = dib.services.map((s) => ({
        family: s.family,
        familyName: getServiceFamilyName(s.family),
        version: s.version,
      }));
      if (!entry.supportedServices || mappedServices.length >= entry.supportedServices.length) {
        entry.supportedServices = mappedServices;
      }
      entry.supportsTcp =
        Boolean(entry.supportsTcp) ||
        dib.services.some((s) => s.family === AllowedSupportedServiceFamilies.Core && s.version >= 2);
      entry.supportsSecurity =
        Boolean(entry.supportsSecurity) ||
        dib.services.some((s) => s.family === AllowedSupportedServiceFamilies.Security);
    } else if (dib instanceof IPConfigDIB) {
      parsedAnyDib = true;
      entry.ipConfig = {
        ipAddress: dib.ipAddress,
        subnetMask: dib.subnetMask,
        defaultGateway: dib.defaultGateway,
        ipCapabilities: dib.ipCapabilities,
        ipCapabilitiesText: formatIpCapabilities(dib.ipCapabilities),
        ipAssignmentMethod: dib.ipAssignmentMethod,
        ipAssignmentMethodText: formatIpAssignmentMethod(dib.ipAssignmentMethod),
      };
    } else if (dib instanceof IPCurrentConfigDIB) {
      parsedAnyDib = true;
      entry.ipCurrentConfig = {
        ipAddress: dib.ipAddress,
        subnetMask: dib.subnetMask,
        defaultGateway: dib.defaultGateway,
        dhcpServer: dib.dhcpServer,
        ipAssignmentMethod: dib.ipAssignmentMethod,
        ipAssignmentMethodText: formatIpAssignmentMethod(dib.ipAssignmentMethod),
      };
    } else if (dib instanceof KNXAddressesDIB) {
      parsedAnyDib = true;
      entry.knxAddresses = {
        individualAddress: dib.knxIndividualAddress,
        individualAddressText: KNXHelper.individualAddressToString(dib.knxIndividualAddress),
        additionalIndividualAddresses: dib.additionalIndividualAddresses,
        additionalIndividualAddressesText: dib.additionalIndividualAddresses.map((addr) =>
          KNXHelper.individualAddressToString(addr),
        ),
      };
    } else if (dib instanceof SecuredServiceFamiliesDIB) {
      parsedAnyDib = true;
      entry.securedServices = dib.services.map((s) => ({
        family: s.family,
        familyName: getServiceFamilyName(s.family),
        securityVersion: s.securityVersion,
      }));
      if (dib.services.length > 0) {
        entry.supportsSecurity = true;
      }
    } else if (dib instanceof TunnellingInfoDIB) {
      parsedAnyDib = true;
      entry.tunnellingInfo = {
        apduLength: dib.apduLength,
        slots: dib.slots.map((slot) => ({
          address: slot.address,
          addressText: KNXHelper.individualAddressToString(slot.address),
          usable: slot.status.usable,
          authorised: slot.status.authorised,
          free: slot.status.free,
        })),
      };
    } else if (dib instanceof ExtendedDeviceInformationDIB) {
      parsedAnyDib = true;
      const dd0 = dib.deviceDescriptorType0.value;
      entry.extendedDeviceInfo = {
        mediumStatus: dib.mediumStatus,
        mediumStatusText: dib.mediumStatus === 0 ? "Communication Possible" : "Communication Impossible",
        maximalLocalApduLength: dib.maximalLocalApduLength,
        deviceDescriptorType0: dd0,
        deviceDescriptorType0Hex: `0x${dd0.toString(16).toUpperCase().padStart(4, "0")}`,
        deviceDescriptorType0Name: DeviceDescriptorType0.describe(dd0),
      };
    } else if (dib instanceof MfrDataDIB) {
      parsedAnyDib = true;
      entry.manufacturerData = {
        manufacturerId: dib.manufacturerId,
        data: dib.data,
        dataHex: dib.data.toString("hex"),
      };
    }
  }

  if (parsedAnyDib) {
    discoveredDevices.set(deviceKey, entry);
  }
  return parsedAnyDib;
}

function mergeDiscoveredMaps(maps: Array<Map<string, KNXDiscoveredDevice>>): KNXDiscoveredDevice[] {
  const merged = new Map<string, KNXDiscoveredDevice>();
  for (const map of maps) {
    for (const [key, dev] of map.entries()) {
      const prev = merged.get(key);
      if (!prev) {
        merged.set(key, dev);
      } else {
        merged.set(key, {
          ...prev,
          ...dev,
          friendlyName: dev.friendlyName || prev.friendlyName,
          supportedServices:
            (dev.supportedServices?.length ?? 0) >= (prev.supportedServices?.length ?? 0)
              ? (dev.supportedServices ?? prev.supportedServices)
              : prev.supportedServices,
          securedServices: (dev.securedServices?.length ?? 0) > 0 ? dev.securedServices : prev.securedServices,
          tunnellingInfo: dev.tunnellingInfo ?? prev.tunnellingInfo,
          ipConfig: dev.ipConfig ?? prev.ipConfig,
          ipCurrentConfig: dev.ipCurrentConfig ?? prev.ipCurrentConfig,
          knxAddresses: dev.knxAddresses ?? prev.knxAddresses,
          extendedDeviceInfo: dev.extendedDeviceInfo ?? prev.extendedDeviceInfo,
          manufacturerData: dev.manufacturerData ?? prev.manufacturerData,
          supportsTcp: Boolean(prev.supportsTcp) || Boolean(dev.supportsTcp),
          supportsSecurity: Boolean(prev.supportsSecurity) || Boolean(dev.supportsSecurity),
        });
      }
    }
  }
  return Array.from(merged.values()).sort((a, b) => a.ip.localeCompare(b.ip) || a.port - b.port);
}

async function discoverOverTcp(
  targetIp: string,
  port: number,
  timeout: number,
  srps: SRP[],
): Promise<KNXDiscoveredDevice[]> {
  return new Promise<KNXDiscoveredDevice[]>((resolve, reject) => {
    const discoveredDevices = new Map<string, KNXDiscoveredDevice>();
    const reader = new TcpFrameReader();
    let settled = false;
    const socket = net.createConnection({ host: targetIp, port });

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(Array.from(discoveredDevices.values()));
    };

    const timer = setTimeout(() => finish(), timeout);

    socket.once("connect", () => {
      socket.write(buildSearchPacket(KNXnetIPServiceType.SEARCH_REQUEST_EXTENDED, HPAI.NULL_TCP_HPAI, srps));
    });

    socket.on("data", (chunk) => {
      try {
        const frames = reader.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        for (const frame of frames) {
          parseDiscoveryResponseIntoMap(frame, discoveredDevices, { address: targetIp, port });
          if (discoveredDevices.size > 0) {
            finish();
            return;
          }
        }
      } catch {
        // Ignore malformed frames
      }
    });

    socket.once("close", () => finish());
    socket.once("error", (err) => finish(err));
  });
}

async function probeUdpTargets(params: {
  targets: string[];
  port: number;
  bindIp?: string;
  timeoutMs: number;
  includeLegacySearch: boolean;
  useExtended: boolean;
  srps: SRP[];
  sendDescription: boolean;
  earlyResolveOnFirst?: boolean;
}): Promise<Map<string, KNXDiscoveredDevice>> {
  const discoveredDevices = new Map<string, KNXDiscoveredDevice>();
  if (params.targets.length === 0) return discoveredDevices;

  return new Promise<Map<string, KNXDiscoveredDevice>>((resolve) => {
    const socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
    let settled = false;
    let earlyTimer: NodeJS.Timeout | null = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (earlyTimer) clearTimeout(earlyTimer);
      try {
        socket.close();
      } catch {
        // Ignore already-closed socket
      }
      resolve(discoveredDevices);
    };

    socket.on("message", (msg: Buffer, rinfo: dgram.RemoteInfo) => {
      try {
        const ok = parseDiscoveryResponseIntoMap(msg, discoveredDevices, rinfo);
        if (ok && params.earlyResolveOnFirst && !earlyTimer) {
          const graceMs = Math.min(350, Math.max(50, Math.floor(params.timeoutMs * 0.5)));
          earlyTimer = setTimeout(finish, graceMs);
        }
      } catch {
        // Ignore parsing errors for individual packets
      }
    });

    const timer = setTimeout(finish, params.timeoutMs);
    socket.on("error", () => finish());

    const isLoopbackOnly = params.targets.length === 1 && params.targets[0] === "127.0.0.1";
    const bindHost =
      params.bindIp && isValidIpv4(params.bindIp) ? params.bindIp : isLoopbackOnly ? "127.0.0.1" : undefined;

    socket.bind(0, bindHost, () => {
      try {
        const localPort = socket.address().port;
        const advertisedIp = bindHost ?? (isLoopbackOnly ? "127.0.0.1" : getNetworkInfo().address);
        const clientHPAI = new HPAI(HostProtocolCode.IPV4_UDP, advertisedIp, localPort);

        socket.setBroadcast(true);
        if (params.includeLegacySearch || params.useExtended) {
          try {
            socket.setMulticastTTL(128);
            if (bindHost && bindHost !== "127.0.0.1") {
              socket.setMulticastInterface(bindHost);
            }
          } catch {
            // Ignore on interfaces without multicast support
          }
        }

        const legacyPacket = params.includeLegacySearch
          ? buildSearchPacket(KNXnetIPServiceType.SEARCH_REQUEST, clientHPAI, [])
          : null;
        const extendedPacket = params.useExtended
          ? buildSearchPacket(KNXnetIPServiceType.SEARCH_REQUEST_EXTENDED, clientHPAI, params.srps)
          : null;
        const descPacket = params.sendDescription ? buildDescriptionPacket(clientHPAI) : null;
        const descNatPacket =
          params.sendDescription && params.targets.length <= 4 ? buildDescriptionPacket(HPAI.NULL_HPAI) : null;

        for (const targetIp of params.targets) {
          if (legacyPacket) {
            socket.send(legacyPacket, params.port, targetIp);
          }
          if (extendedPacket) {
            socket.send(extendedPacket, params.port, targetIp);
          }
          if (descPacket) {
            socket.send(descPacket, params.port, targetIp);
          }
          if (descNatPacket) {
            socket.send(descNatPacket, params.port, targetIp);
          }
        }
      } catch {
        finish();
      }
    });
  });
}

/**
 * Discovers KNXnet/IP servers using `SEARCH_REQUEST`, `SEARCH_REQUEST_EXTENDED` (with SRPs),
 * and optionally `DESCRIPTION_REQUEST` (unicast / CIDR / `/24` LAN fallback), returning all available
 * Device, Service, IP, Address, Tunnelling and Security information.
 */
export async function discoverKnxDevices(options: KNXDiscoverOptions = {}): Promise<KNXDiscoveredDevice[]> {
  const transport = options.transport ?? "UDP";
  const parsedPort = Number(options.port);
  const port = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : DEFAULT_KNX_PORT;
  const parsedTimeout = Number(options.timeout);
  const timeout = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? Math.round(parsedTimeout) : 3000;
  const { srps, hasUserFilters } = buildSearchSrps(options);

  // Case 1: Explicit TCP unicast discovery
  if (transport === "TCP") {
    const targetIp = (
      options.ip ?? (options.ipMulticast && options.ipMulticast !== DEFAULT_MULTICAST_IP ? options.ipMulticast : "")
    ).trim();
    if (!targetIp || !isValidIpv4(targetIp) || isMulticastIpv4(targetIp)) {
      throw new Error("Target unicast IP (`options.ip`) is required for TCP SEARCH_REQUEST_EXTENDED");
    }
    return discoverOverTcp(targetIp, port, timeout, srps);
  }

  const target = (options.ip ?? options.ipMulticast ?? DEFAULT_MULTICAST_IP).trim() || DEFAULT_MULTICAST_IP;
  const ipLocal = options.ipLocal && isValidIpv4(options.ipLocal.trim()) ? options.ipLocal.trim() : undefined;
  const useExtended = options.useExtended ?? true;
  const includeLegacySearch = options.includeLegacySearch ?? !hasUserFilters;
  const sendDescription = options.useDescription ?? !hasUserFilters;

  // Case 2: CIDR range (e.g. 192.168.0.0/24)
  const cidrHosts = expandCidrHosts(target);
  if (cidrHosts && cidrHosts.length > 0) {
    const res = await probeUdpTargets({
      targets: cidrHosts,
      port,
      bindIp: ipLocal,
      timeoutMs: timeout,
      includeLegacySearch: false,
      useExtended: hasUserFilters ? useExtended : false,
      srps,
      sendDescription,
    });
    return mergeDiscoveredMaps([res]);
  }

  // Invalid IPv4 target
  if (!isValidIpv4(target)) {
    return [];
  }

  // Case 3: Single unicast IPv4 (e.g. 192.168.0.218 or 127.0.0.1)
  if (!isMulticastIpv4(target) && !isBroadcastIpv4(target)) {
    const res = await probeUdpTargets({
      targets: [target],
      port,
      bindIp: ipLocal,
      timeoutMs: timeout,
      includeLegacySearch,
      useExtended,
      srps,
      sendDescription,
      earlyResolveOnFirst: options.earlyResolveOnFirst ?? true,
    });
    return mergeDiscoveredMaps([res]);
  }

  // Case 4: Multicast (default 224.0.23.12 or custom 224.x-239.x) or Broadcast
  const candidateIfaces = listCandidateLocalInterfaces();
  const useAllInterfaces = options.allInterfaces ?? true;
  const selectedIfaces: LocalIpv4Interface[] = ipLocal
    ? [
        candidateIfaces.find((i) => i.address === ipLocal) ?? {
          name: "custom",
          address: ipLocal,
          netmask: "255.255.255.0",
          mac: "00:00:00:00:00:00",
          isVirtualOrVpn: false,
        },
      ]
    : useAllInterfaces
      ? candidateIfaces
      : [];

  const allowSubnetFallback = options.subnetFallback === true && !hasUserFilters;
  const isCustomMulticast = isMulticastIpv4(target) && target !== DEFAULT_MULTICAST_IP;
  const multicastTimeout = allowSubnetFallback ? Math.min(timeout, 1500) : timeout;

  const runMulticastSearch = async (): Promise<Array<Map<string, KNXDiscoveredDevice>>> => {
    if (selectedIfaces.length > 0) {
      return Promise.all(
        selectedIfaces.map((iface) =>
          probeUdpTargets({
            targets: [target],
            port,
            bindIp: iface.address,
            timeoutMs: multicastTimeout,
            includeLegacySearch,
            useExtended,
            srps,
            sendDescription: false,
          }),
        ),
      );
    }
    return [
      await probeUdpTargets({
        targets: [target],
        port,
        timeoutMs: multicastTimeout,
        includeLegacySearch,
        useExtended,
        srps,
        sendDescription: false,
      }),
    ];
  };

  const runSubnetFallback = async (): Promise<Array<Map<string, KNXDiscoveredDevice>>> => {
    const fallbackIfaces = selectedIfaces.length > 0 ? selectedIfaces : candidateIfaces;
    const lanIfaces = fallbackIfaces.filter((iface) => Boolean(ipLocal) || !iface.isVirtualOrVpn);
    const fallbackTimeout = Math.max(1200, Math.min(timeout, 2500));

    const rawMaps = await Promise.all(
      lanIfaces.map((iface) => {
        const hosts = expandInterfaceSubnetHosts(iface.address, iface.netmask);
        if (hosts.length === 0) {
          return Promise.resolve(new Map<string, KNXDiscoveredDevice>());
        }
        return probeUdpTargets({
          targets: hosts,
          port,
          bindIp: iface.address,
          timeoutMs: fallbackTimeout,
          includeLegacySearch: false,
          useExtended: false,
          srps: [],
          sendDescription: true,
        });
      }),
    );

    if (!isCustomMulticast) {
      return rawMaps;
    }

    // For custom multicast groups (e.g. 224.0.23.156), keep only gateways advertising that exact routingMulticastAddress
    return rawMaps.map((m) => {
      const filtered = new Map<string, KNXDiscoveredDevice>();
      for (const [key, dev] of m.entries()) {
        if (dev.routingMulticastAddress === target) {
          filtered.set(key, dev);
        }
      }
      return filtered;
    });
  };

  if (isCustomMulticast && allowSubnetFallback) {
    const [multicastMaps, fallbackMaps] = await Promise.all([runMulticastSearch(), runSubnetFallback()]);
    return mergeDiscoveredMaps([...multicastMaps, ...fallbackMaps]);
  }

  const multicastMaps = await runMulticastSearch();
  const multicastFound = mergeDiscoveredMaps(multicastMaps);
  if (multicastFound.length > 0 || !allowSubnetFallback) {
    return multicastFound;
  }

  const fallbackMaps = await runSubnetFallback();
  return mergeDiscoveredMaps(fallbackMaps);
}
