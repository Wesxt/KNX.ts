import { AddressType, ExtendedFrameFormat } from "./enum/EnumControlFieldExtended";

/**
 * Clase para manejar el Extended Control Field (CTRLE) en un L_Data_Extended Frame TP1
 */
export class ExtendedControlField {
  private _value: number;
  private _buffer: Buffer | null = null;

  /**
   * Constructor de la clase
   * @param input Buffer, número o array de números que representa el CTRLE (1 octeto).
   */
  constructor(input?: Buffer | number | number[]) {
    if (input instanceof Buffer) {
      if (input.length > 0) {
        this._buffer = input.subarray(0, 1);
        this._value = this._buffer[0];
      } else {
        this._value = 0;
      }
    } else if (Array.isArray(input)) {
      this._value = input.length > 0 ? input[0] & 0xff : 0;
    } else if (typeof input === "number") {
      this._value = input & 0xff;
    } else {
      this._value = 0;
    }
  }

  /**
   * Obtiene el buffer completo del CTRLE (1 octeto).
   */
  getBuffer(): Buffer {
    if (this._buffer === null) {
      this._buffer = Buffer.from([this._value]);
    }
    return this._buffer;
  }

  /**
   * Representación en hexadecimal (2 dígitos).
   */
  toHexString(): string {
    const val = this._buffer !== null ? this._buffer[0] : this._value;
    return val.toString(16).padStart(2, "0").toUpperCase();
  }

  /**
   * Valor numérico (0..255).
   */
  toNumber(): number {
    return this._buffer !== null ? this._buffer[0] : this._value;
  }

  /**
   * Address Type (bit 7):
   *  - 0 => Individual Address
   *  - 1 => Group Address
   */
  get addressType(): AddressType {
    const val = this._buffer !== null ? this._buffer[0] : this._value;
    return val & 0x80 ? AddressType.GROUP : AddressType.INDIVIDUAL;
  }

  set addressType(type: AddressType) {
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    const next = type === AddressType.GROUP ? cur | 0x80 : cur & 0x7f;
    if (this._buffer !== null) {
      this._buffer[0] = next;
    }
    this._value = next;
  }

  /**
   * Hop Count (bits 6..4) => 3 bits (0..7).
   */
  get hopCount(): number {
    // bits6..4 => 0111 0000 => 0x70
    // SHIFT 4 => 3 bits
    const val = this._buffer !== null ? this._buffer[0] : this._value;
    return (val & 0x70) >> 4;
  }

  set hopCount(value: number) {
    if (value < 0 || value > 7) {
      throw new Error("HopCount debe estar entre 0..7");
    }
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    // Preserva bit7 y bits3..0 => 0x8F => 1000 1111
    const next = (cur & 0x8f) | ((value & 0x07) << 4);
    if (this._buffer !== null) {
      this._buffer[0] = next;
    }
    this._value = next;
  }

  /**
   * Extended Frame Format (bits 3..0) => 4 bits (0..15).
   */
  get eff(): ExtendedFrameFormat {
    const val = this._buffer !== null ? this._buffer[0] : this._value;
    return (val & 0x0f) as ExtendedFrameFormat;
  }

  set eff(value: ExtendedFrameFormat) {
    if (value < 0 || value > 15) {
      throw new Error("EFF debe estar en el rango 0..15");
    }
    const cur = this._buffer !== null ? this._buffer[0] : this._value;
    // Preserva bits7..4 => 0xF0 => 1111 0000
    const next = (cur & 0xf0) | (value & 0x0f);
    if (this._buffer !== null) {
      this._buffer[0] = next;
    }
    this._value = next;
  }

  /**
   * Descripción detallada del CTRLE
   */
  describe() {
    const val = this._buffer !== null ? this._buffer[0] : this._value;
    return {
      obj: this.constructor.name,
      hex: `0x${this.toHexString()}`,
      addressType: this.addressType === AddressType.GROUP ? "GROUP(1)" : "INDIVIDUAL(0)",
      hopCount: this.hopCount,
      extendedFrameFormat: this.eff,
      buffer: val,
    };
  }

  /**
   * Método estático para crear una instancia desde diferentes tipos de entrada
   */
  static from(input: Buffer | number | number[]): ExtendedControlField {
    return new ExtendedControlField(input);
  }
}
