/**
 * Session persistence: the counters plus a short life history.
 *
 * Only session-level data is stored, not the whole reducer state: the current
 * life, feed, last hit and player identity are server data and mean nothing
 * after a reload. Reads are validated and guarded, so a corrupt or stale record
 * is ignored instead of trusted.
 *
 * `history` arrived in 1.2.0. Records written by 1.1.0 have no history and
 * still load, with an empty list.
 */

import { HISTORY_LIMIT } from "./state";
import type { LifeSummary, SessionTotals } from "./types";

export const SESSION_KEY = "moo-session-insights:session:v1";

/** A session that has been idle longer than this starts fresh. */
export const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;

export interface SessionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SessionSnapshot {
  readonly totals: SessionTotals;
  readonly history: readonly LifeSummary[];
}

export interface StoredSession extends SessionSnapshot {
  readonly savedAt: number;
}

export function emptyTotals(): SessionTotals {
  return { lives: 0, kills: 0, deaths: 0, bestStreak: 0, goldEarned: 0 };
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function maybeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function sanitizeSummary(value: unknown): LifeSummary | null {
  if (!value || typeof value !== "object") return null;
  const entry = value as Record<string, unknown>;
  const startedAt = maybeNumber(entry.startedAt);
  const endedAt = maybeNumber(entry.endedAt);
  if (startedAt === null || endedAt === null) return null;
  return {
    startedAt,
    endedAt,
    survivedMs: count(entry.survivedMs),
    kills: count(entry.kills),
    goldEarned: count(entry.goldEarned),
    age: maybeNumber(entry.age),
    food: maybeNumber(entry.food),
    wood: maybeNumber(entry.wood),
    stone: maybeNumber(entry.stone),
  };
}

function sanitizeHistory(value: unknown): LifeSummary[] {
  if (!Array.isArray(value)) return [];
  const entries: LifeSummary[] = [];
  for (const candidate of value) {
    const entry = sanitizeSummary(candidate);
    if (entry) entries.push(entry);
  }
  entries.sort((a, b) => b.endedAt - a.endedAt);
  return entries.slice(0, HISTORY_LIMIT);
}

/** Returns the stored session, or null when there is none, it is stale, or it is unusable. */
export function loadSession(storage: SessionStorage | null, now: number): StoredSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const value = parsed as { totals?: unknown; history?: unknown; savedAt?: unknown };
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
      history: sanitizeHistory(value.history),
    };
  } catch {
    return null;
  }
}

/** Best effort: storage can be missing, blocked or full, and none of that may break the mod. */
export function saveSession(
  storage: SessionStorage | null,
  snapshot: SessionSnapshot,
  now: number,
): void {
  if (!storage) return;
  try {
    storage.setItem(
      SESSION_KEY,
      JSON.stringify({
        totals: snapshot.totals,
        // Sort before trimming: the newest lives are the ones worth keeping.
        history: [...snapshot.history].sort((a, b) => b.endedAt - a.endedAt).slice(0, HISTORY_LIMIT),
        savedAt: now,
      }),
    );
  } catch {
    /* persistence is a nicety; the live panel keeps working */
  }
}
