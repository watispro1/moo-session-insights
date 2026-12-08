/**
 * Session Insights - entry point.
 *
 * Runs at document-start (the moomodding loader injects hook mods before the
 * game bundle), wraps window.WebSocket before the client constructs its socket,
 * tees both directions, decodes msgpack frames and renders a read-only overlay.
 *
 * Nothing here is allowed to break the vanilla client: every frame goes through
 * guarded decoding, every DOM update is inside the overlay root, and no event is
 * swallowed except the mod's own Alt+Shift hotkeys.
 */

import { createFrameDecoder } from "./decoder";
import { toSessionEvent } from "./packets";
import type { SessionEvent } from "./packets";
import { loadSession, saveSession } from "./session-store";
import type { SessionSnapshot } from "./session-store";
import { createInitialState, reduce, resetSessionTotals } from "./state";
import type { SessionState } from "./types";
import { createOverlay } from "./ui";
import type { Overlay, OverlayMeta } from "./ui";

export const VERSION = "1.2.0";
const LOG_PREFIX = "[Session Insights]";

type Connection = OverlayMeta["connection"];

type SendData = Parameters<WebSocket["send"]>[0];

interface SocketAttachment {
  readonly socket: WebSocket;
  readonly onMessage: (event: MessageEvent) => void;
  readonly nativeSend: WebSocket["send"];
  readonly onOpen: () => void;
  readonly onClose: () => void;
}

export interface SessionInsightsApi {
  readonly version: string;
  getState(): SessionState;
  getMeta(): OverlayMeta;
  getDecoderStats(): ReturnType<typeof createFrameDecoder>["stats"];
  togglePanel(): void;
  toggleCompact(): void;
  resetSession(): void;
  unload(): void;
}

declare global {
  interface Window {
    __mooSessionInsights?: SessionInsightsApi;
    __mooSessionInsightsHook?: boolean;
    msgpack?: unknown;
  }
}

function isChatFocused(doc: Document): boolean {
  const active = doc.activeElement as HTMLElement | null;
  if (!active) return false;
  const tag = active.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || active.isContentEditable;
}

