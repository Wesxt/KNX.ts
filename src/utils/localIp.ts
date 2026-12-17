import os from "os";

export interface LocalIpv4Interface {
  name: string;
  address: string;
  netmask: string;
  mac: string;
  isVirtualOrVpn: boolean;
}

export function isValidIpv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (!/^\d{1,3}$/.test(p)) return false;
    const n = Number(p);
    return n >= 0 && n <= 255;
  });
}

export function isMulticastIpv4(ip: string): boolean {
  if (!isValidIpv4(ip)) return false;
  const firstOctet = Number(ip.split(".")[0]);
  return firstOctet >= 224 && firstOctet <= 239;
}

export function isBroadcastIpv4(ip: string): boolean {
  return ip === "255.255.255.255" || (isValidIpv4(ip) && ip.endsWith(".255"));
}

/**
 * Lists non-internal IPv4 interfaces suitable for KNXnet/IP discovery and routing.
 * Skips loopback and container/hypervisor virtual bridges (`docker*`, `br-*`, `veth*`, etc.)
 * and sorts physical LAN interfaces ahead of VPN/tunnel interfaces (`zt*`, `tun*`, `wg*`, etc.).
 */
export function listCandidateLocalInterfaces(): LocalIpv4Interface[] {
  const raw = os.networkInterfaces();
  const candidates: LocalIpv4Interface[] = [];

  for (const [name, entries] of Object.entries(raw)) {
    if (!entries) continue;
    const lower = name.toLowerCase();
    if (
      lower === "lo" ||
      lower.startsWith("docker") ||
      lower.startsWith("br-") ||
      lower.startsWith("veth") ||
      lower.startsWith("virbr") ||
      lower.startsWith("cni") ||
      lower.startsWith("flannel") ||
      lower.startsWith("cali") ||
      lower.startsWith("kube")
    ) {
      continue;
    }

    const isVirtualOrVpn =
      lower.startsWith("zt") ||
      lower.startsWith("tun") ||
      lower.startsWith("tap") ||
      lower.startsWith("wg") ||
      lower.startsWith("tailscale");

    for (const info of entries) {
      if (info.family === "IPv4" && !info.internal && isValidIpv4(info.address)) {
        candidates.push({
          name,
          address: info.address,
          netmask: info.netmask,
          mac: info.mac,
          isVirtualOrVpn,
        });
      }
    }
  }

  candidates.sort((a, b) => Number(a.isVirtualOrVpn) - Number(b.isVirtualOrVpn));
  return candidates;
}

export function getLocalIP(): string {
  const candidates = listCandidateLocalInterfaces();
  if (candidates.length > 0) {
    return candidates[0].address;
  }

  const networkInterfaces = os.networkInterfaces();
  for (const interfaceName in networkInterfaces) {
    const interfaces = networkInterfaces[interfaceName];
    if (!interfaces) continue;
    for (const net of interfaces) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }

  return "localhost";
}

export function getLocalMac(): string {
  const info = getNetworkInfo();
  return info.mac;
}

export function getNetworkInfo(): { address: string; netmask: string; mac: string } {
  const candidates = listCandidateLocalInterfaces();
  if (candidates.length > 0) {
    const best = candidates[0];
    return {
      address: best.address,
      netmask: best.netmask,
      mac: best.mac,
    };
  }

  const networkInterfaces = os.networkInterfaces();
  for (const interfaceName in networkInterfaces) {
    const interfaces = networkInterfaces[interfaceName];
    if (!interfaces) continue;
    for (const net of interfaces) {
      if (net.family === "IPv4" && !net.internal) {
        return {
          address: net.address,
          netmask: net.netmask,
          mac: net.mac,
        };
      }
    }
  }

  return {
    address: "0.0.0.0",
    netmask: "0.0.0.0",
    mac: "00:00:00:00:00:00",
  };
}
