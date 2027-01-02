import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after } from "node:test";
import { pathToFileURL } from "node:url";

assert.ok(process.env.COVEL_DIR, "Set COVEL_DIR to a Covel checkout with dependencies installed");
export const covelDir = resolve(process.env.COVEL_DIR);
export const covel = (file) => import(pathToFileURL(resolve(covelDir, file)));
export const { createKernel, definePlugin, kernel } = await covel("kernel/index.ts");
export const { applyGameplaySelection } = await covel("cli/gameplay.ts");
export const { loadExtension, loadWorld } = await covel("cli/program.ts");
export const { modelDemo } = await covel("plugins/model-demo/index.ts");
export const { storageMemory } = await covel("plugins/storage-memory/index.ts");
export const { loadPlugins, snapshot } = await covel("cli/plugins.ts");
const { findPacks } = await covel("cli/packs.ts");
const { grantPermission } = await covel("cli/trust.ts");
export const pluginsDir = resolve(import.meta.dirname, "../plugins");

// A provider before official.sheet that owns none of the world's writable values.
const { sheet } = await covel("contracts/sheet.ts");
const unexpectedWrite = () => assert.fail("Wrong sheet provider");
export const emptySheet = definePlugin({ id: "test.empty-sheet" }).provide(sheet, {
  writable: () => ({}), hidden: () => [], change: unexpectedWrite, move: unexpectedWrite, set: unexpectedWrite,
});

/** Grant only the reviewed fixtures, with a private trust file per test file. */
export async function setupShowcase(ids) {
  const scratch = mkdtempSync(join(tmpdir(), "covel-showcase-"));
  after(() => rmSync(scratch, { recursive: true, force: true }));
  const games = join(scratch, "games.db");
  const extra = ids.includes("covel.shift-bell") ? resolve(import.meta.dirname, "../examples/shift-bell") : undefined;
  const packs = findPacks({ packs: pluginsDir }, extra);
  assert.deepEqual([...packs.errors], []);
  for (const id of ids) {
    const { folder, uses, slot } = packs.plugins.get(id);
    grantPermission(packs, games, { id, uses, slot, digest: snapshot(folder).digest });
  }
  const { plugins, texts } = await loadPlugins(packs, games);
  for (const id of ids) assert.equal(packs.plugins.get(id).problem, undefined, id);

  function extension(world, tag, additions) {
    const folder = join(scratch, `${world}-${tag}`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "world.json"), JSON.stringify({ title: { en: "Extra" }, extends: world, ...additions }));
    return folder;
  }

  async function play(start, opening, { id = start.origin?.world ?? "test", extraPlugins = [], storage = storageMemory() } = {}) {
    const requests = [];
    const demo = modelDemo((req) => requests.push(req));
    const host = createKernel({ plugins: [storage, demo, ...plugins, ...extraPlugins], texts });
    const copy = structuredClone(start);
    if (opening && copy.settings?.[copy.main]) copy.settings[copy.main].openings = [{ id: "start", text: opening }];
    const game = await host.create({ id, ...copy });
    const controls = gameControls(game);
    const resumed = await game.resume();
    assert.ok(resumed?.ok, JSON.stringify(resumed));
    return { host, requests, ...controls };
  }
  return { packs, plugins, texts, scratch, extension, play };
}

export function gameControls(game) {
  const errors = [];
  game.subscribe((event) => { if (event.type === "failed") errors.push(event.error); });
  const call = async (name, input = null) => {
    const result = await game.call(name, input);
    assert.ok(result.ok, `${name}: ${JSON.stringify(result.error)}`);
    // A queued handoff can fail even if the player call succeeds.
    assert.deepEqual(errors, []);
    return result.value;
  };
  const views = async (plugin, language) =>
    (await game.views()).filter((v) => v.plugin === plugin).map((v) => game.render(v, language));
  const findOpt = async (plugin, predicate) =>
    (await views(plugin)).flatMap((b) => b.type === "choices" ? b.options : []).find(predicate);
  return { game, call, views, findOpt };
}

export async function finishMistportSetup(call) {
  for (const option of ["apprentice", "noticing", "dark"]) await call("character@1/choose", { option });
  await call("character@1/describe", { skip: true });
}
