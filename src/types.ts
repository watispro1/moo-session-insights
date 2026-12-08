/**
 * Shared types for Session Insights.
 *
 * The wire protocol decoded here was read from the client the sandbox actually
 * serves (https://sandbox.moomodding.io/assets/bundle.js, module
 * ./src/js/libs/io-client.js and ./src/js/data/player.js on 2026-12-08):
 * every server frame is msgpack encoded and shaped as
 *   [type: string, args: unknown[]]
 */

export type ResourceKey = "food" | "wood" | "stone" | "gold";

export type FeedKind = "damage-taken" | "damage-dealt" | "heal";

export interface FeedEntry {
  readonly id: number;
  readonly kind: FeedKind;
  readonly amount: number;
  readonly at: number;
}

export interface LastHit {
  readonly amount: number;
  readonly at: number;
  readonly healthAfter: number | null;
}

/** One damage event, kept briefly for the damage-per-second readout. */
export interface DamageTick {
  readonly at: number;
  readonly amount: number;
}

export interface LifeSummary {
  readonly startedAt: number;
  readonly endedAt: number;
  readonly survivedMs: number;
  readonly kills: number;
  readonly goldEarned: number;
  readonly age: number | null;
  readonly food: number | null;
  readonly wood: number | null;
  readonly stone: number | null;
}

export interface SessionTotals {
  readonly lives: number;
  readonly kills: number;
  readonly deaths: number;
  readonly bestStreak: number;
  /** Gold (the game calls it points) gained across the whole session. */
  readonly goldEarned: number;
}

export interface SessionState {
  readonly sessionStartedAt: number;
  readonly socketId: number | null;
  readonly selfSid: number | null;
  readonly name: string | null;
  readonly alive: boolean;
  readonly health: number | null;
  readonly maxHealth: number | null;
  readonly food: number | null;
  readonly wood: number | null;
  readonly stone: number | null;
  readonly gold: number | null;
  readonly age: number | null;
  readonly kills: number;
  readonly deaths: number;
  readonly streak: number;
  readonly lifeStartedAt: number | null;
  readonly lifeKills: number;
  /** Gold gained during the current (or last) life. */
  readonly lifeGoldEarned: number;
  readonly lastHit: LastHit | null;
  /** Damage taken inside the recent window, for the damage-per-second readout. */
  readonly recentDamage: readonly DamageTick[];
  readonly feed: readonly FeedEntry[];
  readonly nextFeedId: number;
  readonly lastLife: LifeSummary | null;
  readonly summaryAt: number | null;
  readonly respawnRequestedAt: number | null;
  readonly totals: SessionTotals;
  /** Newest-first summaries of finished lives, bounded and stored with the session. */
  readonly history: readonly LifeSummary[];
}
