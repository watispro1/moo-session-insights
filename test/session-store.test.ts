import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SESSION_KEY,
  SESSION_MAX_AGE_MS,
  emptyTotals,
  loadSession,
  saveSession,
} from "../src/session-store";
import { HISTORY_LIMIT } from "../src/state";
import type { SessionTotals } from "../src/types";

/** A localStorage stand-in that records what was written. */
function memoryStorage(initial: Record<string, string> = {}): {
  data: Map<string, string>;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const totals: SessionTotals = { lives: 4, kills: 11, deaths: 3, bestStreak: 5, goldEarned: 940 };

test("a saved session round-trips its counters", () => {
  const storage = memoryStorage();
  saveSession(storage, { totals, history: [] }, 1_000);
  const stored = loadSession(storage, 5_000);
  assert.deepEqual(stored?.totals, totals);
  assert.equal(stored?.savedAt, 1_000);
  assert.equal(typeof storage.data.get(SESSION_KEY), "string");
});

test("a session older than the retention window is ignored", () => {
  const storage = memoryStorage();
  saveSession(storage, { totals, history: [] }, 10_000);
  assert.notEqual(loadSession(storage, 10_000 + SESSION_MAX_AGE_MS), null);
  assert.equal(loadSession(storage, 10_000 + SESSION_MAX_AGE_MS + 1), null);
});

test("missing, corrupt and wrongly shaped records are ignored", () => {
  const cases = [
    null,
    "not json",
    "[]",
    JSON.stringify({ totals }),
    JSON.stringify({ savedAt: 5, totals: 4 }),
    JSON.stringify({ savedAt: "5", totals }),
    JSON.stringify({ savedAt: Number.NaN, totals }),
  ];
  for (const raw of cases) {
    const storage = memoryStorage(raw === null ? {} : { [SESSION_KEY]: raw });
    assert.equal(loadSession(storage, 10_000), null, `raw ${String(raw)} should be ignored`);
  }
});

test("counters are sanitised rather than trusted", () => {
  const storage = memoryStorage({
    [SESSION_KEY]: JSON.stringify({
      savedAt: 1_000,
      totals: { lives: -2, kills: 3.9, deaths: "4", bestStreak: Infinity, goldEarned: 12 },
    }),
  });
  assert.deepEqual(loadSession(storage, 2_000)?.totals, {
    lives: 0,
    kills: 3,
    deaths: 0,
    bestStreak: 0,
    goldEarned: 12,
  });
});

test("storage failures never throw", () => {
  const hostile = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("quota");
    },
  };
  assert.doesNotThrow(() => loadSession(hostile, 1));
  assert.equal(loadSession(hostile, 1), null);
  assert.doesNotThrow(() => saveSession(hostile, { totals, history: [] }, 1));
  assert.doesNotThrow(() => saveSession(null, { totals, history: [] }, 1));
  assert.equal(loadSession(null, 1), null);
});

test("empty totals are all zero", () => {
  assert.deepEqual(emptyTotals(), { lives: 0, kills: 0, deaths: 0, bestStreak: 0, goldEarned: 0 });
});

test("life history round-trips newest first and bounded", () => {
  const storage = memoryStorage();
  const history = Array.from({ length: 12 }, (_, i) => ({
    startedAt: i * 1_000,
    endedAt: i * 1_000 + 500,
    survivedMs: 500,
    kills: i,
    goldEarned: i * 10,
    age: i,
    food: 10,
    wood: null,
    stone: null,
  }));
  saveSession(storage, { totals, history }, 1_000);

  const loaded = loadSession(storage, 5_000);
  assert.equal(loaded?.history.length, HISTORY_LIMIT);
  assert.equal(loaded?.history[0]?.endedAt, 11_500);
  assert.equal(loaded?.history[HISTORY_LIMIT - 1]?.endedAt, 2_500);
  assert.equal(loaded?.history[0]?.wood, null);
  assert.equal(loaded?.totals.kills, totals.kills);
});

test("a record without a usable history still loads", () => {
  const withoutHistory = memoryStorage({ [SESSION_KEY]: JSON.stringify({ savedAt: 1_000, totals }) });
  assert.deepEqual(loadSession(withoutHistory, 2_000)?.history, []);

  const junk = memoryStorage({
    [SESSION_KEY]: JSON.stringify({
      savedAt: 1_000,
      totals,
      history: [null, 3, {}, { startedAt: "x" }, { startedAt: 1, endedAt: 2, survivedMs: 1, kills: 1, goldEarned: 2 }],
    }),
  });
  const loaded = loadSession(junk, 2_000);
  assert.equal(loaded?.history.length, 1);
  assert.equal(loaded?.history[0]?.age, null);
  assert.equal(loaded?.history[0]?.kills, 1);
});
