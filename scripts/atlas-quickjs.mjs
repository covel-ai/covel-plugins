#!/usr/bin/env node
// Host-side test runner. Only the plugin modules and translations enter the sandbox.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

assert.ok(process.env.COVEL_DIR, "Set COVEL_DIR to a Covel checkout with dependencies installed");
const covel = (file) => import(pathToFileURL(resolve(process.env.COVEL_DIR, file)));
const { createKernel, definePlugin, kernel, main } = await covel("kernel/index.ts");
const { loadPlugins, snapshot } = await covel("cli/plugins.ts");
const { sandbox } = await covel("cli/sandbox.ts");
const { readTexts } = await covel("cli/texts.ts");
const { modelDemo } = await covel("plugins/model-demo/index.ts");
const { storageMemory } = await covel("plugins/storage-memory/index.ts");

const atlasDir = resolve(import.meta.dirname, "../plugins/atlas");
const { files, digest } = snapshot(atlasDir);
const words = readTexts(resolve(atlasDir, "texts"), files);
const atlas = await sandbox("covel.atlas", digest, files, words);
const { plugins, texts } = await loadPlugins();
const silent = definePlugin({ id: "test.silent" }).provide(main, { respond: async () => null, takeOver: async () => null });
const calls = [];
const host = createKernel({
  plugins: [storageMemory(), modelDemo((req) => calls.push(req)), ...plugins, atlas, silent],
  texts: { ...texts, [atlas.id]: words },
});
const outbound = { from: "yard", to: "pier", parts: 3 };
const settings = {
  "official.narrator": { openings: [{ id: "start", text: "At the yard." }] },
  "official.scene": { places: [{ id: "yard", name: "Yard" }, { id: "pier", name: "Pier" }] },
  "official.time": { clock: { parts: ["Dawn", "Noon", "Dusk", "Night"] } },
  "official.items": { start: [{ id: "pass", name: "Pass" }] },
  "official.plot": { points: [{
    id: "boat", quest: "Departure", goal: "Reach the pier by shift 3", if: { place: ["pier"] },
    deadline: { if: { elapsed: { min: 4 } } },
  }] },
  "covel.atlas": { routes: [
    { ...outbound, id: "bridge", name: "Pier by bridge", needsItem: "pass", openParts: ["Dawn"], if: { elapsed: { max: 0 }, part: ["Dawn"] } },
    { ...outbound, id: "ferry", name: "Pier by ferry", parts: 4 },
    { ...outbound, id: "key", needsItem: "key" },
    { ...outbound, id: "tide", openParts: ["Dusk"] },
    { ...outbound, id: "wait", if: { elapsed: { min: 1 } } },
    { from: "pier", to: "yard", id: "road", parts: 1, hazard: "A wolf bars the gate." },
  ] },
};

test("QuickJS travel settles deadlines before arrival and only narrates the encounter", async () => {
  const game = await host.create({ id: "travel", main: "official.narrator", plugins: Object.keys(settings), settings });
  assert.ok((await game.resume()).ok);
  const call = async (name, input = null) => {
    const result = await game.call(name, input);
    assert.ok(result.ok, JSON.stringify(result));
    return result.value;
  };
  const views = async () => (await game.views()).filter((v) => v.plugin === atlas.id).map((v) => game.render(v));
  const location = async () => [(await call("scene@1/current")).place, (await call("time@1/now")).elapsed];
  const status = async () => (await call("plot@1/search", {}))[0].status;
  const [card, choices] = await views();
  assert.equal(choices.layout, undefined);
  assert.deepEqual(card.rows.slice(2).map((row) => row.value), ["Requires item key", "Departs only at Dusk", "World condition not met"]);
  assert.deepEqual(choices.options.map((o) => o.label), ["Pier by bridge (3 shifts)", "Pier by ferry (4 shifts)"]);
  for (const id of ["key", "tide", "wait"]) {
    assert.partialDeepStrictEqual(await game.call("atlas@1/travel", { id, at: 0 }), { ok: false, error: { code: "not_allowed" } });
  }
  assert.deepEqual(await location(), ["yard", 0]);
  await call("items@1/drop", { id: "pass" });
  assert.partialDeepStrictEqual(await game.call("atlas@1/travel", choices.options[0].input), { ok: false, error: { code: "not_allowed" } });
  await call(kernel.name + "/undo");
  const take = (option) => call(option.call, option.input);
  await take(choices.options[0]);
  assert.deepEqual(await location(), ["pier", 3]);
  assert.equal(await status(), "done");
  assert.match(game.render(game.steps().at(-1).shows.at(-1), "zh").text, /\u62b5\u8fbePier/);
  const [atPier, back] = await views();
  assert.equal(atPier.rows[0].value, "Visited");
  assert.partialDeepStrictEqual(await game.call("atlas@1/travel", { id: "road", at: 0 }), { ok: false, error: { code: "conflict" } });
  assert.equal(calls.length, 0);

  const before = game.steps().length;
  await take(back.options[0]);
  const steps = game.steps().slice(before);
  assert.deepEqual(steps.map((s) => s.call.name), ["atlas@1/travel", "main@1/takeOver"]);
  assert.match(game.render(steps[0].shows.at(-1)).text, /A wolf bars the gate/);
  assert.deepEqual(calls.map((r) => r.purpose), ["narrate"]);
  assert.match(calls[0].messages.at(-1).text, /^\[event\] {"reason":"continue"}[\s\S]*A wolf bars the gate/);
  assert.equal(steps[1].changes.find((c) => c.key === "pendingEncounter").value, null);
  assert.deepEqual(await location(), ["yard", 4]);

  await call(kernel.name + "/undo");
  assert.deepEqual(await location(), ["pier", 3]);
  await call(kernel.name + "/undo");
  assert.equal(await status(), "open");
  await take(choices.options[1]);
  assert.deepEqual(await location(), ["pier", 4]);
  assert.equal(await status(), "missed");
  assert.equal(calls.length, 1);
});

