import dgram from "dgram";
import net from "node:net";
import os from "node:os";
import { EventEmitter } from "events";
import * as hid from "node-hid";
import {
  APCI,
  APCIEnum,
  APDU,
  CEMI,
  CEMIInstance,
  ControlField,
  discoverKnxDevices,
  expandCidrHosts,
  ExtendedControlField,
  KNXnetIPServer,
  KNXServerState,
  KNXService,
  KNXTunneling,
  KNXUSBConnection,
  KNXUSBState,
  listCandidateLocalInterfaces,
  Router,
  TPCI,
  TPCIType,
  TPDU,
} from "../src";
import { KNXnetIPHeader } from "../src/core/KNXnetIPHeader";
import {
  DeviceInformationDIB,
  HPAI,
  SecuredServiceFamiliesDIB,
  SupportedServicesDIB,
} from "../src/core/KNXnetIPStructures";
import {
  AllowedSupportedServiceFamilies,
  HostProtocolCode,
  KNXMedium,
  KNXnetIPServiceType,
} from "../src/core/enum/KNXnetIPEnum";

jest.mock("node-hid", () => {
  const actual = jest.requireActual("node-hid");
  return {
    ...actual,
    devices: jest.fn(),
    HID: jest.fn(),
  };
});

function buildDeviceInfoDib(name: string, ia = 0x1105): DeviceInformationDIB {
  return new DeviceInformationDIB(
    KNXMedium.TP1,
    1,
    ia,
    0,
    Buffer.from("007100aabbcc", "hex"),
    "224.0.23.12",
    "aa:bb:cc:dd:ee:01",
    name,
  );
}

function buildUsbHidResponse(payload: Buffer, protocolId: number, emiId: number): Buffer {
  const transferHeader = Buffer.from([
    0x00,
    0x08,
    (payload.length >> 8) & 0xff,
    payload.length & 0xff,
    protocolId,
    emiId,
    0x00,
    0x00,
  ]);
  const transfer = Buffer.concat([transferHeader, payload]);
  const report = Buffer.alloc(64, 0);
  report[0] = 0x01;
  report[1] = 0x13; // seq=1, single packet (0x03)
  report[2] = transfer.length;
  transfer.copy(report, 3);
  return report;
}

