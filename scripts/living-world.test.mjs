import assert from "node:assert/strict";
import { test } from "node:test";
import {
  advanceClock, applyShift, diffValues, initClock, isClockVisible, isSafeId,
  snapshotValues, stageOf,
} from "../plugins/factions/clock.ts";
import {
  buildGraph, distancesFrom, hasPendingConditions, isSafeRumorId,
  reachedAtPlace, syncRumors,
} from "../plugins/rumors/spread.ts";

const makeClock = (overrides = {}) => ({
  id: "lockdown",
  faction: "Mistport Council",
  title: "Tide-Seal Lockdown",
  place: "clocktower",
  max: 3,
  start: 0,
  cadence: 2,
  visibility: "public",
  milestones: [
    { id: "m1", at: 1, label: "Patrols", summary: "Patrols out." },
    { id: "m2", at: 2, label: "Cordon", summary: "Cordon set." },
    { id: "m3", at: 3, label: "Sealed", summary: "Gate sealed." },
  ],
  ...overrides,
});

const linearGraph = buildGraph([
  { id: "a", neighbors: ["b"] },
  { id: "b", neighbors: ["c"] },
  { id: "c", neighbors: ["d"] },
  { id: "d", neighbors: [] },
]);

test("faction clock advances deterministically across single ticks and jumps, and respects seeding and visibility", () => {
  assert.equal(isSafeId("council-lockdown"), true);
  assert.equal(isSafeId("__proto__"), false);
  assert.equal(isSafeId("constructor"), false);
  assert.equal(isSafeId("bad.id"), false);

  const def = makeClock();
  let stepped = initClock(def, 0);
  const crossedStep = [];
  for (let t = 1; t <= 6; t++) {
    const res = advanceClock(def, stepped, t);
    stepped = res.next;
    crossedStep.push(...res.crossed.map((m) => m.id));
  }

  // Seeding at before=0 and jumping straight to 6 matches stepping 1-by-1 without duplicate milestones.
  const jumped = advanceClock(def, initClock(def, 0), 6);
  assert.deepEqual(stepped, jumped.next);
  assert.deepEqual(crossedStep, ["m1", "m2", "m3"]);
  assert.deepEqual(jumped.crossed.map((m) => m.id), ["m1", "m2", "m3"]);
  assert.equal(stageOf(def, jumped.next), "m3");
  assert.equal(advanceClock(def, jumped.next, 10).changed, false);

  // Mid-game seed at elapsed=4 only ticks once when advancing to 6 (never back-ticks 0..4).
  const midgame = advanceClock(def, initClock(def, 4), 6);
  assert.equal(midgame.next.progress, 1);
  assert.deepEqual(midgame.crossed.map((m) => m.id), ["m1"]);

  // Local clocks stay hidden away from their anchor place while active, and become visible on-site or once done.
  const localDef = makeClock({ visibility: "local" });
  const activeLocal = initClock(localDef, 0);
  assert.equal(isClockVisible(localDef, activeLocal, "mid-harbor"), false);
  assert.equal(isClockVisible(localDef, activeLocal, "clocktower"), true);
  assert.equal(isClockVisible(localDef, { ...activeLocal, status: "completed" }, "mid-harbor"), true);
});

test("faction shift delays, foils, clears watches, and emits exact value diffs", () => {
  const def = makeClock({ cadence: 1 });
  const atTwo = { ...advanceClock(def, initClock(def, 0), 2).next, watchId: "faction-lockdown" };
  const beforeVals = snapshotValues([def], { lockdown: atTwo }, 2);
  assert.deepEqual(beforeVals, {
    "faction.lockdown": 2,
    "faction.lockdown.stage": "m2",
    "faction.lockdown.status": "active",
  });

  const delayed = applyShift(def, atTwo, -1, false, 2);
  assert.equal(delayed.next.progress, 1);
  assert.equal(delayed.next.nextTick, 3);
  assert.equal(delayed.clearedWatchId, undefined);

  const foiled = applyShift(def, atTwo, 0, true, 2);
  assert.equal(foiled.next.status, "foiled");
  assert.equal(stageOf(def, foiled.next), "foiled");
  assert.equal(foiled.clearedWatchId, "faction-lockdown");
  assert.equal(foiled.next.watchId, undefined);

  const afterVals = snapshotValues([def], { lockdown: foiled.next }, 2);
  assert.deepEqual(diffValues(beforeVals, afterVals), [
    { id: "faction.lockdown.stage", before: "m2", now: "foiled" },
    { id: "faction.lockdown.status", before: "active", now: "foiled" },
  ]);
  assert.equal(advanceClock(def, foiled.next, 20).changed, false);
});

test("rumors propagate via single outward BFS, skip idle value reads, distort at hop 2, halt on quash, and expire", () => {
  assert.equal(isSafeRumorId("fourth-bell"), true);
  assert.equal(isSafeRumorId("prototype"), false);

  const distFromC = distancesFrom(linearGraph, "c", 2);
  assert.deepEqual([...distFromC.entries()], [["c", 0], ["b", 1], ["d", 1], ["a", 2]]);

  const defs = [
    {
      id: "r1",
      source: "a",
      reporter: "Dockhands",
      text: "Exact report",
      distorted: "Wild street rumor",
      startAt: 1,
      if: {},
      maxHops: 2,
      ttl: 4,
    },
    {
      id: "r2",
      source: "c",
      reporter: "Clerks",
      text: "Council acted",
      if: { "faction.lockdown.stage": ["m2"] },
      maxHops: 1,
      ttl: 3,
    },
  ];

  // r2 has pending conditions until triggered; once triggered, hasPendingConditions is false so no values@1 read is needed.
  assert.equal(hasPendingConditions(defs, {}, 0), true);
  assert.equal(hasPendingConditions([defs[0]], {}, 1), false);

  let state = syncRumors(defs, {}, 0, () => false).nextRecords;
  assert.deepEqual(state, {});
  assert.deepEqual(reachedAtPlace(defs, linearGraph, state, "a", 0), []);

  state = syncRumors(defs, state, 1, () => false).nextRecords;
  assert.equal(reachedAtPlace(defs, linearGraph, state, "a", 1).length, 1);
  assert.equal(reachedAtPlace(defs, linearGraph, state, "b", 1).length, 0);

  const jumped = syncRumors(defs, {}, 3, (condition) => condition["faction.lockdown.stage"]?.includes("m2")).nextRecords;
  assert.equal(hasPendingConditions(defs, jumped, 3), false);
  const atC = reachedAtPlace(defs, linearGraph, jumped, "c", 3);
  assert.deepEqual(atC.map((x) => x.def.id), ["r2", "r1"]);
  assert.equal(atC.find((x) => x.def.id === "r1").text, "Wild street rumor");
  assert.equal(reachedAtPlace(defs, linearGraph, jumped, "d", 3).length, 0);

  // Quashing r1 at elapsed=2 freezes its spread at radius 1 (reaches b, never reaches c).
  const quashed = { r1: { startedAt: 1, quashedAt: 2, quashedPlaces: ["b"] } };
  assert.equal(reachedAtPlace(defs, linearGraph, quashed, "b", 3)[0].disputed, true);
  assert.equal(reachedAtPlace(defs, linearGraph, quashed, "c", 3).length, 0);

  // Past ttl (startedAt 1 + ttl 4 = 5), r1 expires and never re-activates.
  assert.equal(reachedAtPlace(defs, linearGraph, jumped, "a", 5).length, 0);
  assert.equal(syncRumors(defs, jumped, 5, (condition) => condition["faction.lockdown.stage"]?.includes("m2")).changed, false);
});
