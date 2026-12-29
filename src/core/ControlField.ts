import { FrameType, Priority } from "./enum/EnumControlField";
/**
 * @see {@link https://my.knx.org/es/shop/knx-specifications?product_type=knx-specifications} - "KNX Standard External Message Interface"
 */
/**
 * @alias Controlfield 1
 */
export class ControlField {
  private _value: number;
  private _buffer: Buffer | null = null;

  constructor(initialValue: number = 0) {
    this._value = initialValue & 0xff;
  }

  get value(): number {
    return this._buffer !== null ? this._buffer[0] : this._value;
  }

  set value(v: number) {
    const byte = v & 0xff;
    if (this._buffer !== null) {
      this._buffer[0] = byte;
    }
    this._value = byte;
  }

  /**  Bit 7: Frame Type (FT) - 0: extended, 1: standard
   * - This shall specify the Frame Type that shall be used for transmission or
   * reception of the frame.
   */
  set frameType(value: boolean) {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    const next = value ? cur | 0x80 : cur & 0x7f;
    if (this._buffer !== null) {
      this._buffer[0] = next;
    }
    this._value = next;
  }

  get frameType(): boolean {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    return (cur & 0x80) === 0x80;
  }

  /**  Bit 5: Repeat (R) - 0: repeat, 1: do not repeat
   * - Repeat, not valid for all media
   */
  set repeat(value: boolean) {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    const next = value ? cur | 0x20 : cur & 0xdf;
    if (this._buffer !== null) {
      this._buffer[0] = next;
    }
    this._value = next;
  }

  get repeat(): boolean {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    return (cur & 0x20) === 0x20;
  }

  /**  Bit 4: System Broadcast (SB) - 0: system broadcast, 1: broadcast
   * - This shall specify whether the frame is transmitted using system broadcast
   * communication mode or broadcast communication mode (applicable only on
   * open media);
   */
  set systemBroadcast(value: boolean) {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    const next = value ? cur | 0x10 : cur & 0xef;
    if (this._buffer !== null) {
      this._buffer[0] = next;
    }
    this._value = next;
  }

  get systemBroadcast(): boolean {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    return (cur & 0x10) === 0x10;
  }

  /**  Bits 3 and 2: Priority (P)
   * - This shall specify that Priority that shall be used for transmission or
   * reception of the frame.
   */
  set priority(value: Priority) {
    if (value < 0 || value > 3) throw new Error("Priority must be 0-3");
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    const next = (cur & 0xf3) | ((value & 0x03) << 2);
    if (this._buffer !== null) {
      this._buffer[0] = next;
    }
    this._value = next;
  }

  get priority(): number {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    return (cur >> 2) & 0x03;
  }

  /** Bit 1: Acknowledge request (A) - 0: no ack, 1: ack requested
   * - This shall specify whether a L2-acknowledge shall be requested for the
   * L_Data.req frame or not. This is not valid for all media.
   */
  set ackRequest(value: boolean) {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    const next = value ? cur | 0x02 : cur & 0xfd;
    if (this._buffer !== null) {
      this._buffer[0] = next;
    }
    this._value = next;
  }

  get ackRequest(): boolean {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    return (cur & 0x02) === 0x02;
  }

  /**  Bit 0: Confirm (C) - 0: no error, 1: error
   * - This shall specify whether a L2-acknowledge shall be requested for the
   * L_Data.req frame or not. This is not valid for all media.
   */
  set confirm(value: boolean) {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    const next = value ? cur | 0x01 : cur & 0xfe;
    if (this._buffer !== null) {
      this._buffer[0] = next;
    }
    this._value = next;
  }

  get confirm(): boolean {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    return (cur & 0x01) === 0x01;
  }

  get buffer(): Buffer {
    if (this._buffer === null) {
      this._buffer = Buffer.from([this._value]);
    }
    return this._buffer;
  }

  describe() {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    return {
      obj: this.constructor.name,
      buffer: this.buffer,
      hex: `0x${cur.toString(16)}`,
      FrameType: FrameType[this.frameType ? 1 : 0],
      Repeat: this.repeat,
      SystemBroadcast: this.systemBroadcast,
      Priority: Priority[this.priority],
      ACKRequest: this.ackRequest ? "acknowledge requested" : "no acknowledge is requested",
      Confirm: this.confirm ? "error" : "no error",
    };
  }
}
