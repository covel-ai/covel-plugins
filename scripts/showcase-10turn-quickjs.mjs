import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";

assert.ok(process.env.COVEL_DIR, "Set COVEL_DIR to a Covel checkout with dependencies installed");
const covel = (file) => import(pathToFileURL(resolve(process.env.COVEL_DIR, file)));
const { createKernel, kernel } = await covel("kernel/index.ts");
const { applyGameplaySelection } = await covel("cli/gameplay.ts");
const { findPacks } = await covel("cli/packs.ts");
const { loadPlugins, snapshot } = await covel("cli/plugins.ts");
const { loadExtension, loadWorld } = await covel("cli/program.ts");
const { grantPermission } = await covel("cli/trust.ts");
const { modelDemo } = await covel("plugins/model-demo/index.ts");
const { storageMemory } = await covel("plugins/storage-memory/index.ts");

let scratch, packs, plugins, texts;
const root = resolve(import.meta.dirname, "..");

before(async () => {
  scratch = mkdtempSync(join(tmpdir(), "covel-showcase-"));
  const games = join(scratch, "games.db");
  packs = findPacks({ packs: join(root, "plugins") }, join(root, "examples/shift-bell"));
  assert.deepEqual([...packs.errors], []);
  // Use the CLI's consent and QuickJS sandbox path, including manifest uses and slot checks.
  for (const id of ["covel.atlas", "covel.schedules", "covel.combat-card", "covel.shift-bell"]) {
    const { folder, uses, slot } = packs.plugins.get(id);
    grantPermission(packs, games, { id, uses, slot, digest: snapshot(folder).digest });
  }
  ({ plugins, texts } = await loadPlugins(packs, games));
});