describe("KNXDiscovery enhancements", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("expandCidrHosts expands /24../32 ranges and rejects unsupported prefixes", () => {
    expect(expandCidrHosts("192.168.1.50/32")).toEqual(["192.168.1.50"]);
    expect(expandCidrHosts("192.168.1.0/30")).toEqual(["192.168.1.1", "192.168.1.2"]);
    expect(expandCidrHosts("10.0.0.0/24")).toHaveLength(254);
    expect(expandCidrHosts("10.0.0.0/16")).toBeNull();
    expect(expandCidrHosts("not-a-cidr")).toBeNull();
  });

  test("listCandidateLocalInterfaces skips container bridges and orders LAN ahead of VPN", () => {
    jest.spyOn(os, "networkInterfaces").mockReturnValue({
      lo: [
        {
          address: "127.0.0.1",
          netmask: "255.0.0.0",
          family: "IPv4",
          mac: "00:00:00:00:00:00",
          internal: true,
          cidr: "127.0.0.1/8",
        },
      ],
      docker0: [
        {
          address: "172.17.0.1",
          netmask: "255.255.0.0",
          family: "IPv4",
          mac: "02:42:00:00:00:01",
          internal: false,
          cidr: "172.17.0.1/16",
        },
      ],
      "br-abc123": [
        {
          address: "172.18.0.1",
          netmask: "255.255.0.0",
          family: "IPv4",
          mac: "02:42:00:00:00:02",
          internal: false,
          cidr: "172.18.0.1/16",
        },
      ],
      zt0: [
        {
          address: "10.147.20.5",
          netmask: "255.255.255.0",
          family: "IPv4",
          mac: "00:11:22:33:44:55",
          internal: false,
          cidr: "10.147.20.5/24",
        },
      ],
      eth0: [
        {
          address: "192.168.1.10",
          netmask: "255.255.255.0",
          family: "IPv4",
          mac: "aa:bb:cc:dd:ee:ff",
          internal: false,
          cidr: "192.168.1.10/24",
        },
      ],
    });

    const list = listCandidateLocalInterfaces();
    expect(list.map((i) => i.name)).toEqual(["eth0", "zt0"]);
    expect(list[0].isVirtualOrVpn).toBe(false);
    expect(list[1].isVirtualOrVpn).toBe(true);
  });

  test("discovers gateways answering only DESCRIPTION_REQUEST (0x0203 -> 0x0204) and resolves early on unicast", async () => {
    const responder = dgram.createSocket("udp4");
    await new Promise<void>((resolve) => responder.bind(0, "127.0.0.1", resolve));
    const port = responder.address().port;

    responder.on("message", (msg, rinfo) => {
      const hdr = KNXnetIPHeader.fromBuffer(msg);
      if (hdr.serviceType !== KNXnetIPServiceType.DESCRIPTION_REQUEST) return;

      const devDib = buildDeviceInfoDib("DescOnlyGateway", 0x110a).toBuffer();
      const suppDib = new SupportedServicesDIB([
        { family: AllowedSupportedServiceFamilies.Core, version: 2 },
        { family: AllowedSupportedServiceFamilies.Tunnelling, version: 2 },
      ]).toBuffer();
      const secDib = new SecuredServiceFamiliesDIB([
        { family: AllowedSupportedServiceFamilies.Tunnelling, securityVersion: 1 },
      ]).toBuffer();

      const body = Buffer.concat([devDib, suppDib, secDib]);
      const respHeader = new KNXnetIPHeader(
        KNXnetIPServiceType.DESCRIPTION_RESPONSE,
        KNXnetIPHeader.HEADER_SIZE_10 + body.length,
      );
      responder.send(Buffer.concat([respHeader.toBuffer(), body]), rinfo.port, rinfo.address);
    });

    try {
      const started = Date.now();
      const devices = await discoverKnxDevices({
        ip: "127.0.0.1",
        port,
        timeout: 4000,
      });
      const elapsed = Date.now() - started;

      expect(elapsed).toBeLessThan(1500);
      expect(devices).toHaveLength(1);
      expect(devices[0].ip).toBe("127.0.0.1");
      expect(devices[0].port).toBe(port);
      expect(devices[0].friendlyName).toBe("DescOnlyGateway");
      expect(devices[0].individualAddressText).toBe("1.1.10");
      expect(devices[0].supportsTcp).toBe(true);
      expect(devices[0].supportsSecurity).toBe(true);
      expect(devices[0].securedServices).toEqual([
        { family: AllowedSupportedServiceFamilies.Tunnelling, familyName: "Tunnelling", securityVersion: 1 },
      ]);

      // CIDR /32 also discovers the host via DESCRIPTION_REQUEST
      const cidrDevices = await KNXTunneling.discover({
        ip: "127.0.0.1/32",
        port,
        timeout: 250,
      });
      expect(cidrDevices).toHaveLength(1);
      expect(cidrDevices[0].friendlyName).toBe("DescOnlyGateway");
    } finally {
      responder.close();
    }
  });

  test("falls back to rinfo address/port when SEARCH_RESPONSE contains NAT HPAI 0.0.0.0:0", async () => {
    const responder = dgram.createSocket("udp4");
    await new Promise<void>((resolve) => responder.bind(0, "127.0.0.1", resolve));
    const port = responder.address().port;

    responder.on("message", (msg, rinfo) => {
      const hdr = KNXnetIPHeader.fromBuffer(msg);
      if (hdr.serviceType !== KNXnetIPServiceType.SEARCH_REQUEST) return;

      const hpai = new HPAI(HostProtocolCode.IPV4_UDP, "0.0.0.0", 0).toBuffer();
      const devDib = buildDeviceInfoDib("NatGateway", 0x1203).toBuffer();
      const body = Buffer.concat([hpai, devDib]);
      const respHeader = new KNXnetIPHeader(
        KNXnetIPServiceType.SEARCH_RESPONSE,
        KNXnetIPHeader.HEADER_SIZE_10 + body.length,
      );
      responder.send(Buffer.concat([respHeader.toBuffer(), body]), rinfo.port, rinfo.address);
    });

    try {
      const devices = await discoverKnxDevices({
        ip: "127.0.0.1",
        port,
        timeout: 400,
        useDescription: false,
      });
      expect(devices).toHaveLength(1);
      expect(devices[0].ip).toBe("127.0.0.1");
      expect(devices[0].port).toBe(port);
      expect(devices[0].friendlyName).toBe("NatGateway");
      expect(devices[0].individualAddressText).toBe("1.2.3");
    } finally {
      responder.close();
    }
  });
});

