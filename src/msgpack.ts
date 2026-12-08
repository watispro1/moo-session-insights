/**
 * Minimal msgpack decoder.
 *
 * The sandbox loads msgpack-lite at /msgpack.min.js and the game decodes every
 * frame with it, so the mod prefers that global when it is present. This module
 * is the dependency-free fallback used when the global is missing, replaced or
 * throws, which keeps the mod publishable through the Studio without npm
 * installs.
 *
 * Supported: nil, bool, int/uint (8-64), float32/64, str, bin, array, map and
 * ext types (ext payloads come back as { extType, data }; the game protocol
 * does not use them). Truncated, malformed or oversized input throws
 * MsgpackError.
 */

export class MsgpackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MsgpackError";
  }
}

const MAX_DEPTH = 64;
const MAX_COLLECTION = 100000;
const MAX_BINARY = 8 * 1024 * 1024;

const utf8 = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8") : null;

function decodeText(bytes: Uint8Array): string {
  if (utf8) return utf8.decode(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i] as number);
  }
  return out;
}

class Reader {
  private readonly bytes: Uint8Array;
  private offset = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  get remaining(): number {
    return this.bytes.length - this.offset;
  }

  private need(count: number): void {
    if (count < 0 || this.offset + count > this.bytes.length) {
      throw new MsgpackError("unexpected end of msgpack frame");
    }
  }

  u8(): number {
    this.need(1);
    const value = this.bytes[this.offset] as number;
    this.offset += 1;
    return value;
  }

  u16(): number {
    this.need(2);
    const value = ((this.bytes[this.offset] as number) << 8) | (this.bytes[this.offset + 1] as number);
    this.offset += 2;
    return value;
  }

  u32(): number {
    this.need(4);
    const value =
      (this.bytes[this.offset] as number) * 0x1000000 +
      (((this.bytes[this.offset + 1] as number) << 16) |
        ((this.bytes[this.offset + 2] as number) << 8) |
        (this.bytes[this.offset + 3] as number));
    this.offset += 4;
    return value;
  }

  i8(): number {
    const value = this.u8();
    return value > 0x7f ? value - 0x100 : value;
  }

  i16(): number {
    const value = this.u16();
    return value > 0x7fff ? value - 0x10000 : value;
  }

  i32(): number {
    const value = this.u32();
    return value > 0x7fffffff ? value - 0x100000000 : value;
  }

  f32(): number {
    this.need(4);
    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.offset, 4);
    this.offset += 4;
    return view.getFloat32(0, false);
  }

  f64(): number {
    this.need(8);
    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.offset, 8);
    this.offset += 8;
    return view.getFloat64(0, false);
  }

  slice(length: number, limit: number): Uint8Array {
    if (length < 0 || length > limit) {
      throw new MsgpackError(`msgpack length ${length} exceeds limit ${limit}`);
    }
    this.need(length);
    const out = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return out;
  }

  /** Read an unsigned 64 bit value as a Number, refusing values beyond 2^53. */
  u64(): number {
    this.need(8);
    const high = this.u32();
    const low = this.u32();
    if (high > 0x1fffff) throw new MsgpackError("uint64 out of safe range");
    return high * 0x100000000 + low;
  }

  i64(): number {
    this.need(8);
    const high = this.u32();
    const low = this.u32();
    if (high & 0x80000000) {
      const value = (high - 0x100000000) * 0x100000000 + low;
      if (value < Number.MIN_SAFE_INTEGER) throw new MsgpackError("int64 out of safe range");
      return value;
    }
    if (high > 0x1fffff) throw new MsgpackError("int64 out of safe range");
    return high * 0x100000000 + low;
  }
}

function readArray(reader: Reader, length: number, depth: number): unknown[] {
  if (length > MAX_COLLECTION) throw new MsgpackError("msgpack array too large");
  const out: unknown[] = [];
  for (let i = 0; i < length; i += 1) out.push(readValue(reader, depth + 1));
  return out;
}

