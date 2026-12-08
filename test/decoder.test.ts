import { test } from "node:test";
import assert from "node:assert/strict";
import { encode } from "@msgpack/msgpack";
import { createFrameDecoder } from "../src/decoder";
import { decodeMsgpack } from "../src/msgpack";

/**
 * Every frame below uses the wire shape read from the sandbox client on
 * 2026-12-08: [typeString, argsArray], msgpack encoded. See
 * PLATFORM-REVIEW.md for the source locations.
 */
const REAL_FRAMES: ReadonlyArray<[string, unknown[]]> = [
  ["io-init", [42]],
  ["1", [7]],
  ["2", [[42, 7, "AJ", 100.5, 200.25, 1.234, 100, 100, 45, 3], true]],
  ["9", ["food", 100, 1]],
  ["9", ["wood", 57, 1]],
  ["9", ["stone", 12, 1]],
  ["9", ["points", 350, 1]],
  ["9", ["kills", 2, 1]],
  ["h", [7, 84]],
  ["t", [-100, 200, 25, 1]],
  ["t", [-100, 200, -8, 1]],
  ["11", []],
  ["15", [120, 300, 2]],
  ["15", [45]],
  ["14", [0, 1]],
  ["33", [7, 100.5, 200.25, 1.2, -1, 0, 0, null, 0, 0, 0, 0, 0]],
  ["ch", [7, "hello"]],
  ["mm", [1, 2, 3]],
  ["pp", []],
];

function bytesOf(type: string, args: unknown[]): Uint8Array {
  return encode([type, args]);
}

test("internal decoder decodes every verified message shape", () => {
  for (const [type, args] of REAL_FRAMES) {
    const value = decodeMsgpack(bytesOf(type, args));
    assert.ok(Array.isArray(value), `${type} should decode to an array`);
    assert.equal(value.length, 2);
    assert.equal(value[0], type);
    assert.deepEqual(value[1], args);
  }
});

test("internal decoder handles ArrayBuffer input and non zero byte offsets", () => {
  const bytes = bytesOf("9", ["food", 10, 1]);
  const padded = new Uint8Array(bytes.length + 8);
  padded.set(bytes, 4);
  const view = new Uint8Array(padded.buffer, 4, bytes.length);
  assert.deepEqual(decodeMsgpack(view), ["9", ["food", 10, 1]]);
  const exact = new Uint8Array(bytes);
  assert.deepEqual(decodeMsgpack(exact.buffer), ["9", ["food", 10, 1]]);
});

test("internal decoder rejects truncated and trailing data", () => {
  const bytes = bytesOf("h", [7, 84]);
  assert.throws(() => decodeMsgpack(bytes.subarray(0, bytes.length - 1)), /unexpected end/);
  const trailing = new Uint8Array(bytes.length + 1);
  trailing.set(bytes, 0);
  trailing[bytes.length] = 0xc0;
  assert.throws(() => decodeMsgpack(trailing), /trailing byte/);
});

test("decoder uses the page msgpack global when it works", () => {
  const page = {
    decode(input: Uint8Array): unknown {
      return decodeMsgpack(input);
    },
  };
  const decoder = createFrameDecoder({ pageMsgpack: page, now: () => 5 });
  assert.equal(decoder.pageDecoderAvailable, true);
  const result = decoder.decode(bytesOf("9", ["points", 10, 1]));
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.via, "page");
    assert.equal(result.frame.type, "9");
    assert.deepEqual(result.frame.args, ["points", 10, 1]);
  }
  assert.equal(decoder.stats.frames, 1);
  assert.equal(decoder.stats.decoded, 1);
  assert.equal(decoder.stats.viaPage, 1);
});

test("decoder falls back to the internal decoder when the page decoder throws", () => {
  const decoder = createFrameDecoder({
    pageMsgpack: {
      decode() {
        throw new Error("msgpack global is broken");
      },
    },
    now: () => 1,
  });
  const result = decoder.decode(bytesOf("h", [7, 90]));
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.via, "internal");
  assert.equal(decoder.stats.viaInternal, 1);
  assert.equal(decoder.stats.viaPage, 0);
});

test("decoder reports shape errors when the msgpack value is not [type, args]", () => {
  const decoder = createFrameDecoder();
  const cases: unknown[] = [encode({ type: "9" }), encode("hello"), encode([1, 2, 3]), encode(["9"]), encode(["9", {}, 1])];
  for (const raw of cases) {
    const result = decoder.decode(raw);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "shape-error");
  }
  assert.equal(decoder.stats.failed, cases.length);
  assert.equal(decoder.stats.shapeErrors, cases.length);
});

test("decoder degrades cleanly for frames it will not guess at", () => {
  const decoder = createFrameDecoder();
  const text = decoder.decode("9, food, 100");
  assert.equal(text.ok, false);
  if (!text.ok) assert.equal(text.reason, "text-frame");

  const nul = decoder.decode(null);
  assert.equal(nul.ok, false);
  if (!nul.ok) assert.equal(nul.reason, "unsupported-frame");

  const empty = decoder.decode(new ArrayBuffer(0));
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.reason, "empty-frame");

  const corrupt = decoder.decode(new Uint8Array([0xc1]));
  assert.equal(corrupt.ok, false);
  if (!corrupt.ok) assert.equal(corrupt.reason, "decode-error");

  assert.equal(decoder.stats.frames, 4);
  assert.equal(decoder.stats.failed, 4);
  assert.notEqual(decoder.stats.lastReason, null);
  assert.equal(typeof decoder.stats.lastFailureAt, "number");
});

test("decoder never throws, even for hostile input", () => {
  const decoder = createFrameDecoder();
  const inputs: unknown[] = [undefined, 0, 1n, true, {}, [], new Uint8Array([0xdf, 0xff]), new DataView(new ArrayBuffer(2))];
  for (const input of inputs) {
    assert.doesNotThrow(() => decoder.decode(input));
  }
  assert.equal(decoder.stats.failed, inputs.length);
});

test("real combat frame keeps signed damage and heal values", () => {
  const decoder = createFrameDecoder();
  const damage = decoder.decode(bytesOf("t", [100, 200, 25, 1]));
  const heal = decoder.decode(bytesOf("t", [100, 200, -8, 1]));
  assert.equal(damage.ok && damage.frame.args[2], 25);
  assert.equal(heal.ok && heal.frame.args[2], -8);
});
