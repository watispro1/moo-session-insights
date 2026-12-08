import { test } from "node:test";
import assert from "node:assert/strict";
import { encode } from "@msgpack/msgpack";
import { createFrameDecoder } from "../src/decoder";
import { toSessionEvent } from "../src/packets";
import {
  createInitialState,
  damagePerSecond,
  FEED_LIMIT,
  goldPerMinute,
  HISTORY_LIMIT,
  lifeDurationMs,
  reduce,
  resetSessionTotals,
} from "../src/state";
import type { SessionState } from "../src/types";

const decoder = createFrameDecoder();

interface Harness {
  state: SessionState;
  at: number;
  receive(type: string, args: unknown[]): SessionState;
  send(type: string, args: unknown[]): SessionState;
}

/** Drive the real decode -> packet -> reducer path with encoded wire frames. */
function harness(startAt = 1_000): Harness {
  const h: Harness = {
    state: createInitialState(startAt),
    at: startAt,
    receive(type, args) {
      h.at += 500;
      const result = decoder.decode(encode([type, args]));
      assert.equal(result.ok, true, `frame ${type} should decode`);
      if (!result.ok) return h.state;
      const event = toSessionEvent(result.frame, "in");
      assert.notEqual(event, null, `frame ${type} should map to an event`);
      if (event) h.state = reduce(h.state, event, h.at);
      return h.state;
    },
    send(type, args) {
      const result = decoder.decode(encode([type, args]));
      assert.equal(result.ok, true);
      if (!result.ok) return h.state;
      const event = toSessionEvent(result.frame, "out");
      if (event) h.state = reduce(h.state, event, h.at);
      return h.state;
    },
  };
  return h;
}

function lastHitAmount(state: SessionState): number | null {
  return state.lastHit === null ? null : state.lastHit.amount;
}

function spawnAndPlay(h: Harness): void {
  h.receive("io-init", [42]);
  h.receive("1", [7]);
  h.receive("2", [[42, 7, "AJ", 100.5, 200.25, 1.234, 100, 100, 45, 3], true]);
  h.receive("9", ["food", 100, 1]);
  h.receive("9", ["wood", 40, 1]);
  h.receive("9", ["stone", 12, 1]);
  h.receive("9", ["points", 0, 1]);
}

test("a full life is tracked from real wire frames", () => {
  const h = harness(10_000);
  spawnAndPlay(h);

  assert.equal(h.state.selfSid, 7);
  assert.equal(h.state.socketId, 42);
  assert.equal(h.state.name, "AJ");
  assert.equal(h.state.alive, true);
  assert.equal(h.state.health, 100);
  assert.equal(h.state.maxHealth, 100);
  assert.equal(h.state.food, 100);
  assert.equal(h.state.wood, 40);
  assert.equal(h.state.stone, 12);
  assert.equal(h.state.gold, 0);

  h.receive("h", [7, 75]);
  assert.equal(h.state.health, 75);
  assert.deepEqual(
    { amount: h.state.lastHit?.amount, healthAfter: h.state.lastHit?.healthAfter },
    { amount: 25, healthAfter: 75 },
  );

  h.receive("t", [100, 200, 30, 1]);
  h.receive("h", [7, 85]);
  h.receive("9", ["points", 60, 1]);
  h.receive("9", ["kills", 1, 1]);
  h.receive("15", [120, 300, 2]);

  assert.equal(h.state.kills, 1);
  assert.equal(h.state.streak, 1);
  assert.equal(h.state.lifeKills, 1);
  assert.equal(h.state.gold, 60);
  assert.equal(h.state.lifeGoldEarned, 60);
  assert.equal(h.state.age, 2);

  assert.equal(h.state.feed.length, 3);
  assert.deepEqual(
    h.state.feed.map((entry) => [entry.kind, entry.amount]),
    [
      ["heal", 10],
      ["damage-dealt", 30],
      ["damage-taken", 25],
    ],
  );

  h.receive("11", []);
  assert.equal(h.state.alive, false);
  assert.equal(h.state.deaths, 1);
  assert.equal(h.state.streak, 0);
  assert.equal(h.state.lastLife?.kills, 1);
  assert.equal(h.state.lastLife?.goldEarned, 60);
  assert.equal(h.state.lastLife?.age, 2);
  assert.ok((h.state.lastLife?.survivedMs ?? 0) > 0);

  // A duplicate death frame must not count twice.
  h.receive("11", []);
  assert.equal(h.state.deaths, 1);
});

