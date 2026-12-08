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

const STORAGE_KEY = "moo-session-insights:panel:v1";
const SESSION_KEY = "moo-session-insights:session:v1";
const ROOT_ID = "moo-session-insights-root";

const geometryEl = document.getElementById("geometry-check");
const geometryLines: string[] = [];
let geometryPass = true;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function fmtRect(rect: Rect): string {
  return `${rect.x},${rect.y} ${rect.w}x${rect.h}`;
}

function reportGeometry(line: string, ok: boolean): void {
  geometryPass = geometryPass && ok;
  geometryLines.push(`${ok ? "PASS" : "FAIL"}  ${line}`);
  if (geometryEl) geometryEl.textContent = geometryLines.join("\n");
  logLine(`geometry ${ok ? "PASS" : "FAIL"}: ${line}`);
}

function panelEl(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`#${ROOT_ID} .si-panel`);
}

function rectOf(el: Element): Rect {
  const rect = el.getBoundingClientRect();
  return {
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    w: Math.round(rect.width),
    h: Math.round(rect.height),
  };
}

function readStoredGeometry(): Rect | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Rect>;
    if (
      typeof value.x !== "number" ||
      typeof value.y !== "number" ||
      typeof value.w !== "number" ||
      typeof value.h !== "number"
    ) {
      return null;
    }
    return { x: value.x, y: value.y, w: value.w, h: value.h };
  } catch {
    return null;
  }
}

/** Synthetic pointers have no active pointer id, so the harness dispatches the
 * moves at the handle itself instead of relying on pointer capture. */
function pointer(target: Element, type: string, x: number, y: number): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: x,
      clientY: y,
    }),
  );
}

function checkRestoredGeometry(): void {
  const stored = readStoredGeometry();
  if (!stored) {
    reportGeometry("no stored geometry yet (first load)", true);
    return;
  }
  const panel = panelEl();
  if (!panel) {
    reportGeometry("panel did not mount after reload", false);
    return;
  }
  const rect = rectOf(panel);
  reportGeometry(
    `restored ${fmtRect(rect)} from ${fmtRect(stored)}`,
    rect.x === stored.x && rect.y === stored.y && rect.w === stored.w && rect.h === stored.h,
  );
}

function readStoredSession(): { totals: Record<string, number>; savedAt: number } | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as { totals?: Record<string, number>; savedAt?: number };
    if (!value || typeof value !== "object" || !value.totals || typeof value.totals !== "object") {
      return null;
    }
    return { totals: value.totals, savedAt: Number(value.savedAt) };
  } catch {
    return null;
  }
}

function checkRestoredSession(): void {
  const stored = readStoredSession();
  if (!stored) {
    reportGeometry("no stored session yet (first load)", true);
    return;
  }
  const totals = window.__mooSessionInsights?.getState().totals;
  if (!totals) {
    reportGeometry("mod state missing", false);
    return;
  }
  const fields = ["lives", "kills", "deaths", "bestStreak", "goldEarned"] as const;
  const ok = fields.every((key) => totals[key] === stored.totals[key]);
  reportGeometry(
    `session restored ${JSON.stringify(totals)} from ${JSON.stringify(stored.totals)}`,
    ok,
  );
}

function compactState(): { mini: boolean; w: number; h: number } {
  const panel = panelEl();
  if (!panel) return { mini: false, w: 0, h: 0 };
  const rect = rectOf(panel);
  return { mini: panel.classList.contains("si-mini"), w: rect.w, h: rect.h };
}

function runCompactCheck(): void {
  const panel = panelEl();
  const button = document.querySelector<HTMLButtonElement>(`#${ROOT_ID} .si-compact`);
  if (!panel || !button) {
    reportGeometry("compact button missing", false);
    return;
  }
  button.click();
  const after = compactState();
  const bodyHidden = getComputedStyle(document.querySelector(`#${ROOT_ID} .si-body`) as Element).display === "none";
  reportGeometry(
    `compact toggled: mini=${after.mini} ${after.w}x${after.h} bodyHidden=${bodyHidden}`,
    after.mini && after.h < 80 && after.w < 420 && bodyHidden,
  );
}

function checkExpandedOnRespawn(): void {
  const state = compactState();
  reportGeometry(
    `respawn expanded: mini=${state.mini} ${state.w}x${state.h}`,
    !state.mini && state.h > 120,
  );
}