function boot(): void {
  if (window.__mooSessionInsights) {
    console.info(`${LOG_PREFIX} already active, skipping duplicate load.`);
    return;
  }

  const now = (): number => Date.now();
  const decoder = createFrameDecoder({ pageMsgpack: window.msgpack, now });
  const store = ((): Storage | null => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();
  // Session counters resume across a reload; the current life never does.
  const restored = loadSession(store, now());
  let state = createInitialState(now(), restored?.totals ?? null, restored?.history ?? null);
  let overlaysMounted = false;
  let connection: Connection = "waiting";
  let rx = 0;
  let tx = 0;
  let badFrames = 0;
  let handlerErrors = 0;
  let renderQueued = false;
  let renderTimer: ReturnType<typeof setTimeout> | null = null;
  let sessionTimer: ReturnType<typeof setTimeout> | null = null;
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let destroyed = false;

  const attachments = new Set<SocketAttachment>();
  let overlay: Overlay | null = null;

  const decoderName = decoder.pageDecoderAvailable ? "page msgpack" : "bundled msgpack";

  const meta = (): OverlayMeta => ({
    connection,
    rx,
    tx,
    badFrames,
    decoder: decoderName,
  });

  const render = (): void => {
    if (!overlay || destroyed) return;
    try {
      overlay.render(state, meta(), now());
    } catch (error) {
      handlerErrors += 1;
      console.warn(`${LOG_PREFIX} render failed:`, error);
    }
  };

  const scheduleRender = (): void => {
    if (renderQueued || destroyed) return;
    renderQueued = true;
    renderTimer = setTimeout(() => {
      renderQueued = false;
      renderTimer = null;
      render();
    }, 120);
  };

  const sessionSnapshot = (): SessionSnapshot => ({ totals: state.totals, history: state.history });

  const scheduleSessionSave = (): void => {
    if (sessionTimer) clearTimeout(sessionTimer);
    sessionTimer = setTimeout(() => {
      sessionTimer = null;
      if (!destroyed) saveSession(store, sessionSnapshot(), now());
    }, 400);
  };

  const apply = (event: SessionEvent | null): void => {
    if (!event) return;
    try {
      const previousTotals = state.totals;
      const next = reduce(state, event, now());
      if (next !== state) {
        state = next;
        if (next.totals !== previousTotals) scheduleSessionSave();
        scheduleRender();
      }
    } catch (error) {
      handlerErrors += 1;
      console.warn(`${LOG_PREFIX} reducer failed:`, error);
    }
  };

  const resetSession = (): void => {
    if (destroyed) return;
    state = resetSessionTotals(state);
    // Persist the cleared session now rather than waiting for the debounce.
    saveSession(store, sessionSnapshot(), now());
    scheduleRender();
  };

  const handleInbound = (raw: unknown): void => {
    const outcome = decoder.decode(raw);
    if (!outcome.ok) {
      badFrames += 1;
      scheduleRender();
      return;
    }
    rx += 1;
    const event = toSessionEvent(outcome.frame, "in");
    apply(event);
  };

  const handleOutbound = (raw: unknown): void => {
    const outcome = decoder.decode(raw);
    if (!outcome.ok) return;
    tx += 1;
    const event = toSessionEvent(outcome.frame, "out");
    if (event) apply(event);
  };

  const detach = (attachment: SocketAttachment): void => {
    try {
      attachment.socket.removeEventListener("message", attachment.onMessage);
      attachment.socket.removeEventListener("open", attachment.onOpen);
      attachment.socket.removeEventListener("close", attachment.onClose);
      attachment.socket.send = attachment.nativeSend;
    } catch {
      /* a closed socket can reject writes; nothing to do */
    }
    attachments.delete(attachment);
  };

  const attachSocket = (socket: WebSocket): void => {
    try {
      if (destroyed || !socket || typeof socket.addEventListener !== "function") return;
      for (const existing of Array.from(attachments)) {
        if (existing.socket !== socket) detach(existing);
      }

      const onMessage = (event: MessageEvent): void => {
        try {
          handleInbound(event.data);
        } catch (error) {
          handlerErrors += 1;
          badFrames += 1;
          console.warn(`${LOG_PREFIX} frame handler failed:`, error);
        }
      };
      const onOpen = (): void => {
        connection = "active";
        apply({ kind: "socket-open" });
        scheduleRender();
      };
      const onClose = (): void => {
        connection = "closed";
        apply({ kind: "socket-close" });
        scheduleRender();
        const attachment = attachmentRef;
        if (attachment) detach(attachment);
      };

      const nativeSend = socket.send;
      const attachmentRef: SocketAttachment = {
        socket,
        onMessage,
        nativeSend,
        onOpen,
        onClose,
      };

      socket.addEventListener("message", onMessage);
      socket.addEventListener("open", onOpen);
      socket.addEventListener("close", onClose);

      try {
        socket.send = function patchedSend(this: WebSocket, data: SendData): void {
          try {
            handleOutbound(data);
          } catch (error) {
            handlerErrors += 1;
            console.warn(`${LOG_PREFIX} send tee failed:`, error);
          }
          nativeSend.call(this, data);
        };
      } catch {
        /* Some environments freeze send; incoming telemetry still works. */
      }

      attachments.add(attachmentRef);
      if (socket.readyState === 1) {
        connection = "active";
      }
      scheduleRender();
    } catch (error) {
      handlerErrors += 1;
      console.warn(`${LOG_PREFIX} could not attach to socket:`, error);
    }
  };

  const installWebSocketHook = (): Connection => {
    if (window.__mooSessionInsightsHook) return connection;
    const Native = window.WebSocket;
    if (typeof Native !== "function") {
      console.warn(`${LOG_PREFIX} window.WebSocket is missing; cannot observe the session.`);
      return "unsupported";
    }

    const Wrapped = function SessionInsightsWebSocket(
      this: unknown,
      url: string | URL,
      protocols?: string | string[],
    ): WebSocket {
      const socket =
        protocols === undefined ? new Native(url) : new Native(url, protocols);
      attachSocket(socket);
      return socket;
    } as unknown as typeof WebSocket;

    Wrapped.prototype = Native.prototype;
    try {
      Object.setPrototypeOf(Wrapped, Native);
    } catch {
      /* not critical */
    }
    for (const key of ["CONNECTING", "OPEN", "CLOSING", "CLOSED"] as const) {
      try {
        Object.defineProperty(Wrapped, key, {
          value: Native[key],
          enumerable: true,
          configurable: true,
        });
      } catch {
        /* ignore */
      }
    }
    try {
      window.WebSocket = Wrapped;
      window.__mooSessionInsightsHook = true;
    } catch (error) {
      console.warn(`${LOG_PREFIX} could not replace window.WebSocket:`, error);
      return "unsupported";
    }
    return "waiting";
  };

  const unload = (): void => {
    if (destroyed) return;
    destroyed = true;
    try {
      window.removeEventListener("keydown", onKeyDown, true);
    } catch {
      /* ignore */
    }
    if (renderTimer) clearTimeout(renderTimer);
    if (sessionTimer) {
      clearTimeout(sessionTimer);
      sessionTimer = null;
      saveSession(store, sessionSnapshot(), now());
    }
    if (tickTimer) clearInterval(tickTimer);
    renderTimer = null;
    tickTimer = null;
    for (const attachment of Array.from(attachments)) detach(attachment);
    try {
      overlay?.destroy();
    } catch (error) {
      console.warn(`${LOG_PREFIX} UI teardown failed:`, error);
    }
    overlay = null;
    if (window.__mooSessionInsights === api) delete window.__mooSessionInsights;
    console.info(`${LOG_PREFIX} unloaded. Reload the sandbox to restore it.`);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
    if (event.repeat) return;
    if (isChatFocused(document)) return;
    const code = event.code;
    if (code !== "KeyS" && code !== "KeyU" && code !== "KeyC") return;
    // The combo belongs to the mod, so the game never sees it. No other key is
    // ever intercepted.
    event.preventDefault();
    event.stopImmediatePropagation();
    if (code === "KeyS") {
      overlay?.toggle();
      scheduleRender();
    } else if (code === "KeyC") {
      overlay?.toggleCompact();
      scheduleRender();
    } else {
      unload();
    }
  };

  const mountOverlay = (): void => {
    if (overlaysMounted || destroyed) return;
    overlaysMounted = true;
    try {
      overlay = createOverlay({ onUnload: unload, onResetSession: resetSession });
      overlay.mount();
      render();
    } catch (error) {
      console.warn(`${LOG_PREFIX} could not mount the panel:`, error);
      overlay = null;
    }
  };

  const api: SessionInsightsApi = {
    version: VERSION,
    getState: () => state,
    getMeta: meta,
    getDecoderStats: () => decoder.stats,
    togglePanel: () => {
      overlay?.toggle();
      scheduleRender();
    },
    toggleCompact: () => {
      overlay?.toggleCompact();
      scheduleRender();
    },
    resetSession,
    unload,
  };

  try {
    connection = installWebSocketHook();
    window.__mooSessionInsights = api;
  } catch (error) {
    console.warn(`${LOG_PREFIX} startup failed:`, error);
    return;
  }

  try {
    window.addEventListener("keydown", onKeyDown, true);
  } catch {
    /* keyboard control is optional; the panel buttons still work */
  }

  if (document.body) {
    mountOverlay();
  } else {
    document.addEventListener("DOMContentLoaded", mountOverlay, { once: true });
  }

  tickTimer = setInterval(() => {
    if (destroyed) return;
    if (!overlaysMounted && document.body) mountOverlay();
    render();
  }, 500);

  console.info(
    `${LOG_PREFIX} v${VERSION} active. Decoder: ${decoderName}. Waiting for the game socket. ` +
      `Alt+Shift+S toggles the panel, Alt+Shift+C switches to the one-line bar, Alt+Shift+U unloads.`,
  );
}

try {
  boot();
} catch (error) {
  // A broken mod must never take the game down with it.
  console.warn(`${LOG_PREFIX} failed to start:`, error);
}
