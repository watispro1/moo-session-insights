/**
 * Overlay panel. Everything is created from this module: no HTML files, no
 * dependencies, no host CSS assumptions.
 *
 * Layout rules that keep it out of the game's way:
 *  - the fixed root is pointer-events:none, only the panel itself accepts input
 *  - no element is ever focused and no click is synthesised
 *  - every selector is scoped under #moo-session-insights-root with a si- prefix
 */

import {
  goldPerMinute,
  lifeDurationMs,
} from "./state";
import type { FeedEntry, LifeSummary, SessionState } from "./types";

export const STYLE_ID = "moo-session-insights-style";
export const ROOT_ID = "moo-session-insights-root";
const STORAGE_KEY = "moo-session-insights:panel:v1";

const MIN_WIDTH = 210;
const MAX_WIDTH = 460;
const MIN_HEIGHT = 150;
const MAX_HEIGHT = 560;
const SUMMARY_VISIBLE_MS = 15000;

export interface PanelSettings {
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  collapsed: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface OverlayMeta {
  readonly connection: "waiting" | "active" | "closed" | "unsupported";
  readonly rx: number;
  readonly tx: number;
  readonly badFrames: number;
  readonly decoder: string;
}

export interface OverlayOptions {
  readonly document?: Document;
  readonly storage?: StorageLike | null;
  readonly onUnload?: () => void;
}

export interface Overlay {
  mount(): void;
  render(state: SessionState, meta: OverlayMeta, now: number): void;
  destroy(): void;
  show(): void;
  hide(): void;
  isVisible(): boolean;
  toggle(): void;
}

const CSS = `
#${ROOT_ID} {
  position: fixed;
  inset: 0;
  z-index: 999999;
  pointer-events: none;
  font-family: "Trebuchet MS", "Segoe UI", system-ui, sans-serif;
  font-size: 12px;
  line-height: 1.3;
  color: #e8f2e2;
  text-align: left;
  letter-spacing: 0;
  text-shadow: none;
  box-sizing: border-box;
}
#${ROOT_ID} *, #${ROOT_ID} *::before, #${ROOT_ID} *::after { box-sizing: border-box; }
#${ROOT_ID} .si-panel {
  position: fixed;
  pointer-events: auto;
  width: 248px;
  min-width: ${MIN_WIDTH}px;
  max-width: ${MAX_WIDTH}px;
  min-height: ${MIN_HEIGHT}px;
  max-height: ${MAX_HEIGHT}px;
  display: flex;
  flex-direction: column;
  background: #0b110d;
  border: 1px solid rgba(126, 229, 89, 0.45);
  border-radius: 6px;
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.45);
  overflow: hidden;
  user-select: none;
}
#${ROOT_ID} .si-panel[hidden] { display: none; }
#${ROOT_ID} .si-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px 5px 8px;
  background: rgba(126, 229, 89, 0.12);
  border-bottom: 1px solid rgba(126, 229, 89, 0.25);
  cursor: grab;
  touch-action: none;
}
#${ROOT_ID} .si-head.si-dragging { cursor: grabbing; }
#${ROOT_ID} .si-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #6b6b6b;
  flex: 0 0 auto;
}
#${ROOT_ID} .si-dot.si-on { background: #7ee559; box-shadow: 0 0 6px rgba(126, 229, 89, 0.8); }
#${ROOT_ID} .si-dot.si-warn { background: #e5b559; }
#${ROOT_ID} .si-title {
  flex: 1 1 auto;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #cde8bf;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${ROOT_ID} .si-btn {
  pointer-events: auto;
  appearance: none;
  background: transparent;
  border: 1px solid rgba(126, 229, 89, 0.3);
  border-radius: 3px;
  color: #cde8bf;
  font: inherit;
  font-size: 11px;
  line-height: 1;
  padding: 3px 5px;
  cursor: pointer;
}
#${ROOT_ID} .si-btn:hover { background: rgba(126, 229, 89, 0.18); color: #ffffff; }
#${ROOT_ID} .si-body {
  flex: 1 1 auto;
  padding: 7px 8px 6px;
  overflow: auto;
  scrollbar-width: thin;
}
#${ROOT_ID} .si-panel.si-collapsed .si-body,
#${ROOT_ID} .si-panel.si-collapsed .si-resize { display: none; }
#${ROOT_ID} .si-panel.si-collapsed { min-height: 0; height: auto !important; }
#${ROOT_ID} .si-row { display: flex; align-items: baseline; gap: 6px; margin-bottom: 5px; }
#${ROOT_ID} .si-label {
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #8fa88a;
}
#${ROOT_ID} .si-value { font-variant-numeric: tabular-nums; color: #ffffff; }
#${ROOT_ID} .si-hp-track {
  position: relative;
  flex: 1 1 auto;
  height: 9px;
  background: rgba(255, 255, 255, 0.09);
  border-radius: 2px;
  overflow: hidden;
}
#${ROOT_ID} .si-hp-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 0%;
  background: linear-gradient(90deg, #57923c, #7ee559);
  transition: width 120ms linear;
}
#${ROOT_ID} .si-hp-fill.si-low { background: linear-gradient(90deg, #8f2f2f, #e55959); }
#${ROOT_ID} .si-res {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
  margin: 2px 0 6px;
}
#${ROOT_ID} .si-cell {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 3px;
  padding: 3px 4px;
}
#${ROOT_ID} .si-cell .si-label { display: block; font-size: 9px; }
#${ROOT_ID} .si-cell .si-value { display: block; font-size: 13px; }
#${ROOT_ID} .si-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px 6px;
  margin-bottom: 6px;
}
#${ROOT_ID} .si-stat { display: flex; flex-direction: column; gap: 0; min-width: 0; }
#${ROOT_ID} .si-stat .si-label { font-size: 9px; white-space: nowrap; }
#${ROOT_ID} .si-stat .si-value { font-size: 12px; white-space: nowrap; }
#${ROOT_ID} .si-feed {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 5px;
  margin-top: 1px;
  min-height: 18px;
}
#${ROOT_ID} .si-feed-title {
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #8fa88a;
  margin-bottom: 3px;
}
#${ROOT_ID} .si-feed-list { list-style: none; margin: 0; padding: 0; }
#${ROOT_ID} .si-feed-list li {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  font-variant-numeric: tabular-nums;
  color: #d8e6d2;
}
#${ROOT_ID} .si-feed-list li.si-taken { color: #f0a2a2; }
#${ROOT_ID} .si-feed-list li.si-dealt { color: #e8e2a2; }
#${ROOT_ID} .si-feed-list li.si-heal { color: #9fe59f; }
#${ROOT_ID} .si-feed-empty { color: #6f816c; font-style: italic; }
#${ROOT_ID} .si-foot {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  margin-top: 6px;
  padding-top: 5px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 9px;
  color: #7f947a;
}
#${ROOT_ID} .si-foot .si-link {
  appearance: none;
  background: none;
  border: none;
  color: #a9c9a0;
  font: inherit;
  font-size: 9px;
  padding: 0;
  cursor: pointer;
  text-decoration: underline;
}
#${ROOT_ID} .si-resize {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 14px;
  height: 14px;
  cursor: nwse-resize;
  touch-action: none;
  background: linear-gradient(135deg, transparent 50%, rgba(126, 229, 89, 0.5) 50%);
  border-bottom-right-radius: 5px;
}
#${ROOT_ID} .si-hit {
  position: fixed;
  pointer-events: none;
  padding: 3px 7px;
  border-radius: 3px;
  background: rgba(30, 12, 12, 0.86);
  border: 1px solid rgba(229, 89, 89, 0.55);
  color: #ffc9c9;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
#${ROOT_ID} .si-hit.si-quiet {
  background: rgba(12, 18, 14, 0.7);
  border-color: rgba(255, 255, 255, 0.14);
  color: #93a58d;
}
#${ROOT_ID} .si-summary {
  position: fixed;
  pointer-events: auto;
  width: 248px;
  padding: 8px 9px;
  border-radius: 6px;
  background: rgba(10, 15, 12, 0.95);
  border: 1px solid rgba(126, 229, 89, 0.45);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
}
#${ROOT_ID} .si-summary[hidden] { display: none; }
#${ROOT_ID} .si-summary h3 {
  margin: 0 0 5px;
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #cde8bf;
}
#${ROOT_ID} .si-summary p { margin: 0 0 6px; color: #dfeada; }
#${ROOT_ID} .si-summary .si-sum-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px 8px;
  margin-bottom: 7px;
}
#${ROOT_ID} .si-chip {
  position: fixed;
  top: 8px;
  right: 8px;
  pointer-events: none;
  padding: 2px 6px;
  border-radius: 3px;
  background: rgba(12, 18, 14, 0.8);
  border: 1px solid rgba(126, 229, 89, 0.4);
  color: #9fc793;
  font-size: 10px;
  letter-spacing: 0.08em;
}
#${ROOT_ID} .si-chip[hidden] { display: none; }
`;

function defaultSettings(doc: Document): PanelSettings {
  const view = doc.defaultView;
  const width = 248;
  const height = 276;
  const viewportW = view?.innerWidth ?? 1024;
  const viewportH = view?.innerHeight ?? 768;
  return {
    x: 12,
    y: Math.max(64, viewportH - height - 96),
    w: width,
    h: height,
    visible: true,
    collapsed: false,
  };
}

function loadSettings(storage: StorageLike | null, doc: Document): PanelSettings {
  const fallback = defaultSettings(doc);
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return fallback;
    const value = parsed as Partial<PanelSettings>;
    const number = (input: unknown, min: number, max: number, base: number): number =>
      typeof input === "number" && Number.isFinite(input) ? Math.min(max, Math.max(min, input)) : base;
    return {
      x: number(value.x, 0, Math.max(0, (doc.defaultView?.innerWidth ?? 1024) - 80), fallback.x),
      y: number(value.y, 0, Math.max(0, (doc.defaultView?.innerHeight ?? 768) - 40), fallback.y),
      w: number(value.w, MIN_WIDTH, MAX_WIDTH, fallback.w),
      h: number(value.h, MIN_HEIGHT, MAX_HEIGHT, fallback.h),
      visible: value.visible !== false,
      collapsed: value.collapsed === true,
    };
  } catch {
    return fallback;
  }
}