test("the feed stays bounded and newest first", () => {
  const h = harness();
  spawnAndPlay(h);
  for (let i = 1; i <= 12; i += 1) h.receive("t", [0, 0, i, 1]);

  assert.equal(h.state.feed.length, FEED_LIMIT);
  assert.equal(h.state.feed[0]?.kind, "damage-dealt");
  assert.deepEqual(
    h.state.feed.map((entry) => entry.amount),
    [12, 11, 10, 9, 8],
  );
  const ids = h.state.feed.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("respawning resets life data but keeps session totals and best streak", () => {
  const h = harness();
  spawnAndPlay(h);
  h.receive("9", ["kills", 2, 1]);
  h.receive("11", []);
  const beforeRespawn = h.state;

  h.at += 2_000;
  h.receive("1", [8]);

  assert.equal(h.state.alive, true);
  assert.equal(h.state.kills, 2);
  assert.equal(h.state.deaths, 1);
  assert.equal(h.state.lifeKills, 0);
  assert.equal(h.state.streak, 0);
  assert.equal(h.state.totals.bestStreak, 2);
  assert.equal(h.state.totals.kills, 2);
  assert.equal(h.state.totals.deaths, 1);
  assert.equal(h.state.totals.lives, 2);
  assert.equal(h.state.feed.length, 0);
  assert.equal(h.state.deaths, 1);
  assert.equal(h.state.lastHit, null);
  assert.equal(h.state.health, null);
  assert.equal(h.state.summaryAt, null);
  assert.notEqual(h.state.lastLife, null);
  assert.notEqual(beforeRespawn, h.state);
});

test("the two spawn announcements of one respawn count as one life", () => {
  const h = harness();
  h.at = 5_000;
  h.receive("1", [7]);
  h.at = 5_200;
  h.receive("2", [[42, 7, "AJ", 10, 20, 0, 100, 100, 45, 0], true]);
  assert.equal(h.state.totals.lives, 1);
});

test("health for other players and unknown self ids is ignored", () => {
  const h = harness();
  h.receive("h", [99, 50]);
  assert.equal(h.state.health, null);
  spawnAndPlay(h);
  const before = h.state;
  h.receive("h", [99, 20]);
  assert.equal(h.state.health, before.health);
  assert.equal(h.state.lastHit, null);
  assert.equal(h.state.feed.length, 0);
});

test("a health drop before the self player id is known does not fabricate a hit", () => {
  const h = harness();
  h.receive("1", [7]);
  assert.equal(h.state.selfSid, 7);
  h.receive("h", [7, 100]);
  assert.equal(lastHitAmount(h.state), null);
  h.receive("h", [7, 90]);
  assert.equal(lastHitAmount(h.state), 10);
});

test("gold per minute and life duration use the injected clock", () => {
  const h = harness(0);
  h.receive("1", [7]);
  assert.equal(h.state.lifeStartedAt, 500);
  h.at = 500 + 120_000;
  h.receive("9", ["points", 120, 1]);
  assert.equal(goldPerMinute(h.state, h.at), 60);
  // receive() stamps the frame at h.at (121000): 120.5s of life, rounded.
  assert.equal(Math.round(lifeDurationMs(h.state, h.at) / 1000), 121);
  assert.equal(goldPerMinute(h.state, 500), null);
});

test("a points reset does not count negative gold", () => {
  const h = harness();
  spawnAndPlay(h);
  h.receive("9", ["points", 100, 1]);
  h.receive("9", ["points", 10, 1]);
  assert.equal(h.state.lifeGoldEarned, 100);
  assert.equal(h.state.gold, 10);
});

test("a kill counter reset is not counted as a kill", () => {
  const h = harness();
  spawnAndPlay(h);
  h.receive("9", ["kills", 3, 1]);
  h.receive("9", ["kills", 0, 1]);
  assert.equal(h.state.kills, 0);
  assert.equal(h.state.totals.kills, 3);
  assert.equal(h.state.totals.bestStreak, 3);
});

test("heals while dead do not fill the feed", () => {
  const h = harness();
  spawnAndPlay(h);
  h.receive("11", []);
  h.receive("h", [7, 100]);
  assert.equal(h.state.health, 100);
  assert.equal(h.state.feed.length, 0);
});

test("position, chat, item and age-only frames do not disturb the session", () => {
  const h = harness();
  spawnAndPlay(h);
  const before = h.state;
  h.receive("33", [7, 1, 2, 0.5, -1, 0, 0, null, 0, 0, 0, 0, 0]);
  h.receive("ch", [7, "gg"]);
  h.receive("14", [0, 2]);
  h.receive("15", [12]);
  h.receive("pp", []);
  h.receive("9", ["unknownKey", 5, 1]);
  assert.deepEqual(h.state, before);
});

test("outbound spawn requests are recorded (send tee)", () => {
  const h = harness();
  spawnAndPlay(h);
  h.send("M", []);
  assert.equal(h.state.respawnRequestedAt, h.at);
  h.send("F", [1, 2]);
  assert.equal(h.state.respawnRequestedAt, h.at);
});

test("the reducer never mutates frozen state and survives odd values", () => {
  const h = harness();
  spawnAndPlay(h);
  const snapshot = JSON.parse(JSON.stringify(h.state)) as SessionState;
  Object.freeze(h.state);

  const events = [
    { kind: "health", sid: 7, value: 10 },
    { kind: "resource", key: "food", value: 5 },
    { kind: "kills", value: 4 },
    { kind: "age", age: 3 },
    { kind: "death" },
  ] as const;

  for (const event of events) {
    assert.doesNotThrow(() => reduce(h.state, event, h.at));
  }
  assert.deepEqual(h.state, snapshot);
});

test("malformed wire payloads map to ignored events", () => {
  const cases: Array<[string, unknown[]]> = [
    ["9", ["food"]],
    ["9", [42, 10]],
    ["h", ["x", 10]],
    ["t", [0, 0, "lots", 1]],
    ["1", []],
    ["2", []],
    ["2", [42, 7, "AJ", 10, 20, 0, 100, 100, 45, 0]],
    ["io-init", []],
    ["15", []],
  ];
  for (const [type, args] of cases) {
    const result = decoder.decode(encode([type, args]));
    assert.equal(result.ok, true);
    if (!result.ok) continue;
    const event = toSessionEvent(result.frame, "in");
    assert.equal(event?.kind, "ignored", `${type} with ${JSON.stringify(args)} should be ignored`);
  }
});

test("a restored session seeds totals but not the current life", () => {
  const restored = { lives: 3, kills: 7, deaths: 2, bestStreak: 4, goldEarned: 500 };
  const state = createInitialState(1_000, restored);
  assert.deepEqual(state.totals, restored);
  assert.notEqual(state.totals, restored);
  assert.equal(state.kills, 0);
  assert.equal(state.deaths, 0);
  assert.equal(state.streak, 0);
  assert.equal(state.lifeStartedAt, null);
  assert.equal(state.lastLife, null);
});

test("a restored session keeps accumulating across a new life", () => {
  const h = harness();
  h.state = createInitialState(1_000, { lives: 2, kills: 5, deaths: 1, bestStreak: 3, goldEarned: 200 });
  spawnAndPlay(h);
  h.receive("9", ["kills", 1, 1]);
  h.receive("9", ["points", 40, 1]);
  h.receive("11", []);
  assert.equal(h.state.totals.kills, 6);
  assert.equal(h.state.totals.deaths, 2);
  assert.equal(h.state.totals.lives, 3);
  assert.equal(h.state.totals.goldEarned, 240);
  // The restored best streak is higher than anything this life produced.
  assert.equal(h.state.totals.bestStreak, 3);
});

test("damage per second only counts the recent window", () => {
  const h = harness();
  spawnAndPlay(h);
  assert.equal(damagePerSecond(h.state, h.at), 0);

  h.receive("h", [7, 80]);
  h.receive("h", [7, 50]);
  assert.equal(damagePerSecond(h.state, h.at), 5);
  assert.equal(damagePerSecond(h.state, h.at + 11_000), 0);

  // Healing does not count as damage.
  assert.equal(h.state.recentDamage.length, 2);
  h.receive("h", [7, 60]);
  assert.equal(damagePerSecond(h.state, h.at), 5);
});

test("finished lives are kept newest first and bounded", () => {
  const h = harness();
  spawnAndPlay(h);
  for (let i = 0; i < 12; i += 1) {
    h.receive("11", []);
    h.at += 2_000;
    h.receive("1", [7]);
  }
  assert.equal(h.state.history.length, HISTORY_LIMIT);
  const ends = h.state.history.map((entry) => entry.endedAt);
  for (let i = 1; i < ends.length; i += 1) assert.ok(ends[i - 1]! > ends[i]!);
  // Restarting a life does not disturb the stored history.
  assert.ok(h.state.history.length > 0);
  // spawnAndPlay already started the first life, so 12 more makes 13.
  assert.equal(h.state.totals.lives, 13);
});

test("resetting the session clears totals and history, not the life", () => {
  const h = harness();
  spawnAndPlay(h);
  h.receive("9", ["kills", 2, 1]);
  h.receive("11", []);
  h.at += 2_000;
  h.receive("1", [8]);
  h.receive("9", ["kills", 1, 1]);
  const before = h.state;

  h.state = resetSessionTotals(h.state);

  assert.deepEqual(h.state.totals, { lives: 0, kills: 0, deaths: 0, bestStreak: 0, goldEarned: 0 });
  assert.deepEqual(h.state.history, []);
  assert.equal(h.state.alive, before.alive);
  assert.equal(h.state.kills, before.kills);
  assert.equal(h.state.lifeStartedAt, before.lifeStartedAt);
  assert.equal(h.state.streak, before.streak);
  assert.notEqual(h.state, before);
});
