import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LOW_HP_PCT,
  healHint,
  kdText,
  lifeLine,
  sessionExportJson,
} from "../src/ui-support";
import { createInitialState, reduce } from "../src/state";
import type { SessionTotals } from "../src/types";

const noTotals: SessionTotals = { lives: 0, kills: 0, deaths: 0, bestStreak: 0, goldEarned: 0 };

test("the heal hint appears only while alive and low", () => {
  const low = { alive: true, health: 20, maxHealth: 100, food: 30 };
  assert.equal(healHint(low), "low hp - eat now (E)");
  assert.equal(healHint({ ...low, health: LOW_HP_PCT }), "low hp - eat now (E)");
  assert.equal(healHint({ ...low, health: LOW_HP_PCT + 1 }), null);
  assert.equal(healHint({ ...low, alive: false }), null);
  assert.equal(healHint({ ...low, health: null }), null);
  assert.equal(healHint({ ...low, maxHealth: null, health: 20 }), "low hp - eat now (E)");
  assert.equal(healHint({ ...low, health: 0, food: 0 }), "low hp - no food");
  assert.equal(healHint({ ...low, food: null }), "low hp - no food");
});

test("k/d text is one decimal and readable without deaths", () => {
  assert.equal(kdText(noTotals), "0.0");
  assert.equal(kdText({ ...noTotals, kills: 8, deaths: 2 }), "4.0");
  assert.equal(kdText({ ...noTotals, kills: 3, deaths: 4 }), "0.8");
  assert.equal(kdText({ ...noTotals, kills: 5, deaths: 0 }), "5.0");
});

test("a life line shows duration, kills and gold", () => {
  const summary = {
    startedAt: 0,
    endedAt: 150_000,
    survivedMs: 150_000,
    kills: 1,
    goldEarned: 120,
    age: 2,
    food: 10,
    wood: null,
    stone: null,
  };
  assert.equal(lifeLine(summary), "2m 30s  1 kill  120g");
  assert.match(lifeLine({ ...summary, kills: 4 }), /4 kills/);
});

test("the session export is valid JSON carrying totals and history", () => {
  let state = createInitialState(1_000);
  state = reduce(state, { kind: "spawn", sid: 7 }, 2_000);
  state = reduce(state, { kind: "death" }, 5_000);
  const parsed = JSON.parse(sessionExportJson(state, 9_000)) as {
    mod: string;
    exportedAt: number;
    sessionStartedAt: number;
    totals: { deaths: number; lives: number };
    history: Array<{ survivedMs: number }>;
  };
  assert.equal(parsed.mod, "session-insights");
  assert.equal(parsed.exportedAt, 9_000);
  assert.equal(parsed.sessionStartedAt, 1_000);
  assert.equal(parsed.totals.deaths, 1);
  assert.equal(parsed.totals.lives, 1);
  assert.equal(parsed.history.length, 1);
});
