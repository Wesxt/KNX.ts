import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

class MockSerialPort extends EventEmitter {
  public static lastInstance: MockSerialPort | null = null;
  public isOpen = false;
  public written: Buffer[] = [];

  constructor(public config: any) {
    super();
    MockSerialPort.lastInstance = this;
  }

  open(cb?: (err?: Error | null) => void) {
    this.isOpen = true;
    cb?.(null);
  }

  write(data: number[] | Buffer, cb?: (err?: Error | null) => void) {
    this.written.push(Buffer.isBuffer(data) ? Buffer.from(data) : Buffer.from(data));
    cb?.(null);
    return true;
  }

  close(cb?: (err?: Error | null) => void) {
    this.isOpen = false;
    cb?.(null);
  }
}

jest.mock("serialport", () => ({
  SerialPort: MockSerialPort,
}));

import {
  APCI,
  APCIEnum,
  APDU,
  AddressType,
  CEMI,
  ControlField,
  ExtendedControlField,
  KnxDataSecure,
  TPCI,
  TPCIType,
  TPDU,
  TPUARTConnection,
  TcpFrameReader,
  buildSADataPdu,
  ccmDecrypt,
  ccmEncrypt,
  decryptSADataPdu,
} from "../src";
import { TunnelConnection } from "../src/connection/TunnelConnection";
import { HPAI } from "../src/core/KNXnetIPStructures";
import { KNXLayer, KNXnetIPServiceType } from "../src/core/enum/KNXnetIPEnum";
import { Logger } from "../src/utils/Logger";

function makeTp1Frame(payloadWithoutFcs: number[]): Buffer {
  let xor = 0;
  for (const b of payloadWithoutFcs) xor ^= b;
  return Buffer.from([...payloadWithoutFcs, (xor ^ 0xff) & 0xff]);
}