after(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

// Stack a data-only extension on the one shipped with the plugin.
async function extended(world, plugin, additions, tag = "extra") {
  const extra = join(scratch, `${world}-${tag}`);
  mkdirSync(extra, { recursive: true });
  writeFileSync(join(extra, "world.json"), JSON.stringify({ title: { en: "Extra" }, extends: world, ...additions }));
  const folders = [packs.plugins.get(plugin).folder, extra];
  const { start } = await loadWorld(packs.worlds.get(world).folder, "en", folders, packs);
  return applyGameplaySelection(start, packs);
}

async function play(start, opening) {
  const requests = [];
  const demo = modelDemo((req) => requests.push(req));
  const host = createKernel({ plugins: [storageMemory(), demo, ...plugins], texts });
  start.settings[start.main].openings = [{ id: "start", text: opening }];
  const game = await host.create({ id: start.origin.world, ...start });
  const errors = [];
  game.subscribe((event) => { if (event.type === "failed") errors.push(event.error); });
  const resumed = await game.resume();
  assert.ok(resumed?.ok, JSON.stringify(resumed));
  const call = async (name, input = null) => {
    const result = await game.call(name, input);
    assert.ok(result.ok, name + ": " + JSON.stringify(result.error));
    // game.call reports the player's result separately from any queued handoff.
    assert.deepEqual(errors, []);
    return result.value;
  };
  const views = async (id) => (await game.views()).filter((v) => v.plugin === id).map((v) => game.render(v));
  return { game, call, views, requests };
}

test("Mistport: 12 trips reveal routes, enforce tides and undo a narrated descent", async () => {
  const start = await extended("mistport", "covel.atlas", {
    settings: { "covel.atlas": {
      places: [{ id: "guild-archive", name: "Sealed Archive", x: 80, y: 10 }],
      routes: [
        { id: "archive", from: "clocktower", to: "guild-archive", parts: 1 },
        { id: "return", from: "guild-archive", to: "mid-harbor", parts: 1 },
      ],
    } },
  });
  const { game, call, views, requests } = await play(start, "The tide is falling at the piers.");
  for (const option of ["apprentice", "noticing", "dark"]) await call("character@1/choose", { option });
  await call("character@1/describe", { skip: true });

  const map = async () => (await views("covel.atlas")).find((block) => block.type === "choices");
  const location = async () => [(await call("scene@1/current")).place, (await call("time@1/now")).elapsed];
  const travel = async (id, place, elapsed) => {
    const route = (await map()).options.find((o) => o.input.id === id);
    assert.ok(route, "Expected open route " + id);
    await call(route.call, route.input);
    assert.deepEqual(await location(), [place, elapsed]);
  };

  const initial = await map();
  assert.equal(initial.layout.kind, "spatial");
  assert.deepEqual(initial.layout.nodes.map((n) => n.label), ["Mid-Harbor Piers", "The Soundless Inn", "Tide Clocktower", "Tide-Seal Gate"]);
  // Both ends of the stairs are visible, but their connection is still hidden.
  assert.deepEqual(initial.layout.edges, [[0, 1], [0, 2], [0, 3]]);
  assert.deepEqual(initial.options.map((o) => o.input.id), ["inn", "gate"]);
  assert.partialDeepStrictEqual(await game.call("atlas@1/travel", { id: "lift", at: 0 }), { ok: false, error: { code: "not_allowed" } });
  assert.deepEqual(await location(), ["mid-harbor", 0]);
  await travel("inn", "soundless-inn", 1);
  assert.ok((await map()).layout.edges.some(([a, b]) => a === 1 && b === 2));
  await call(kernel.name + "/undo");
  assert.deepEqual(await map(), initial);
  await travel("inn", "soundless-inn", 1);
  await travel("stairs", "clocktower", 2);
  assert.partialDeepStrictEqual((await map()).layout.nodes.at(-1), { label: "Sealed Archive", x: 80, y: 10, option: 1 });
  await travel("archive", "guild-archive", 3);
  await travel("return", "mid-harbor", 4);
  await travel("gate", "tide-seal-gate", 5);
  const gate = await map();
  assert.equal(requests.length, 0);

  await travel("descent", "undertow", 6);
  const [trip, story] = game.steps().slice(-2);
  assert.equal(trip.call.name, "atlas@1/travel");
  assert.partialDeepStrictEqual(story.call, { name: "main@1/takeOver", input: { data: { reason: "continue" } } });
  assert.ok(story.shows.some((s) => s.plugin === "official.narrator"));
  assert.equal(requests[0].purpose, "narrate");
  assert.match(requests[0].messages.at(-1).text, /A fourth bell rings under the exposed steps/);
  assert.ok(story.changes.some((c) => c.plugin === "covel.atlas" && c.key === "pendingEncounter" && c.value === null));
  await call(kernel.name + "/undo");
  assert.deepEqual(await location(), ["tide-seal-gate", 5]);
  assert.deepEqual(await map(), gate);
  await travel("descent", "undertow", 6);
  const afterEncounter = requests.length;
  await travel("ascent", "tide-seal-gate", 7);
  await travel("seawall", "mid-harbor", 8);
  await travel("inn", "soundless-inn", 9);
  await travel("quay", "mid-harbor", 10);
  await travel("lift", "clocktower", 12);
  await travel("downhill", "mid-harbor", 14);
  assert.equal(game.steps().filter((s) => s.call.name === "atlas@1/travel").length, 12);
  assert.equal(requests.length, afterEncounter);
  assert.equal(requests.filter((r) => r.purpose === "narrate").length, 2);
});

test("Haruka Academy: two school days, one goodbye shift and no model calls", async () => {
  const mio = "kamishiro-mio", rin = "asakura-rin";
  const start = await extended("haruka-academy", "covel.schedules", {
    // Players advance time through Shift Bell. time@1/skip is for plugins and models.
    plugins: ["covel.shift-bell"],
    settings: { "covel.schedules": { entries: [{
      person: rin, stayWhileEngaged: false, slots: [
        { part: "Morning", place: "classroom-2b" },
        { part: "Club Hours", place: "library" },
      ],
    }] } },
  });
  const { call, views, requests } = await play(start, "The morning bell rings in Class 2-B.");
  const scene = async (place, part, people) => {
    const now = await call("scene@1/current");
    assert.deepEqual([now.place, now.timeOfDay, now.present.map((p) => p.id)], [place, part, people]);
  };
  const wait = (to, at) => call("shift-bell@1/wait", { to, at });
  const move = (place) => call("scene@1/move", { place });
  await scene("classroom-2b", "Morning", [mio, rin]);
  await wait("Lunch", 0);
  await scene("classroom-2b", "Lunch", [mio]);
  const [card] = await views("covel.schedules");
  assert.equal(card.rows[0].value, "Needs to head to School Library soon");
  await wait("After School", 1);
  await scene("classroom-2b", "After School", []);
  await move("literature-clubroom");
  await scene("literature-clubroom", "After School", [mio]);
  await wait("Club Hours", 2);
  await move("library");
  await scene("library", "Club Hours", [rin]);
  await wait("Dusk", 3);
  await scene("library", "Dusk", []);
  await wait("Morning", 4);
  await move("classroom-2b");
  await scene("classroom-2b", "Morning", [mio, rin]);
  await wait("Lunch", 6);
  await move("library");
  await scene("library", "Lunch", [mio]);
  await move("classroom-2b");
  await scene("classroom-2b", "Lunch", []);
  assert.equal(requests.length, 0);

  // Verify narrator goodbye pacing in facts.tell() and bookkeeper stayWhileEngaged rules in facts.check().
  await wait("Morning", 7);
  await scene("classroom-2b", "Morning", [mio, rin]);
  await wait("Lunch", 12);
  await scene("classroom-2b", "Lunch", [mio]);
  await call("main@1/respond", { text: "Say a quick word before lunch ends." });
  const goodbyeNarrate = requests.findLast((r) => r.purpose === "narrate");
  assert.match(goodbyeNarrate.messages.at(-1).text, /Mio Kamishiro is staying one beat while engaged before leaving/);
  assert.ok(goodbyeNarrate.messages.some((m) => /Let anyone preparing to leave say goodbye/.test(m.text)));
  const goodbyeJudge = requests.findLast((r) => r.purpose === "judge" && r.tools?.some((t) => t.name === "scene@1/cast"));
  assert.match(goodbyeJudge.messages.at(-1).text, /kamishiro-mio, asakura-rin/);
  assert.match(goodbyeJudge.messages.at(-1).text, /stayWhileEngaged/);
  assert.match(goodbyeJudge.messages.at(-1).text, /kamishiro-mio \(Mio Kamishiro\)/);

  // Mid-game extension growth during an already-synced slot reconciles new cast, avoids duplicate display-name conflicts, and undoes cleanly.
  const rinOnly = join(scratch, "haruka-rin-only");
  mkdirSync(rinOnly, { recursive: true });
  writeFileSync(join(rinOnly, "world.json"), JSON.stringify({
    title: { en: "Rin" }, extends: "haruka-academy", plugins: ["covel.schedules", "covel.shift-bell"],
    settings: { "covel.schedules": { entries: [{ person: rin, slots: [{ part: "Morning", place: "classroom-2b" }] }] } },
  }));
  const rinStart = applyGameplaySelection((await loadWorld(packs.worlds.get("haruka-academy").folder, "en", [rinOnly], packs)).start, packs);
  const mid = await play(rinStart, "A quiet day begins.");
  await mid.call("scene@1/move", { place: "library" });
  await mid.call("shift-bell@1/wait", { to: "Lunch", at: 0 });
  assert.deepEqual((await mid.call("scene@1/current")).present.map((p) => p.id), []);
  // Append Mio's bundled schedule AND a conflicting display-name alias entry for Mio mid-game in the same Lunch/Library slot.
  const dup = join(scratch, "haruka-dup");
  mkdirSync(dup, { recursive: true });
  writeFileSync(join(dup, "world.json"), JSON.stringify({
    title: { en: "Dup" }, extends: "haruka-academy",
    settings: { "covel.schedules": { entries: [{ person: "Mio Kamishiro", slots: [{ part: "Dusk", place: "classroom-2b" }] }] } },
  }));
  for (const folder of [packs.plugins.get("covel.schedules").folder, dup]) {
    await mid.call(kernel.name + "/change", await loadExtension(folder, "en", "haruka-academy"));
  }
  await mid.call("main@1/respond", { text: "Look around the shelves." });
  assert.deepEqual((await mid.call("scene@1/current")).present.map((p) => p.id), [mio]);
  const midNarrate = mid.requests.findLast((r) => r.purpose === "narrate");
  assert.match(midNarrate.messages.at(-1).text, /Mio Kamishiro has just arrived and is now present/);
  const [midCard] = await mid.views("covel.schedules");
  assert.equal(midCard.rows.filter((r) => r.name === "Mio Kamishiro").length, 1);
  await mid.call(kernel.name + "/undo");
  assert.deepEqual((await mid.call("scene@1/current")).present.map((p) => p.id), []);

  // Reverse order with an unseen character: earlier display-name entry (Dusk only) blocks later id entry (Lunch/Library) in both directions.
  const rev = await play(rinStart, "A quiet day begins.");
  await rev.call("scene@1/move", { place: "library" });
  await rev.call("shift-bell@1/wait", { to: "Lunch", at: 0 });
  for (const folder of [dup, packs.plugins.get("covel.schedules").folder]) {
    await rev.call(kernel.name + "/change", await loadExtension(folder, "en", "haruka-academy"));
  }
  await rev.call("main@1/respond", { text: "Check the reading tables." });
  assert.deepEqual((await rev.call("scene@1/current")).present.map((p) => p.id), []);
  const revNarrate = rev.requests.findLast((r) => r.purpose === "narrate");
  assert.doesNotMatch(revNarrate.messages.at(-1).text, /has just arrived/);
  const [revCard] = await rev.views("covel.schedules");
  assert.equal(revCard.rows.filter((r) => /Mio|kamishiro-mio/i.test(r.name)).length, 1);
  assert.equal(revCard.rows.find((r) => r.name === "Mio Kamishiro").value, "Off duty");
});

test("Lantern Barrow: a seeded duel replaces D&D and returns the wounded victor to the narrator", async () => {
  const id = "covel.combat-card";
  const { start } = await loadWorld(packs.worlds.get("lantern-barrow").folder, "en", [], packs);
  assert.throws(() => applyGameplaySelection(start, packs, { plugins: [...start.plugins, id] }), /one combat/);
  const selected = applyGameplaySelection(start, packs, {
    plugins: start.plugins.map((p) => p === "official.combat-dnd" ? id : p),
  });
  assert.ok(!Object.hasOwn(selected.settings, "official.combat-dnd"));
  selected.settings[id] = { seed: 55 };
  const { game, call, views, requests } = await play(selected, "A notice hangs in the Crooked Antler.");
  assert.deepEqual(game.plugins().filter((p) => p.on && p.provides.includes("combat@1")).map((p) => p.id), [id]);
  for (const option of ["veteran", "bounty"]) await call("character@1/choose", { option });
  await call("character@1/allocate", { scores: { might: 15, agility: 14, endurance: 14, wits: 10, insight: 10, presence: 8 } });
  await call("character@1/describe", { skip: true });
  await call("main@1/respond", { text: "fight" });
  assert.equal(game.canChange(), false);
  assert.ok(requests.some((r) => r.purpose === "judge" && r.tools.some((t) => t.name === "combat@1/start")));
  const before = requests.length;
  const hp = async () => (await views("official.sheet")).flatMap((b) => b.rows ?? []).find((r) => r.name === "HP").value;
  const card = async (name) => {
    const hand = (await views(id)).find((b) => b.layout?.kind === "hand");
    assert.ok(hand, "Expected a hand with card previews");
    const option = hand.options.find((o) => o.label.includes(name));
    assert.ok(option, "Missing card " + name);
    return option;
  };
  const take = ({ call: name, input }) => call(name, input);
  const end = async () => {
    const controls = (await views(id)).find((b) => b.type === "choices" && !b.layout);
    await take(controls.options.find((o) => o.input.action === "endTurn"));
  };
  assert.equal(await hp(), "16/16");
  assert.match((await card("Riposte")).description, /6 enemy HP · 0 Block/);
  await take(await card("Guard"));
  const riposte = await card("Riposte");
  assert.match(riposte.description, /1 Energy · 3 enemy HP · 5 Block/);
  await take(riposte);
  await end();
  assert.equal(await hp(), "16/16");
  await take(await card("Guard"));
  await end();
  assert.equal(await hp(), "15/16");

  const third = await views(id);
  assert.equal(third[0].rows.find((r) => r.name === "Draw / discard").value, "0 / 8");
  await end();
  const fourth = await views(id);
  await call(kernel.name + "/undo");
  assert.deepEqual(await views(id), third);
  await end();
  assert.deepEqual(await views(id), fourth);
  await take(await card("Sidestep"));
  await take(await card("Focus"));
  assert.equal(requests.length, before);
  await take(await card("Cut"));
  assert.deepEqual(await views(id), []);
  assert.equal(await hp(), "15/16");
  assert.ok(game.canChange());
  const victory = game.steps().at(-1);
  assert.partialDeepStrictEqual(victory.call, {
    name: "main@1/takeOver", input: { data: { reason: "combat", outcome: "won", enemy: "Wolf", playerHp: 15, playerMaxHp: 16 } },
  });
  assert.ok(victory.shows.some((s) => s.plugin === "official.narrator"));
  assert.equal(requests[before].purpose, "narrate");
  assert.match(requests[before].messages.at(-1).text, /"outcome":"won"/);
});
