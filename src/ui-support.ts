/**
 * Panel settings, persistence and small formatting helpers.
 *
 * Kept separate from the DOM code so the overlay module stays readable and the
 * helpers can be reasoned about without a document.
 */

import { MAX_HEIGHT, MAX_WIDTH, MIN_HEIGHT, MIN_WIDTH } from "./ui-css";
import type { FeedEntry, LifeSummary, SessionState, SessionTotals } from "./types";

/** HP percentage at or below which the panel switches to its alert state. */
export const LOW_HP_PCT = 35;

export const STORAGE_KEY = "moo-session-insights:panel:v1";

export interface PanelSettings {
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  collapsed: boolean;
  /** One-line mode: health, gold and streak only. */
  compact: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function defaultSettings(doc: Document): PanelSettings {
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
    compact: false,
  };
}

export function loadSettings(storage: StorageLike | null, doc: Document): PanelSettings {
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
      compact: value.compact === true,
    };
  } catch {
    return fallback;
  }
}

export function fmtNumber(value: number | null): string {
  if (value === null) return "--";
  return String(Math.round(value));
}

export function fmtDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes <= 0) return `${seconds}s`;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

export function fmtAgo(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  return seconds <= 0 ? "now" : `${seconds}s ago`;
}

export function feedLabel(entry: FeedEntry): string {
  if (entry.kind === "damage-taken") return `-${entry.amount} taken`;
  if (entry.kind === "damage-dealt") return `+${entry.amount} dealt`;
  return `+${entry.amount} healed`;
}

export function feedClass(entry: FeedEntry): string {
  if (entry.kind === "damage-taken") return "si-taken";
  if (entry.kind === "damage-dealt") return "si-dealt";
  return "si-heal";
}

/**
 * The low-health nudge, or null when there is nothing to say. It only reads
 * state: the player still presses the key themselves.
 */
export function healHint(
  state: Pick<SessionState, "alive" | "health" | "maxHealth" | "food">,
): string | null {
  if (!state.alive || state.health === null) return null;
  const max = state.maxHealth ?? 100;
  if (max <= 0) return null;
  if ((state.health / max) * 100 > LOW_HP_PCT) return null;
  return state.food !== null && state.food > 0 ? "low hp - eat now (E)" : "low hp - no food";
}

/** Kills per death across the session, always one decimal place. */
export function kdText(totals: SessionTotals): string {
  if (totals.deaths <= 0) return `${totals.kills}.0`;
  return (totals.kills / totals.deaths).toFixed(1);
}

/** One line for the recent-lives list. */
export function lifeLine(summary: LifeSummary): string {
  const kills = summary.kills === 1 ? "1 kill" : `${summary.kills} kills`;
  return `${fmtDuration(summary.survivedMs)}  ${kills}  ${Math.round(summary.goldEarned)}g`;
}

/** The whole session as JSON, for the copy button. */
export function sessionExportJson(state: SessionState, exportedAt: number): string {
  return JSON.stringify(
    {
      mod: "session-insights",
      exportedAt,
      sessionStartedAt: state.sessionStartedAt,
      name: state.name,
      totals: state.totals,
      history: state.history,
    },
    null,
    2,
  );
}

export function summaryText(summary: LifeSummary): string {
  const kills = summary.kills === 1 ? "1 kill" : `${summary.kills} kills`;
  return `Survived ${fmtDuration(summary.survivedMs)} with ${kills} and ${Math.round(
    summary.goldEarned,
  )} gold.`;
}