describe("Router link lifecycle & cloned sourceAddress sends", () => {
  test("auto-restores reconnected links without duplicating listeners and cleans up on unregister/disconnect", () => {
    const router = new Router({ individualAddress: "1.1.0", logOptions: { enabled: false } });
    const usb = new KNXUSBConnection({ individualAddress: "1.1.1", logOptions: { enabled: false } });
    const tun = new KNXTunneling({
      ip: "127.0.0.1",
      port: 3671,
      individualAddress: "1.1.2",
      logOptions: { enabled: false },
    });

    try {
      const usbKey = router.addLink(usb);
      const tunKey = router.addLink(tun);
      expect(usb.listenerCount("indication")).toBe(1);
      expect(usb.listenerCount("disconnected")).toBe(1);
      expect(usb.listenerCount("connected")).toBe(1);

      // Re-adding exact same link is idempotent
      expect(router.addLink(usb)).toBe(usbKey);
      expect(usb.listenerCount("indication")).toBe(1);

      // Disconnect removes active routing link but retains reconnect listener
      usb.emit("disconnected");
      expect(router.links.has(usbKey)).toBe(false);
      expect(router.links.has(tunKey)).toBe(true);

      // Reconnecting auto-restores link in router.links with zero extra listeners
      usb.emit("connected");
      expect(router.links.has(usbKey)).toBe(true);
      expect(usb.listenerCount("indication")).toBe(1);

      // Explicit unregisterLink detaches all listeners
      router.unregisterLink(usbKey);
      expect(router.links.has(usbKey)).toBe(false);
      expect(usb.listenerCount("indication")).toBe(0);
      expect(usb.listenerCount("connected")).toBe(0);
      expect(usb.listenerCount("disconnected")).toBe(0);
      expect(() => router.unregisterLink(usbKey)).toThrow(/not yet registered/i);

      // Disconnecting router detaches listeners even for offline links
      tun.emit("disconnected");
      expect(router.links.has(tunKey)).toBe(false);
      router.disconnect();
      expect(tun.listenerCount("indication")).toBe(0);
      expect(tun.listenerCount("connected")).toBe(0);
    } finally {
      router.disconnect();
    }
  });

  test("Router.send(cemi, true) and writeGroupRaw clone CEMI per link so concurrent sends keep distinct sourceAddresses", async () => {
    const router = new Router({ individualAddress: "1.1.0", logOptions: { enabled: false } });
    const usb = new KNXUSBConnection({ individualAddress: "1.1.10", logOptions: { enabled: false } });
    const tun = new KNXTunneling({
      ip: "127.0.0.1",
      port: 3671,
      individualAddress: "1.1.20",
      logOptions: { enabled: false },
    });

    const sentFrames: Array<{ link: string; frame: CEMIInstance; srcAfterDelay: string }> = [];
    jest.spyOn(usb, "send").mockImplementation(async (frame: any) => {
      await new Promise((r) => setTimeout(r, 15));
      sentFrames.push({ link: "usb", frame, srcAfterDelay: frame.sourceAddress });
    });
    jest.spyOn(tun, "send").mockImplementation(async (frame: any) => {
      await new Promise((r) => setTimeout(r, 5));
      sentFrames.push({ link: "tun", frame, srcAfterDelay: frame.sourceAddress });
    });

    try {
      router.addLink(usb);
      router.addLink(tun);

      const tpci = new TPCI(TPCIType.T_DATA_GROUP_PDU);
      const payload = Buffer.from([1]);
      const origCemi = new CEMI.DataLinkLayerCEMI["L_Data.req"](
        null,
        new ControlField(0xbc),
        new ExtendedControlField(0xe0),
        "0.0.0",
        "1/2/3",
        new TPDU(
          tpci,
          new APDU(tpci, new APCI(APCIEnum.A_GroupValue_Write_Protocol_Data_Unit), payload, true),
          payload,
        ),
      );

      await router.send(origCemi, true);

      // Original caller CEMI was NOT mutated
      expect(origCemi.sourceAddress).toBe("0.0.0");
      expect(sentFrames.find((f) => f.link === "usb")?.srcAfterDelay).toBe("1.1.10");
      expect(sentFrames.find((f) => f.link === "tun")?.srcAfterDelay).toBe("1.1.20");
      expect(sentFrames[0].frame).not.toBe(sentFrames[1].frame);

      sentFrames.length = 0;
      await router.writeGroupRaw("2/3/4", Buffer.from([0x7f]), false);
      expect(sentFrames).toHaveLength(2);
      expect((sentFrames[0].frame as any).destinationAddress).toBe("2/3/4");
      expect((sentFrames[0].frame as any).TPDU.apdu.data).toEqual(Buffer.from([0x7f]));
    } finally {
      router.disconnect();
    }
  });
});

