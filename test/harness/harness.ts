/**
 * Development harness: a fake MooMoo.io socket, not a game client.
 *
 * The page installs a WebSocket constructor before the built mod loads, exactly
 * like the moomodding loader injects hook mods at document-start. Frames use the
 * same [type, args] msgpack shape the sandbox client decodes.
 */

import { decode as msgpackDecode, encode as msgpackEncode } from "@msgpack/msgpack";

type Frame = [string, unknown[]];

class FakeSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly url: string;
  binaryType: BinaryType = "blob";
  readyState = FakeSocket.CONNECTING;
  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  readonly sent: Uint8Array[] = [];

  constructor(url: string | URL) {
    super();
    this.url = String(url);
    socket = this;
    logLine(`socket constructed: ${this.url}`);
  }

  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.dispatchEvent(new Event("open"));
  }

  send(data: unknown): void {
    if (data instanceof Uint8Array) {
      this.sent.push(data);
      try {
        const decoded = msgpackDecode(data);
        logLine(`out -> ${JSON.stringify(decoded)}`);
      } catch {
        logLine("out -> <not msgpack>");
      }
      return;
    }
    logLine(`out -> ${typeof data}`);
  }

  close(): void {
    this.readyState = FakeSocket.CLOSED;
    this.dispatchEvent(new Event("close"));
  }

  emit(type: string, args: unknown[] = []): void {
    const bytes = msgpackEncode([type, args] satisfies Frame);
    const exact = new Uint8Array(bytes.byteLength);
    exact.set(bytes);
    logLine(`in  <- ${JSON.stringify([type, args])}`);
    this.dispatchEvent(new MessageEvent("message", { data: exact.buffer }));
  }

  emitRaw(data: unknown): void {
    logLine("in  <- <raw frame>");
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

let socket: FakeSocket | null = null;
let clicks = 0;

const logEl = document.getElementById("frame-log");
const stateEl = document.getElementById("mod-state");
const clickEl = document.getElementById("click-count");

function logLine(line: string): void {
  if (!logEl) return;
  const row = document.createElement("div");
  row.textContent = `${new Date().toLocaleTimeString()}  ${line}`;
  logEl.prepend(row);
  while (logEl.childElementCount > 40) logEl.lastElementChild?.remove();
}

function refreshState(): void {
  if (!stateEl) return;
  const api = window.__mooSessionInsights;
  stateEl.textContent = api ? JSON.stringify(api.getState(), null, 2) : "mod API not present";
}

window.WebSocket = FakeSocket as unknown as typeof WebSocket;
window.msgpack = { encode: msgpackEncode, decode: msgpackDecode };

const script = document.createElement("script");
script.src = "/dist/session-insights.js";
script.onload = () => {
  logLine("mod script loaded");
  bootstrap();
};
script.onerror = () => logLine("mod script failed to load - run npm run build");
document.head.appendChild(script);

function requireSocket(): FakeSocket {
  if (!socket) {
    socket = new FakeSocket("wss://harness.invalid");
    socket.open();
  }
  return socket;
}

function emit(type: string, args: unknown[] = []): void {
  requireSocket().emit(type, args);
}

function bootstrap(): void {
  const gameLike = new WebSocket("wss://s1.moomodding.io");
  logLine(`game-like socket created through the patched constructor: ${gameLike instanceof FakeSocket}`);
  gameLike.binaryType = "arraybuffer";
  gameLike.addEventListener("message", () => {
    /* the vanilla client's own listener */
  });
  gameLike.addEventListener("open", () => logLine("game listener: open"));
  if (gameLike instanceof FakeSocket) gameLike.open();

  window.setInterval(refreshState, 250);

  document.querySelectorAll<HTMLButtonElement>("[data-emit]").forEach((button) => {
    button.addEventListener("click", () => {
      const type = button.dataset.emit ?? "";
      const args = JSON.parse(button.dataset.args ?? "[]") as unknown[];
      emit(type, args);
    });
  });

  const bad = document.getElementById("emit-bad");
  bad?.addEventListener("click", () => requireSocket().emitRaw(new TextEncoder().encode("not msgpack").buffer));
  const text = document.getElementById("emit-text");
  text?.addEventListener("click", () => requireSocket().emitRaw("plain text frame"));
  const toggle = document.getElementById("toggle-panel");
  toggle?.addEventListener("click", () => window.__mooSessionInsights?.togglePanel());
  const closeSocket = document.getElementById("close-socket");
  closeSocket?.addEventListener("click", () => socket?.close());
  const reopen = document.getElementById("reopen-socket");
  reopen?.addEventListener("click", () => {
    const next = new FakeSocket("wss://s1.moomodding.io");
    next.open();
  });

  const stage = document.getElementById("stage");
  stage?.addEventListener("pointerdown", () => {
    clicks += 1;
    if (clickEl) clickEl.textContent = `stage clicks: ${clicks} (clicks on the panel must not count)`;
  });

  // A scripted life so the panel is populated without any manual input.
  const script: Array<[number, () => void]> = [
    [300, () => emit("io-init", [42])],
    [600, () => emit("1", [7])],
    [900, () => emit("2", [[42, 7, "AJ", 300, 410, 1.2, 100, 100, 45, 3], true])],
    [1200, () => emit("9", ["food", 100, 1])],
    [1350, () => emit("9", ["wood", 65, 1])],
    [1500, () => emit("9", ["stone", 30, 1])],
    [1650, () => emit("9", ["points", 0, 1])],
    [2100, () => emit("9", ["points", 45, 1])],
    [2600, () => emit("h", [7, 76])],
    [3000, () => emit("t", [320, 400, 24, 1])],
    [3400, () => emit("9", ["kills", 1, 1])],
    [3800, () => emit("h", [7, 84])],
    [4200, () => emit("9", ["points", 120, 1])],
    [4600, () => emit("t", [320, 400, 31, 1])],
    [5200, () => emit("h", [7, 52])],
    [6000, () => emit("9", ["kills", 2, 1])],
    [6600, () => emit("15", [200, 360, 3])],
    [6900, () => socket?.send(msgpackEncode(["M", []]))],
    [7600, () => emit("h", [7, 0])],
    [7700, () => emit("11", [])],
  ];
  for (const [delay, action] of script) window.setTimeout(action, delay);
}

declare global {
  interface Window {
    __harness?: {
      emit(type: string, args?: unknown[]): void;
      socket(): FakeSocket | null;
    };
  }
}

window.__harness = {
  emit,
  socket: () => socket,
};
