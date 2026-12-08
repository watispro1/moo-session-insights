/**
 * Pure session reducer.
 *
 * All changes go through `reduce(state, event, now)`. It never mutates the
 * input, never throws for odd values and keeps the feed bounded so a long
 * session cannot grow memory without limit.
 */

import type { SessionEvent } from "./packets";
import type {
  DamageTick,
  FeedEntry,
  FeedKind,
  LastHit,
  LifeSummary,
  SessionState,
  SessionTotals,
} from "./types";

export const FEED_LIMIT = 5;
/** Finished lives kept for the recent-lives list and the JSON export. */
export const HISTORY_LIMIT = 10;
/** Window used by the damage-per-second readout. */
export const DAMAGE_WINDOW_MS = 10_000;
const DAMAGE_TICK_LIMIT = 24;

const EMPTY_TOTALS: SessionTotals = {
  lives: 0,
  kills: 0,
  deaths: 0,
  bestStreak: 0,
  goldEarned: 0,
};

export function createInitialState(
  now: number,
  totals?: SessionTotals | null,
  history?: readonly LifeSummary[] | null,
): SessionState {
  return {
    sessionStartedAt: now,
    socketId: null,
    selfSid: null,
    name: null,
    alive: false,
    health: null,
    maxHealth: null,
    food: null,
    wood: null,
    stone: null,
    gold: null,
    age: null,
    kills: 0,
    deaths: 0,
    streak: 0,
    lifeStartedAt: null,
    lifeKills: 0,
    lifeGoldEarned: 0,
    lastHit: null,
    recentDamage: [],
    feed: [],
    nextFeedId: 1,
    lastLife: null,
    summaryAt: null,
    respawnRequestedAt: null,
    // A stored session resumes its counters; the current life still starts empty.
    totals: totals ? { ...totals } : EMPTY_TOTALS,
    history: history ? history.slice(0, HISTORY_LIMIT) : [],
  };
}

function addFeed(state: SessionState, kind: FeedKind, amount: number, at: number): SessionState {
  const rounded = Math.max(0, Math.round(amount));
  if (rounded <= 0) return state;
  const entry: FeedEntry = { id: state.nextFeedId, kind, amount: rounded, at };
  return {
    ...state,
    feed: [entry, ...state.feed].slice(0, FEED_LIMIT),
    nextFeedId: state.nextFeedId + 1,
  };
}

function startLife(state: SessionState, sid: number | null, now: number): SessionState {
  // The server may announce the spawn with "1" and "2" back to back. Treat a
  // second announcement within the same second as the same spawn so lives are
  // not double counted.
  const sameSpawn =
    state.alive &&
    state.lifeStartedAt !== null &&
    now - state.lifeStartedAt < 1500 &&
    (sid === null || state.selfSid === null || sid === state.selfSid);
  if (sameSpawn) {
    return { ...state, selfSid: sid ?? state.selfSid };
  }
  // The client's resetResources() zeroes every resource (including points, the
  // HUD gold) on spawn, so a new life starts at zero rather than "unknown".
  return {
    ...state,
    selfSid: sid ?? state.selfSid,
    alive: true,
    health: null,
    food: 0,
    wood: 0,
    stone: 0,
    gold: 0,
    age: 1,
    lifeStartedAt: now,
    lifeKills: 0,
    lifeGoldEarned: 0,
    lastHit: null,
    recentDamage: [],
    feed: [],
    summaryAt: null,
    respawnRequestedAt: null,
    totals: { ...state.totals, lives: state.totals.lives + 1 },
  };
}

function endLife(state: SessionState, now: number): SessionState {
  if (!state.alive && state.summaryAt !== null) return state;
  const startedAt = state.lifeStartedAt ?? now;
  const summary: LifeSummary = {
    startedAt,
    endedAt: now,
    survivedMs: Math.max(0, now - startedAt),
    kills: state.lifeKills,
    goldEarned: state.lifeGoldEarned,
    age: state.age,
    food: state.food,
    wood: state.wood,
    stone: state.stone,
  };
  return {
    ...state,
    alive: false,
    health: 0,
    deaths: state.deaths + 1,
    lastLife: summary,
    summaryAt: now,
    streak: 0,
    totals: { ...state.totals, deaths: state.totals.deaths + 1 },
    history: [summary, ...state.history].slice(0, HISTORY_LIMIT),
  };
}

