/**
 * Session totals persistence.
 *
 * Only the five session counters are stored, not the whole reducer state: the
 * current life, feed and player identity are server data and mean nothing after
 * a reload. Reads are validated and guarded, so a corrupt or stale record is
 * ignored instead of being trusted.
 */

import type { SessionTotals } from "./types";

export const SESSION_KEY = "moo-session-insights:session:v1";

/** A session that has been idle longer than this starts fresh. */
export const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;

export interface SessionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface StoredSession {
  readonly totals: SessionTotals;
  readonly savedAt: number;
}

export function emptyTotals(): SessionTotals {
  return { lives: 0, kills: 0, deaths: 0, bestStreak: 0, goldEarned: 0 };
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** Returns the stored session, or null when there is none, it is stale, or it is unusable. */
export function loadSession(storage: SessionStorage | null, now: number): StoredSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const value = parsed as { totals?: unknown; savedAt?: unknown };
    if (typeof value.savedAt !== "number" || !Number.isFinite(value.savedAt)) return null;
    if (now - value.savedAt > SESSION_MAX_AGE_MS) return null;
    if (!value.totals || typeof value.totals !== "object") return null;
    const totals = value.totals as Record<string, unknown>;
    return {
      savedAt: value.savedAt,
      totals: {
        lives: count(totals.lives),
        kills: count(totals.kills),
        deaths: count(totals.deaths),
        bestStreak: count(totals.bestStreak),
        goldEarned: count(totals.goldEarned),
      },
    };
  } catch {
    return null;
  }
}

/** Best effort: storage can be missing, blocked or full, and none of that may break the mod. */
export function saveSession(storage: SessionStorage | null, totals: SessionTotals, now: number): void {
  if (!storage) return;
  try {
    storage.setItem(SESSION_KEY, JSON.stringify({ totals, savedAt: now }));
  } catch {
    /* persistence is a nicety; the live panel keeps working */
  }
}
