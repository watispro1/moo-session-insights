/**
 * Frame decoding for the MooMoo.io / moomodding.io sandbox socket.
 *
 * Real frame shape (verified from the sandbox client bundle, module
 * ./src/js/libs/io-client.js):
 *
 *   this.socket.addEventListener("message", function (message) {
 *     var data = new Uint8Array(message.data);
 *     var parsed = msgpack.decode(data);
 *     var type = parsed[0];
 *     var data = parsed[1];
 *     events[type].apply(undefined, data);
 *   });
 *
 * So a valid frame is a two element array: [typeString, argsArray].
 * Decoding is tried with the page's own msgpack first and then with the
 * bundled fallback, and every failure is reported instead of thrown.
 */

import { decodeMsgpack, MsgpackError } from "./msgpack";

export type DecoderSource = "page" | "internal";

export interface DecodedFrame {
  readonly type: string;
  readonly args: readonly unknown[];
}

export type DecodeFailure =
  | "text-frame"
  | "unsupported-frame"
  | "empty-frame"
  | "decode-error"
  | "shape-error";

export type DecodeOutcome =
  | { readonly ok: true; readonly frame: DecodedFrame; readonly via: DecoderSource }
  | { readonly ok: false; readonly reason: DecodeFailure; readonly detail: string | null };

export interface FrameDecoderStats {
  frames: number;
  decoded: number;
  failed: number;
  viaPage: number;
  viaInternal: number;
  shapeErrors: number;
  lastReason: DecodeFailure | null;
  lastDetail: string | null;
  lastFailureAt: number | null;
}

export interface FrameDecoderOptions {
  /** The page's `msgpack` global (msgpack-lite), when it exists. */
  readonly pageMsgpack?: unknown;
  /** Clock for stats; injectable for tests. */
  readonly now?: () => number;
}

export interface FrameDecoder {
  readonly stats: FrameDecoderStats;
  readonly pageDecoderAvailable: boolean;
  decode(raw: unknown): DecodeOutcome;
}

function toBytes(raw: unknown): Uint8Array | null {
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  return null;
}

function isFrameShape(value: unknown): value is [string, unknown[]] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "string" &&
    value[0].length > 0 &&
    Array.isArray(value[1])
  );
}

function pageDecoder(pageMsgpack: unknown): ((bytes: Uint8Array) => unknown) | null {
  if (!pageMsgpack || typeof pageMsgpack !== "object") return null;
  const candidate = (pageMsgpack as { decode?: unknown }).decode;
  if (typeof candidate !== "function") return null;
  return (bytes: Uint8Array) => (candidate as (input: Uint8Array) => unknown).call(pageMsgpack, bytes);
}

export function createFrameDecoder(options: FrameDecoderOptions = {}): FrameDecoder {
  const now = options.now ?? (() => Date.now());
  const stats: FrameDecoderStats = {
    frames: 0,
    decoded: 0,
    failed: 0,
    viaPage: 0,
    viaInternal: 0,
    shapeErrors: 0,
    lastReason: null,
    lastDetail: null,
    lastFailureAt: null,
  };
  const page = pageDecoder(options.pageMsgpack);

  const fail = (reason: DecodeFailure, detail: string | null): DecodeOutcome => {
    stats.failed += 1;
    stats.lastReason = reason;
    stats.lastDetail = detail;
    stats.lastFailureAt = now();
    if (reason === "shape-error") stats.shapeErrors += 1;
    return { ok: false, reason, detail };
  };

  return {
    stats,
    pageDecoderAvailable: page !== null,
    decode(raw: unknown): DecodeOutcome {
      stats.frames += 1;

      if (typeof raw === "string") {
        // The game uses binary frames (binaryType = "arraybuffer"); a text frame
        // means the protocol is not what we expect. Never guess an encoding.
        return fail("text-frame", "socket delivered a text frame");
      }

      const bytes = toBytes(raw);
      if (!bytes) return fail("unsupported-frame", raw === null ? "null frame" : typeof raw);
      if (bytes.byteLength === 0) return fail("empty-frame", "zero byte frame");

      const attempts: Array<{ source: DecoderSource; decode: (input: Uint8Array) => unknown }> = [];
      if (page) attempts.push({ source: "page", decode: page });
      attempts.push({ source: "internal", decode: (input) => decodeMsgpack(input) });

      const problems: string[] = [];
      for (const attempt of attempts) {
        let value: unknown;
        try {
          value = attempt.decode(bytes);
        } catch (error) {
          problems.push(`${attempt.source}: ${error instanceof Error ? error.message : String(error)}`);
          continue;
        }
        if (!isFrameShape(value)) {
          problems.push(`${attempt.source}: decoded value is not [type, args]`);
          continue;
        }
        stats.decoded += 1;
        if (attempt.source === "page") stats.viaPage += 1;
        else stats.viaInternal += 1;
        return {
          ok: true,
          frame: { type: value[0], args: value[1] as unknown[] },
          via: attempt.source,
        };
      }

      const shapeOnly = problems.every((problem) => problem.includes("not [type, args]"));
      return fail(
        shapeOnly ? "shape-error" : "decode-error",
        problems.length > 0 ? problems.join("; ") : "no decoder available",
      );
    },
  };
}

/** Convenience for tests and diagnostics. */
export function decoderErrorName(error: unknown): string {
  return error instanceof MsgpackError ? error.name : "Error";
}
