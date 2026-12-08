/**
 * Panel settings, persistence and small formatting helpers.
 *
 * Kept separate from the DOM code so the overlay module stays readable and the
 * helpers can be reasoned about without a document.
 */

import { MAX_HEIGHT, MAX_WIDTH, MIN_HEIGHT, MIN_WIDTH } from "./ui-css";
import type { FeedEntry, LifeSummary } from "./types";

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

export function summaryText(summary: LifeSummary): string {
  const kills = summary.kills === 1 ? "1 kill" : `${summary.kills} kills`;
  return `Survived ${fmtDuration(summary.survivedMs)} with ${kills} and ${Math.round(
    summary.goldEarned,
  )} gold.`;
}