function readMap(reader: Reader, length: number, depth: number): Record<string, unknown> {
  if (length > MAX_COLLECTION) throw new MsgpackError("msgpack map too large");
  const out: Record<string, unknown> = {};
  for (let i = 0; i < length; i += 1) {
    const key = readValue(reader, depth + 1);
    out[String(key)] = readValue(reader, depth + 1);
  }
  return out;
}

function readExt(reader: Reader, length: number): { extType: number; data: Uint8Array } {
  const extType = reader.i8();
  const data = reader.slice(length, MAX_BINARY).slice();
  return { extType, data };
}

function readValue(reader: Reader, depth: number): unknown {
  if (depth > MAX_DEPTH) throw new MsgpackError("msgpack nesting too deep");
  const head = reader.u8();

  if (head <= 0x7f) return head;
  if (head >= 0xe0) return head - 0x100;
  if (head >= 0x80 && head <= 0x8f) return readMap(reader, head & 0x0f, depth);
  if (head >= 0x90 && head <= 0x9f) return readArray(reader, head & 0x0f, depth);
  if (head >= 0xa0 && head <= 0xbf) return decodeText(reader.slice(head & 0x1f, MAX_BINARY));

  switch (head) {
    case 0xc0:
      return null;
    case 0xc2:
      return false;
    case 0xc3:
      return true;
    case 0xc4:
      return reader.slice(reader.u8(), MAX_BINARY).slice();
    case 0xc5:
      return reader.slice(reader.u16(), MAX_BINARY).slice();
    case 0xc6:
      return reader.slice(reader.u32(), MAX_BINARY).slice();
    case 0xc7:
      return readExt(reader, reader.u8());
    case 0xc8:
      return readExt(reader, reader.u16());
    case 0xc9:
      return readExt(reader, reader.u32());
    case 0xca:
      return reader.f32();
    case 0xcb:
      return reader.f64();
    case 0xcc:
      return reader.u8();
    case 0xcd:
      return reader.u16();
    case 0xce:
      return reader.u32();
    case 0xcf:
      return reader.u64();
    case 0xd0:
      return reader.i8();
    case 0xd1:
      return reader.i16();
    case 0xd2:
      return reader.i32();
    case 0xd3:
      return reader.i64();
    case 0xd4:
      return readExt(reader, 1);
    case 0xd5:
      return readExt(reader, 2);
    case 0xd6:
      return readExt(reader, 4);
    case 0xd7:
      return readExt(reader, 8);
    case 0xd8:
      return readExt(reader, 16);
    case 0xd9:
      return decodeText(reader.slice(reader.u8(), MAX_BINARY));
    case 0xda:
      return decodeText(reader.slice(reader.u16(), MAX_BINARY));
    case 0xdb:
      return decodeText(reader.slice(reader.u32(), MAX_BINARY));
    case 0xdc:
      return readArray(reader, reader.u16(), depth);
    case 0xdd:
      return readArray(reader, reader.u32(), depth);
    case 0xde:
      return readMap(reader, reader.u16(), depth);
    case 0xdf:
      return readMap(reader, reader.u32(), depth);
    default:
      // 0xc1 is explicitly "never used" in the msgpack spec.
      throw new MsgpackError(`unsupported msgpack byte 0x${head.toString(16)}`);
  }
}

/**
 * Decode exactly one msgpack value. Trailing bytes are rejected because a game
 * frame should contain a single value.
 */
export function decodeMsgpack(input: Uint8Array | ArrayBuffer): unknown {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length === 0) throw new MsgpackError("empty msgpack frame");
  const reader = new Reader(bytes);
  const value = readValue(reader, 0);
  if (reader.remaining !== 0) {
    throw new MsgpackError(`${reader.remaining} trailing byte(s) after msgpack value`);
  }
  return value;
}
