import assert from "node:assert/strict";
import test from "node:test";
import { plan } from "../examples/field-workshop/plan.ts";
import { status } from "../examples/courier-board/status.ts";
import { swapPlan } from "../examples/loadout-rack/swap.ts";
import { advance, distance } from "../examples/shift-bell/schedule.ts";

test("crafting combines duplicate ingredient ids before checking stock, reservations and the batch cap", () => {
  const part = { id: "wire", name: "Wire", count: 2 };
  const bag = [{ ...part, count: 12, equipped: false }];
  const floors = [{ id: part.id, count: 1 }, { id: part.id, count: 4 }];
  const offer = plan([part, part], bag, floors, 10);
  assert.deepEqual(offer, { lines: [{ ...part, count: 4, free: 8, held: 12 }], max: 2 });
  assert.equal(plan([part], bag, [], 3).max, 3);
  assert.equal(plan([part], [{ ...bag[0], equipped: true }], [], 10).max, 0);
  assert.equal(plan([part], [], floors, 10).max, 0);
  assert.equal(plan([], bag, [], 10).max, 0);
});

test("delivery checks prerequisites, destination, person, stock and inclusive deadline", () => {
  const j = { id: "ink", after: "clay", place: "press", person: "tor", item: "type", count: 2, deadline: 2 };
  const state = { accepted: ["ink"], done: ["clay"], elapsed: 2 };
  const scene = { place: "press", present: [{ id: "tor" }] };
  const cargo = { id: "type", count: 2, equipped: false };
  assert.equal(status(j, state, scene, [cargo]), "ready");
  assert.equal(status(j, { ...state, done: [] }, scene, [cargo]), "hidden");
  assert.equal(status(j, { ...state, accepted: [] }, scene, [cargo]), "open");
  assert.equal(status(j, state, { ...scene, place: "mill" }, [cargo]), "away");
  assert.equal(status(j, state, { ...scene, present: [] }, [cargo]), "absent");
  assert.equal(status(j, state, scene, [{ ...cargo, count: 1 }]), "short");
  assert.equal(status(j, state, scene, [{ ...cargo, equipped: true }]), "worn");
  assert.equal(status(j, { ...state, elapsed: 3 }, scene, [cargo]), "late");
  assert.equal(status(j, { ...state, done: ["ink"], elapsed: 3 }, scene, []), "done");
});

test("switching gear restores empty slots and never accepts a different item with a reused id", () => {
  const mask = { id: "mask", slot: "face", name: "Mask" };
  const foil = { id: "foil", slot: "hand", name: "Foil" };
  const worn = { ...foil, equipped: true };
  const available = { ...mask, equipped: false };
  assert.deepEqual(swapPlan([worn, available], [mask]), {
    missing: [], takeOff: [worn], putOn: [mask], active: false,
  });
  assert.ok(swapPlan([worn, available], [foil]).active);
  assert.deepEqual(swapPlan([{ ...available, name: "Veil" }], [mask]).missing, [mask]);
  assert.deepEqual(swapPlan([{ ...available, slot: "head" }], [mask]).missing, [mask]);
});

test("a clock jump groups missed bells, preserves cadence and removes one-offs", () => {
  const daily = { id: "a", label: "Feed", due: 2, interval: 3 };
  const single = { id: "b", label: "Depart", due: 8, interval: 0 };
  const future = { id: "c", label: "Arrive", due: 12, interval: 0 };
  const result = advance([daily, single, future], 9);
  assert.deepEqual(result.ring, [{ label: "Feed", times: 3 }, { label: "Depart", times: 1 }]);
  assert.deepEqual(result.pending, [{ ...daily, due: 11 }, future]);
  assert.deepEqual(advance(result.pending, 9).ring, []);
  const parts = ["dawn", "noon", "dusk"];
  assert.equal(distance(parts, "dusk", "noon"), 2);
  assert.equal(distance(parts, "dawn", "dawn"), 3);
  assert.equal(distance(parts, "dawn", "unknown"), 0);
});