describe("KNXUSBConnection autoReconnect FSM", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("retries up to maxReconnectAttempts and transitions to FAULTED when device stays missing", async () => {
    (hid.devices as jest.Mock).mockReturnValue([]);

    const usb = new KNXUSBConnection({
      autoReconnect: true,
      maxReconnectAttempts: 2,
      reconnectDelay: 25,
      logOptions: { enabled: false },
    });

    const attempts: number[] = [];
    usb.on("reconnecting", (ev) => attempts.push(ev.attempt));

    await expect(usb.connect()).rejects.toThrow(/Max reconnection attempts \(2\) exceeded/i);
    expect(attempts).toEqual([1, 2]);
    expect(usb.connectionState).toBe(KNXUSBState.FAULTED);
    usb.disconnect();
  });

  test("recovers automatically when USB device is plugged in on retry and after runtime HID error", async () => {
    let available = false;
    let activeMockHid: (EventEmitter & { write: jest.Mock; close: jest.Mock }) | null = null;

    (hid.devices as jest.Mock).mockImplementation(() =>
      available ? [{ vendorId: 0x28c2, productId: 0x0002, path: "/dev/knx-mock", product: "Zennio USB" }] : [],
    );

    (hid.HID as unknown as jest.Mock).mockImplementation(() => {
      const dev = Object.assign(new EventEmitter(), {
        write: jest.fn((report: number[]) => {
          const buf = Buffer.from(report);
          // Respond to EMI discovery (protocolId=0x0f, emiId=0x01, feature=0x01)
          if (buf[7] === 0x0f && buf[8] === 0x01 && buf[11] === 0x01) {
            setImmediate(() => {
              dev.emit("data", buildUsbHidResponse(Buffer.from([0x01, 0x00, 0x04]), 0x0f, 0x02));
            });
          }
        }),
        close: jest.fn(),
      });
      activeMockHid = dev;
      return dev;
    });

    const usb = new KNXUSBConnection({
      individualAddress: "1.1.50",
      autoReconnect: true,
      maxReconnectAttempts: 5,
      reconnectDelay: 30,
      logOptions: { enabled: false },
    });

    const states: string[] = [];
    usb.on("reconnecting", () => {
      states.push("reconnecting");
      // Plug in USB device right before retry #1 fires
      available = true;
    });
    usb.on("connected", () => states.push("connected"));
    usb.on("disconnected", () => states.push("disconnected"));

    try {
      await usb.connect();
      expect(usb.connectionState).toBe(KNXUSBState.CONNECTED);
      expect(states).toEqual(["reconnecting", "connected"]);

      // Simulate runtime USB unplug error -> reconnect -> recover
      const reconnected = new Promise<void>((resolve) => usb.once("connected", resolve));
      activeMockHid!.emit("error", new Error("USB device detached"));
      expect(usb.connectionState).toBe(KNXUSBState.RECONNECTING);
      await reconnected;
      expect(usb.connectionState).toBe(KNXUSBState.CONNECTED);
      expect(states).toContain("disconnected");
    } finally {
      usb.disconnect();
    }
  });
});