function runGeometryTest(fresh = false): void {
  if (fresh) {
    geometryLines.length = 0;
    geometryPass = true;
  }
  const panel = panelEl();
  const head = document.querySelector<HTMLElement>(`#${ROOT_ID} .si-head`);
  const grip = document.querySelector<HTMLElement>(`#${ROOT_ID} .si-resize`);
  if (!panel || !head || !grip) {
    reportGeometry("panel, header or resize grip missing", false);
    return;
  }

  const start = rectOf(panel);
  const dx = start.x + 40 + start.w < window.innerWidth ? 40 : -40;
  const dy = start.y + 20 + start.h < window.innerHeight ? 20 : -20;
  const hx = start.x + 40;
  const hy = start.y + 8;
  pointer(head, "pointerdown", hx, hy);
  pointer(head, "pointermove", hx + dx / 2, hy + dy / 2);
  pointer(head, "pointermove", hx + dx, hy + dy);
  pointer(head, "pointerup", hx + dx, hy + dy);
  const afterDrag = rectOf(panel);
  reportGeometry(
    `drag (${dx},${dy}): ${fmtRect(start)} -> ${fmtRect(afterDrag)}`,
    afterDrag.x === start.x + dx &&
      afterDrag.y === start.y + dy &&
      afterDrag.w === start.w &&
      afterDrag.h === start.h,
  );

  const dw = afterDrag.w + 40 <= 460 ? 40 : -40;
  const dh = afterDrag.h + 30 <= 560 ? 30 : -30;
  const gripRect = rectOf(grip);
  const gx = gripRect.x + 6;
  const gy = gripRect.y + 6;
  pointer(grip, "pointerdown", gx, gy);
  pointer(grip, "pointermove", gx + dw, gy + dh);
  pointer(grip, "pointerup", gx + dw, gy + dh);
  const afterResize = rectOf(panel);
  reportGeometry(
    `resize (${dw},${dh}): ${fmtRect(afterDrag)} -> ${fmtRect(afterResize)}`,
    afterResize.w === afterDrag.w + dw &&
      afterResize.h === afterDrag.h + dh &&
      afterResize.x === afterDrag.x &&
      afterResize.y === afterDrag.y,
  );

  // Capture the rectangle now: by the time the debounced write lands the panel
  // may already be in the compact mode that the next check toggles, so reading
  // the live panel here would race with it.
  const expected = rectOf(panel);
  window.setTimeout(() => {
    const stored = readStoredGeometry();
    reportGeometry(
      `saved ${stored ? fmtRect(stored) : "nothing"}, panel ${fmtRect(expected)}`,
      stored !== null &&
        stored.x === expected.x &&
        stored.y === expected.y &&
        stored.w === expected.w &&
        stored.h === expected.h,
    );
  }, 400);
}

function refreshState(): void {
  if (!stateEl) return;
  const api = window.__mooSessionInsights;
  stateEl.textContent = api ? JSON.stringify(api.getState(), null, 2) : "mod API not present";
}

// A synthetic pointer never becomes an active pointer, so the browser throws
// from setPointerCapture. Real drags rely on capture to keep following the
// pointer outside the handle; the harness only needs moves at the handle.
Element.prototype.setPointerCapture = () => undefined;
Element.prototype.releasePointerCapture = () => undefined;
Element.prototype.hasPointerCapture = () => false;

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

  // Restore check runs before the automatic drag so it sees the geometry the
  // previous page load saved.
  window.setTimeout(checkRestoredGeometry, 700);
  // Before the scripted spawn (600 ms), so the check sees only restored totals.
  window.setTimeout(checkRestoredSession, 350);
  window.setTimeout(() => runGeometryTest(), 1800);
  window.setTimeout(runCompactCheck, 2600);
  window.setTimeout(checkExpandedOnRespawn, 9200);

  document.getElementById("run-geometry")?.addEventListener("click", () => runGeometryTest(true));
  document.getElementById("reset-geometry")?.addEventListener("click", () => {
    // reset.html clears the keys with the mod absent, then redirects here.
    window.location.assign("/test/harness/reset.html");
  });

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
    // Respawn: the compact bar must expand when a new life starts.
    [8400, () => emit("1", [8])],
    [8600, () => emit("2", [[42, 8, "AJ", 300, 410, 1.2, 100, 100, 45, 3], true])],
  ];
  for (const [delay, action] of script) window.setTimeout(action, delay);
}

declare global {
  interface Window {
    __harness?: {
      emit(type: string, args?: unknown[]): void;
      socket(): FakeSocket | null;
      geometry: () => { pass: boolean; lines: string[] };
      runGeometryTest: (fresh?: boolean) => void;
    };
  }
}

window.__harness = {
  emit,
  socket: () => socket,
  geometry: () => ({ pass: geometryPass, lines: geometryLines.slice() }),
  runGeometryTest: (fresh?: boolean) => runGeometryTest(fresh),
};