export function reduce(state: SessionState, event: SessionEvent, now: number): SessionState {
  switch (event.kind) {
    case "socket-open":
      return state;

    case "socket-close":
      return {
        ...state,
        alive: false,
        selfSid: null,
        health: null,
        streak: 0,
      };

    case "socket-id":
      return state.socketId === event.socketId ? state : { ...state, socketId: event.socketId };

    case "spawn":
      return startLife(state, event.sid, now);

    case "player": {
      const isSelf = event.isYou === true || state.selfSid === event.sid;
      if (!isSelf) return state;
      const base = state.alive || state.lifeStartedAt === null ? state : startLife(state, event.sid, now);
      return {
        ...base,
        selfSid: event.sid,
        name: event.name ?? base.name,
        health: event.health ?? base.health,
        maxHealth: event.maxHealth ?? base.maxHealth,
      };
    }

    case "resource": {
      if (!state.alive) return state;
      if (event.key === "gold") {
        const earned = state.gold !== null && event.value > state.gold ? event.value - state.gold : 0;
        return {
          ...state,
          gold: event.value,
          lifeGoldEarned: state.lifeGoldEarned + earned,
          totals: { ...state.totals, goldEarned: state.totals.goldEarned + earned },
        };
      }
      if (event.key === "food") return { ...state, food: event.value };
      if (event.key === "wood") return { ...state, wood: event.value };
      return { ...state, stone: event.value };
    }

    case "kills": {
      if (event.value < state.kills) {
        // A reset (new server/session) rather than a kill.
        return { ...state, kills: event.value };
      }
      const gained = event.value - state.kills;
      if (gained <= 0) return state;
      const streak = state.streak + gained;
      return {
        ...state,
        kills: event.value,
        streak,
        lifeKills: state.lifeKills + gained,
        totals: {
          ...state.totals,
          kills: state.totals.kills + gained,
          bestStreak: Math.max(state.totals.bestStreak, streak),
        },
      };
    }

    case "health": {
      if (state.selfSid === null || event.sid !== state.selfSid) return state;
      const previous = state.health;
      const next = { ...state, health: event.value };
      if (previous === null || !state.alive) return next;

      const delta = event.value - previous;
      if (delta === 0) return next;
      if (delta < 0) {
        const hit: LastHit = { amount: Math.round(-delta), at: now, healthAfter: event.value };
        const recentDamage: DamageTick[] = [
          ...state.recentDamage.filter((tick) => now - tick.at <= DAMAGE_WINDOW_MS),
          { at: now, amount: -delta },
        ].slice(-DAMAGE_TICK_LIMIT);
        return addFeed({ ...next, lastHit: hit, recentDamage }, "damage-taken", -delta, now);
      }
      return addFeed(next, "heal", delta, now);
    }

    case "float-text": {
      if (!state.alive) return state;
      // Positive floating text is damage the local player dealt. Negative values
      // are heals, already covered by self health updates.
      if (event.value <= 0) return state;
      return addFeed(state, "damage-dealt", event.value, now);
    }

    case "death":
      return endLife(state, now);

    case "age":
      return state.age === event.age ? state : { ...state, age: event.age };

    case "spawn-request":
      return { ...state, respawnRequestedAt: now };

    case "ignored":
      return state;

    default:
      return state;
  }
}

/** Clears the stored session. The life in progress keeps counting. */
export function resetSessionTotals(state: SessionState): SessionState {
  return { ...state, totals: EMPTY_TOTALS, history: [] };
}

/** Gold (points) gained per minute during the current life; null until measurable. */
export function goldPerMinute(state: SessionState, now: number): number | null {
  if (!state.alive || state.lifeStartedAt === null) return null;
  const minutes = (now - state.lifeStartedAt) / 60000;
  if (minutes < 0.05) return null;
  return Math.round(state.lifeGoldEarned / minutes);
}

/** Damage taken per second over the recent window; 0 when nothing landed. */
export function damagePerSecond(state: SessionState, now: number): number {
  let total = 0;
  for (const tick of state.recentDamage) {
    if (now - tick.at <= DAMAGE_WINDOW_MS) total += tick.amount;
  }
  if (total <= 0) return 0;
  return Math.round((total / (DAMAGE_WINDOW_MS / 1000)) * 10) / 10;
}

/** Milliseconds survived in the current life, or the finished life's length. */
export function lifeDurationMs(state: SessionState, now: number): number {
  if (state.alive && state.lifeStartedAt !== null) {
    return Math.max(0, now - state.lifeStartedAt);
  }
  return state.lastLife?.survivedMs ?? 0;
}