test("the map indexes only discovered places and keeps parallel routes playable", async () => {
  const places = [
    { id: "vault", x: 25, y: 80, name: "Secret vault" }, { id: "gate", x: 100, y: 70 },
    { id: "yard", x: 0, y: 60, name: "Yard" }, { id: "pier", x: 50, y: 0, name: "Pier" },
  ];
  const game = await host.create({
    id: "map", main: silent.id, plugins: [silent.id, "official.scene", "official.time", atlas.id],
    settings: {
      "official.scene": { places: places.map(({ id, name }) => ({ id, name: name ?? id })), start: { place: "yard" } },
      "covel.atlas": { places, routes: [
        { ...outbound, id: "locked", needsItem: "key" },
        { ...outbound, id: "bridge" }, { ...outbound, id: "ferry" },
        { ...outbound, id: "road", to: "gate" },
        { ...outbound, id: "secret-link", from: "pier", to: "gate" },
        { ...outbound, id: "tunnel", from: "pier", to: "vault" },
      ] },
    },
  });
  assert.ok((await game.resume()).ok);
  const map = async () => game.render((await game.views()).find((v) => v.plugin === atlas.id && v.block.type === "choices"));
  const { layout, options } = await map();
  // Hidden pier->gate edge must stay hidden until pier is visited.
  assert.deepEqual(layout, { kind: "spatial", nodes: [
    { x: 100, y: 70, label: "gate", current: false, option: 2 },
    { x: 0, y: 60, label: "Yard", current: true },
    { x: 50, y: 0, label: "Pier", current: false, option: 0 },
  ], edges: [[1, 2], [0, 1]] });
  assert.deepEqual(options.map((o) => o.input.id), ["bridge", "ferry", "road"]);
  assert.ok((await game.call(options[1].call, options[1].input)).ok);
  const afterPier = await map();
  assert.partialDeepStrictEqual(afterPier.layout.nodes[0], { label: "Secret vault", option: 1 });
  assert.ok(afterPier.layout.edges.some(([a, b]) => (a === 1 && b === 3) || (a === 3 && b === 1)), "visiting pier reveals pier->gate edge");
});

test("a main plugin without narration resolves the encounter on the travel step", async () => {
  const game = await host.create({
    id: "silent", main: silent.id, plugins: [silent.id, "official.scene", "official.time", atlas.id],
    settings: {
      "official.scene": { ...settings["official.scene"], start: { place: "pier" } },
      "covel.atlas": settings["covel.atlas"],
    },
  });
  assert.ok((await game.resume()).ok);
  const before = game.steps().length;
  assert.ok((await game.call("atlas@1/travel", { id: "road", at: 0 })).ok);
  const steps = game.steps().slice(before);
  assert.equal(steps.length, 1);
  assert.match(game.render(steps[0].shows.at(-1)).text, /A wolf bars the gate/);
  assert.ok(!steps[0].changes.some((c) => c.key === "pendingEncounter"));
});