function fmtNumber(value: number | null): string {
  if (value === null) return "--";
  return String(Math.round(value));
}

function fmtDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes <= 0) return `${seconds}s`;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

function fmtAgo(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  return seconds <= 0 ? "now" : `${seconds}s ago`;
}

function feedLabel(entry: FeedEntry): string {
  if (entry.kind === "damage-taken") return `-${entry.amount} taken`;
  if (entry.kind === "damage-dealt") return `+${entry.amount} dealt`;
  return `+${entry.amount} healed`;
}

function feedClass(entry: FeedEntry): string {
  if (entry.kind === "damage-taken") return "si-taken";
  if (entry.kind === "damage-dealt") return "si-dealt";
  return "si-heal";
}

function summaryText(summary: LifeSummary): string {
  const kills = summary.kills === 1 ? "1 kill" : `${summary.kills} kills`;
  return `Survived ${fmtDuration(summary.survivedMs)} with ${kills} and ${Math.round(
    summary.goldEarned,
  )} gold.`;
}

export function createOverlay(options: OverlayOptions = {}): Overlay {
  const doc = options.document ?? document;
  const storage =
    options.storage !== undefined
      ? options.storage
      : (() => {
          try {
            return doc.defaultView?.localStorage ?? null;
          } catch {
            return null;
          }
        })();

  let settings = loadSettings(storage, doc);
  let root: HTMLDivElement | null = null;
  let panel: HTMLDivElement | null = null;
  let body: HTMLDivElement | null = null;
  let chip: HTMLDivElement | null = null;
  let hit: HTMLDivElement | null = null;
  let summaryEl: HTMLDivElement | null = null;
  let summaryBody: HTMLDivElement | null = null;
  let summaryAt: number | null = null;
  let summaryTimer: ReturnType<typeof setTimeout> | null = null;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;
  let onViewportResize: (() => void) | null = null;

  const text = new Map<string, HTMLElement>();
  const cells = new Map<string, HTMLElement>();
  let hpFill: HTMLDivElement | null = null;
  let hpText: HTMLElement | null = null;
  let feedList: HTMLUListElement | null = null;
  let feedEmpty: HTMLElement | null = null;
  let footStatus: HTMLElement | null = null;
  let footCounts: HTMLElement | null = null;
  let dot: HTMLElement | null = null;
  let title: HTMLElement | null = null;

  function save(): void {
    if (!storage) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(settings));
      } catch {
        /* storage can be blocked in private mode; position is a nicety */
      }
    }, 150);
  }

  function clampPosition(): void {
    const view = doc.defaultView;
    if (!view) return;
    const width = panel?.offsetWidth || settings.w;
    const height = panel?.offsetHeight || settings.h;
    settings.x = Math.min(Math.max(0, settings.x), Math.max(0, view.innerWidth - Math.min(width, 120)));
    settings.y = Math.min(Math.max(0, settings.y), Math.max(0, view.innerHeight - 32));
    settings.y = Math.max(0, Math.min(settings.y, Math.max(0, view.innerHeight - 32)));
    if (settings.y + height > view.innerHeight) {
      settings.y = Math.max(0, view.innerHeight - height);
    }
  }

  function applyGeometry(): void {
    if (!panel) return;
    panel.style.left = `${Math.round(settings.x)}px`;
    panel.style.top = `${Math.round(settings.y)}px`;
    panel.style.width = `${Math.round(settings.w)}px`;
    panel.style.height = settings.collapsed ? "auto" : `${Math.round(settings.h)}px`;
    panel.classList.toggle("si-collapsed", settings.collapsed);
    if (hit) {
      hit.style.left = `${Math.round(settings.x)}px`;
      hit.style.top = `${Math.round(settings.y + (panel.offsetHeight || settings.h) + 6)}px`;
    }
    if (summaryEl) {
      // Keep the summary beside the panel instead of covering the live numbers.
      const view = doc.defaultView;
      const viewportW = view?.innerWidth ?? 1024;
      const viewportH = view?.innerHeight ?? 768;
      const width = Math.round(Math.max(220, settings.w));
      const panelWidth = panel?.offsetWidth ?? settings.w;
      let left = Math.round(settings.x + panelWidth + 8);
      if (left + width > viewportW - 8) left = Math.max(8, Math.round(settings.x - width - 8));
      summaryEl.style.left = `${left}px`;
      summaryEl.style.top = `${Math.max(8, Math.min(Math.round(settings.y), viewportH - 140))}px`;
      summaryEl.style.width = `${width}px`;
    }
  }

  function setVisible(visible: boolean): void {
    settings.visible = visible;
    if (panel) panel.hidden = !visible;
    if (hit) hit.hidden = !visible;
    if (summaryEl && !visible) summaryEl.hidden = true;
    if (chip) chip.hidden = visible;
    save();
  }

  function showSummary(summary: LifeSummary, now: number): void {
    if (!summaryEl || !summaryBody) return;
    summaryAt = summary.endedAt;
    summaryBody.textContent = `${summaryText(summary)} Age ${summary.age ?? "--"}. Kills in life: ${summary.kills}. Gold this life: ${Math.round(
      summary.goldEarned,
    )}.`;
    summaryEl.hidden = !settings.visible;
    applyGeometry();
    if (summaryTimer) clearTimeout(summaryTimer);
    summaryTimer = setTimeout(() => {
      summaryTimer = null;
      if (summaryEl) summaryEl.hidden = true;
    }, SUMMARY_VISIBLE_MS);
    void now;
  }