describe("KNXnetIPServer autoReconnect FSM", () => {
  test("retries when TCP port is temporarily occupied and reaches RUNNING once released", async () => {
    const blocker = net.createServer();
    await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
    const blockedPort = (blocker.address() as net.AddressInfo).port;

    const server = new KNXnetIPServer({
      ip: "127.0.0.1",
      localIp: "127.0.0.1",
      tcpHost: "127.0.0.1",
      port: 0,
      tcp: true,
      tcpPort: blockedPort,
      autoReconnect: true,
      maxReconnectAttempts: 5,
      reconnectDelay: 40,
      logOptions: { enabled: false },
    });

    const attempts: number[] = [];
    server.on("reconnecting", (ev) => {
      attempts.push(ev.attempt);
      if (ev.attempt === 1) {
        blocker.close();
      }
    });

    try {
      await server.connect();
      expect(server.connectionState).toBe(KNXServerState.RUNNING);
      expect(server.tcpListeningPort).toBe(blockedPort);
      expect(attempts.length).toBeGreaterThanOrEqual(1);
    } finally {
      server.disconnect();
      try {
        blocker.close();
      } catch {
        // already closed
      }
    }
  });

  test("transitions to FAULTED when port remains occupied beyond maxReconnectAttempts", async () => {
    const blocker = net.createServer();
    await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
    const blockedPort = (blocker.address() as net.AddressInfo).port;

    const server = new KNXnetIPServer({
      ip: "127.0.0.1",
      localIp: "127.0.0.1",
      tcpHost: "127.0.0.1",
      port: 0,
      tcp: true,
      tcpPort: blockedPort,
      autoReconnect: true,
      maxReconnectAttempts: 2,
      reconnectDelay: 25,
      logOptions: { enabled: false },
    });

    try {
      await expect(server.connect()).rejects.toThrow(/Max reconnection attempts \(2\) exceeded/i);
      expect(server.connectionState).toBe(KNXServerState.FAULTED);
    } finally {
      server.disconnect();
      blocker.close();
    }
  });
});

describe("KNXService.writeGroupRaw", () => {
  test("encodes short and long raw buffers cleanly via send()", async () => {
    class MockService extends KNXService {
      public sent: CEMIInstance[] = [];
      async connect(): Promise<void> {}
      disconnect(): void {}
      async send(data: Buffer | CEMIInstance): Promise<void> {
        if (!Buffer.isBuffer(data)) this.sent.push(data);
      }
      get connectionState(): string {
        return "CONNECTED";
      }
    }

    const svc = new MockService({ individualAddress: "1.2.3" } as any);
    await svc.writeGroupRaw("1/0/1", Buffer.from([1]), true);
    await svc.writeGroupRaw("1/0/2", Buffer.from([0x10]), false);

    expect(svc.sent).toHaveLength(2);
    expect((svc.sent[0] as any).sourceAddress).toBe("1.2.3");
    expect((svc.sent[0] as any).destinationAddress).toBe("1/0/1");
    expect((svc.sent[0] as any).TPDU.apdu.data).toEqual(Buffer.from([1]));
    expect((svc.sent[1] as any).destinationAddress).toBe("1/0/2");
    expect((svc.sent[1] as any).TPDU.apdu.data).toEqual(Buffer.from([0x10]));
  });
});