describe("Gate 2 Challenger C1 Probes", () => {
  test("TPUART Receiver burst of back-to-back varying-length frames preserves raw_frame snapshots", () => {
    jest.useFakeTimers();
    try {
      const conn = new TPUARTConnection({ path: "/dev/mock-tpuart-burst" });
      const port = MockSerialPort.lastInstance!;
      expect(port).not.toBeNull();

      const received: Buffer[] = [];
      const expected: Buffer[] = [];
      const snapshots: Buffer[] = [];

      conn.on("raw_frame", (frame: Buffer) => {
        received.push(frame);
        snapshots.push(Buffer.from(frame));
      });

      const chunks: Buffer[] = [];
      for (let i = 0; i < 200; i++) {
        const isExt = i % 2 === 1;
        let tp1: Buffer;
        if (!isExt) {
          const payloadLen = 1 + (i % 15); // 1..15
          const body = [0xbc, 0x11, 0x0a, 0x0a, 0x03, 0xe0 | payloadLen, 0x00, 0x80];
          for (let k = 1; k < payloadLen; k++) body.push((i + k) & 0xff);
          tp1 = makeTp1Frame(body);
        } else {
          const payloadLen = 16 + (i % 180); // 16..195
          const body = [0x3c, 0xe0, 0x11, 0x14, 0x13, 0x04, payloadLen, 0x00, 0x80];
          for (let k = 1; k < payloadLen; k++) body.push((i * 3 + k) & 0xff);
          tp1 = makeTp1Frame(body);
        }
        expected.push(tp1);
        chunks.push(tp1);
        if (i % 10 === 0) {
          // Interleave idle control bytes and corrupted FCS frame between bursts
          chunks.push(Buffer.from([0xcb, 0xcc, 0x03]));
          const bad = Buffer.from(tp1);
          bad[bad.length - 1] ^= 0x55;
          chunks.push(bad);
        }
      }

      // Feed entire burst as coalesced stream + 1-byte tail
      const stream = Buffer.concat(chunks);
      const split = stream.length - 7;
      port.emit("data", stream.subarray(0, split));
      for (let i = split; i < stream.length; i++) {
        port.emit("data", stream.subarray(i, i + 1));
      }

      expect(received).toHaveLength(expected.length);
      for (let i = 0; i < expected.length; i++) {
        expect(received[i]).toEqual(expected[i]);
        expect(received[i]).toEqual(snapshots[i]);
      }
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  test.each([17, 31, 32, 48, 255])(
    "KnxCcm & KnxDataSecureCcm multi-block (%iB) encrypt/decrypt parity",
    (len) => {
      const key = Buffer.from("00112233445566778899aabbccddeeff", "hex");
      const b0 = Buffer.from("00000000000100fa12345678affe0000", "hex");
      b0.writeUInt16BE(len, 14);
      const ctr0 = Buffer.from("00000000000100fa12345678affeff00", "hex");
      const aad = Buffer.from("06100950002e0001aabbccddeeff01", "hex");

      const payload = Buffer.alloc(len);
      for (let i = 0; i < len; i++) payload[i] = (i * 19 + 5) & 0xff;
      const { ciphertext, mac } = ccmEncrypt(key, ctr0, b0, aad, payload);
      expect(ccmDecrypt(key, ctr0, b0, aad, ciphertext, mac)).toEqual(payload);

      const plainApdu = Buffer.from(payload);
      plainApdu[0] &= 0x03;
      for (const confidentiality of [true, false]) {
        const built = buildSADataPdu({
          key,
          seqNr: 99n,
          plainApdu,
          confidentiality,
          sourceAddress: "1.1.10",
          destinationAddress: "1/2/3",
          addressType: AddressType.GROUP,
          isExtendedFrame: true,
          eff: 0,
          tpciByte: 0x00,
        });
        const dec = decryptSADataPdu({
          key,
          secureAsdu: built.secureAsdu,
          sourceAddress: "1.1.10",
          destinationAddress: "1/2/3",
          addressType: AddressType.GROUP,
          isExtendedFrame: true,
          eff: 0,
          tpciByte: 0x00,
        });
        expect(dec.ok).toBe(true);
        expect(dec.plainApdu).toEqual(plainApdu);
      }
    },
  );

  test("TcpFrameReader handles 12KB coalesced chunk (> maxFrameLength) while partial header is buffered", () => {
    const f24 = Buffer.from("061004200018040100002900bce0110a0a03040080010203", "hex");
    const reader = new TcpFrameReader({ maxFrameLength: 4096 });

    expect(reader.push(f24.subarray(0, 3))).toEqual([]);
    const tail: Buffer[] = [f24.subarray(3)];
    for (let i = 1; i < 500; i++) {
      const f = Buffer.from(f24);
      f[f.length - 1] = i & 0xff;
      tail.push(f);
    }
    const bigChunk = Buffer.concat(tail);
    expect(bigChunk.length).toBeGreaterThan(10000);
    const out = reader.push(bigChunk);
    expect(out).toHaveLength(500);
    expect(reader.hasPendingBytes).toBe(false);
  });

  test("TunnelConnection queue saturation with queueHead > 0 and full drain", () => {
    const sent: Buffer[] = [];
    let disconnected = false;
    const mockSocket = { send: (pkt: Buffer) => sent.push(pkt) } as any;
    const conn = new TunnelConnection(
      1,
      new HPAI("127.0.0.1", 3671),
      new HPAI("127.0.0.1", 3672),
      0x1101,
      "1.1.1",
      KNXLayer.TUNNEL_LINKLAYER,
      mockSocket,
      60000,
      60000,
      4,
      false,
      () => {
        disconnected = true;
      },
      new Logger(),
    );

    const cemi = Buffer.from("2900bce0110a0a03010081", "hex");
    for (let i = 0; i < 40; i++) {
      conn.enqueue(cemi, KNXnetIPServiceType.TUNNELLING_REQUEST);
      conn.handleAck(i % 256, 0);
    }

    conn.enqueue(cemi, KNXnetIPServiceType.TUNNELLING_REQUEST); // in-flight seq 40
    for (let i = 0; i < 4; i++) {
      conn.enqueue(cemi, KNXnetIPServiceType.TUNNELLING_REQUEST); // 41..44
    }
    expect(disconnected).toBe(false);

    for (let seq = 40; seq <= 44; seq++) {
      conn.handleAck(seq, 0);
    }
    expect(sent).toHaveLength(45);

    conn.enqueue(cemi, KNXnetIPServiceType.TUNNELLING_REQUEST); // in-flight
    for (let i = 0; i < 4; i++) {
      conn.enqueue(cemi, KNXnetIPServiceType.TUNNELLING_REQUEST);
    }
    expect(disconnected).toBe(false);
    conn.enqueue(cemi, KNXnetIPServiceType.TUNNELLING_REQUEST); // overflow
    expect(disconnected).toBe(true);
    conn.close();
  });

  test("KnxDataSecure in-flight async rename must not overwrite newer setSequenceNumberSending + close() state", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "knx-c1-rename-"));
    const origRename = fs.promises.rename;
    try {
      const key = Buffer.from("00112233445566778899aabbccddeeff", "hex");
      const seqFile = path.join(tmpDir, "seq.json");

      let releaseRename: (() => void) | null = null;
      let renameEntered = false;
      (fs.promises as any).rename = async (oldPath: fs.PathLike, newPath: fs.PathLike) => {
        if (String(newPath) === path.resolve(seqFile)) {
          renameEntered = true;
          await new Promise<void>((resolve) => {
            releaseRename = resolve;
          });
        }
        return origRename.call(fs.promises, oldPath, newPath);
      };

      const ds = new KnxDataSecure({
        sourceAddress: "1.1.10",
        initialSequenceNumber: 1n,
        sequenceNumberFile: seqFile,
        persistDebounceMs: 1,
        groupKeys: { "1/2/3": key },
      });

      const plainReq = new CEMI.DataLinkLayerCEMI["L_Data.req"](
        null,
        new ControlField(0xbc),
        new ExtendedControlField(0xe0),
        "1.1.10",
        "1/2/3",
        new TPDU(
          new TPCI(TPCIType.T_DATA_GROUP_PDU),
          new APDU(
            new TPCI(TPCIType.T_DATA_GROUP_PDU),
            new APCI(APCIEnum.A_GroupValue_Write_Protocol_Data_Unit),
            Buffer.from([0x01]),
            true,
          ),
          Buffer.from([0x01]),
        ),
      );

      ds.wrapCemi(plainReq); // seq becomes 2n, schedules debounced flushAsync
      for (let i = 0; i < 50 && !renameEntered; i++) {
        await new Promise((r) => setTimeout(r, 2));
      }
      expect(renameEntered).toBe(true);

      // While async rename is in-flight, advance seq synchronously and close()
      ds.setSequenceNumberSending(500n);
      ds.close();

      releaseRename!();
      await new Promise((r) => setTimeout(r, 20));

      const onDisk = JSON.parse(fs.readFileSync(seqFile, "utf8"));
      expect(BigInt(onDisk.sequenceNumberSending)).toBeGreaterThanOrEqual(500n);
    } finally {
      (fs.promises as any).rename = origRename;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("KnxDataSecure sequenceBlockSize must not regress sequenceNumberSending on saveState / setLastValidSequenceNumber", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "knx-c1-blk-"));
    try {
      const key = Buffer.from("00112233445566778899aabbccddeeff", "hex");
      const seqFile = path.join(tmpDir, "seq.json");

      const s1 = new KnxDataSecure({
        sourceAddress: "1.1.10",
        initialSequenceNumber: 1n,
        sequenceNumberFile: seqFile,
        persistDebounceMs: 1,
        sequenceBlockSize: 10,
        groupKeys: { "1/2/3": key },
      });

      const plainReq = new CEMI.DataLinkLayerCEMI["L_Data.req"](
        null,
        new ControlField(0xbc),
        new ExtendedControlField(0xe0),
        "1.1.10",
        "1/2/3",
        new TPDU(
          new TPCI(TPCIType.T_DATA_GROUP_PDU),
          new APDU(
            new TPCI(TPCIType.T_DATA_GROUP_PDU),
            new APCI(APCIEnum.A_GroupValue_Write_Protocol_Data_Unit),
            Buffer.from([0x01]),
            true,
          ),
          Buffer.from([0x01]),
        ),
      );

      s1.wrapCemi(plainReq); // seq=2n, persistedBlockEnd=11n
      await new Promise((r) => setTimeout(r, 30));

      s1.setLastValidSequenceNumber("1.1.20", 100n);
      for (let i = 0; i < 5; i++) s1.wrapCemi(plainReq); // seq=7n <= 11n
      const expectedMin = s1.sequenceNumberSending; // 7n
      s1.close();

      const s2 = new KnxDataSecure({
        sourceAddress: "1.1.10",
        sequenceNumberFile: seqFile,
      });
      expect(s2.sequenceNumberSending).toBeGreaterThanOrEqual(expectedMin);
      s2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
