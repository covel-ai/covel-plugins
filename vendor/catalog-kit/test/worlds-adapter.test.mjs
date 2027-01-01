import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { extractWorlds, parseManifest } from "../adapters/worlds.mjs";
import { GitHubError, MetadataError } from "../src/github.mjs";
import { createCatalog } from "../src/schema.mjs";

const makeWorld = (extra = {}) => JSON.stringify({
  version: "1.0.0",
  covel: ">=0.1.0-0",
  license: "MIT",
  tags: ["mystery"],
  title: { en: "Demo World", zh: "示例世界" },
  summary: { en: "A fixture world.", zh: "一个测试世界。" },
  main: "official.narrator",
  plugins: ["official.narrator", "official.bookkeeper", "official.lore"],
  settings: {
    "official.narrator": { world: { file: { en: "world.en.md", zh: "world.zh.md" } } },
  },
  ...extra,
});

function input(extra = {}) {
  const files = {
    "demo/world.json": makeWorld(),
    "demo/world.en.md": "# Lore\n",
    "demo/world.zh.md": "# 设定\n",
    ...extra,
  };
  const tree = Object.entries(files).map(([path, bytes]) => ({
    path, type: "blob", mode: "100644", size: Buffer.byteLength(bytes), sha: createHash("sha1").update(`blob ${Buffer.byteLength(bytes)}\0${bytes}`).digest("hex"),
  }));
  return {
    repo: { id: 42, owner: { id: 7, login: "author" }, name: "worlds", full_name: "author/worlds", default_branch: "main", private: false },
    tree, read: async (f) => files[f.path],
    config: { officialRepositories: [], maxWorldsPerRepository: 100 }, discovery: "topic", commitSha: "a".repeat(40),
  };
}

test("indexes Covel 0.1+ world.json packs, derives locales and installer fields, and isolates broken siblings", async () => {
  const { entries, issues } = await extractWorlds(input({ "broken/world.json": "{bad" }));
  assert.equal(entries.length, 2);
  const valid = entries.find((e) => e.path === "demo");
  assert.equal(valid.status, "indexed");
  assert.equal(valid.id, "demo");
  assert.equal(valid.name, "Demo World");
  assert.deepEqual(valid.translations["zh-CN"], { name: "示例世界", description: "一个测试世界。" });
  assert.deepEqual(valid.locales, ["en-US", "zh-CN"]);
  assert.equal(valid.pluginPreset, "official.narrator");
  assert.equal(valid.covelVersion, ">=0.1.0-0");
  assert.equal(valid.github, "author/worlds");
  assert.equal(valid.ref, "a".repeat(40));
  assert.equal(valid.official, false);
  assert.equal(entries.find((e) => e.path === "broken").status, "pending");
  assert.equal(issues.length, 1);
  createCatalog({ kind: "worlds", entries, topics: ["covel-world", "covel-worlds"], issues });
});

test("validates referenced world files, theme pairs, extensions, and directory IDs", async () => {
  const missingFile = await extractWorlds(input({ "demo/world.json": makeWorld({ cover: "missing.webp" }) }));
  assert.equal(missingFile.entries[0].status, "pending");
  assert.ok(missingFile.entries[0].problems.includes("missing-file"));

  const unsafeCover = await extractWorlds(input({ "demo/world.json": makeWorld({ cover: "../secret.png" }) }));
  assert.equal(unsafeCover.entries[0].status, "pending");
  assert.deepEqual(unsafeCover.entries[0].problems, ["invalid-manifest"]);

  const badTheme = await extractWorlds(input({ "demo/theme.json": JSON.stringify({ title: { en: "Dark" } }) }));
  assert.equal(badTheme.entries[0].status, "pending");
  assert.deepEqual(badTheme.entries[0].problems, ["invalid-manifest"]);

  // Strict rc1 structural rejections: bad extension plugins, cast missing name, non-object plugin settings,
  // reserved theme id, empty/extra file refs, invalid companion theme.json, and companion plugin missing index.ts.
  for (const overrides of [
    { "demo/world.json": JSON.stringify({ version: "1.0.0", extends: "mistport", title: { en: "Ext" }, plugins: 5 }) },
    { "demo/world.json": makeWorld({ cast: [{ image: "a.png" }] }), "demo/a.png": "img" },
    { "demo/world.json": makeWorld({ settings: { x: 4 } }) },
    { "demo/world.json": makeWorld({ theme: "follow" }) },
    { "demo/world.json": makeWorld({ settings: { "official.narrator": { world: { file: {} } } } }) },
    { "demo/world.json": makeWorld({ settings: { "official.narrator": { world: { file: { en: "world.en.md" }, extra: 1 } } } }) },
    { "demo/theme.json": "{}", "demo/theme.css": "body{}" },
    { "demo/theme.json": JSON.stringify({ title: { en: "Dark" }, settings: { foo: 3 } }), "demo/theme.css": "body{}" },
    { "demo/theme.json": JSON.stringify({ title: { en: "Dark" }, settings: { accent: { type: ["color"], label: { en: "Accent" }, cssVar: "--theme-accent", default: "#123" } } }), "demo/theme.css": "body{}" },
    { "demo/world.json": makeWorld({ themeSettings: { foo: {} } }) },
    { "demo/world.json": `\uFEFF${makeWorld()}` },
    { "demo/plugin.json": JSON.stringify({ id: "author.helper", title: { en: "H" }, summary: { en: "S" } }) },
    { "demo/plugin.json": JSON.stringify({ id: "author.helper", title: { en: "H" }, summary: { en: "S" }, uses: ["bad"] }), "demo/index.ts": "export default {};" },
  ]) {
    const res = await extractWorlds(input(overrides));
    assert.equal(res.entries[0].status, "pending");
    assert.deepEqual(res.entries[0].problems, ["invalid-manifest"]);
  }
  const validThemed = await extractWorlds(input({
    "demo/world.json": makeWorld({ themeSettings: { glow: true, accent: "#12ab34" } }),
    "demo/theme.json": JSON.stringify({
      title: { en: "Dark" },
      settings: {
        glow: { type: "boolean", label: { en: "Glow" }, attr: "data-theme-glow", default: true },
        accent: { type: "color", label: { en: "Accent" }, cssVar: "--theme-accent", default: "#12ab34" },
      },
    }),
    "demo/theme.css": "body{}",
  }));
  assert.equal(validThemed.entries[0].status, "indexed");

  const ext = await extractWorlds(input({
    "ext/world.json": JSON.stringify({
      version: "1.0.0",
      extends: "mistport",
      title: { en: "Harbor Epilogue" },
      summary: { en: "Extra chapter." },
      settings: {},
    }),
  }));
  const extEntry = ext.entries.find((e) => e.path === "ext");
  assert.equal(extEntry.status, "indexed");
  assert.equal(extEntry.pluginPreset, "extends:mistport");

  const invalidDir = await extractWorlds(input({ "Bad_Dir/world.json": makeWorld(), "Bad_Dir/world.en.md": "#", "Bad_Dir/world.zh.md": "#" }));
  assert.equal(invalidDir.entries.find((e) => e.path === "Bad_Dir").status, "pending");

  assert.throws(() => parseManifest("[1, 2]"), MetadataError);
  await assert.rejects(extractWorlds({ ...input(), read: async () => { throw new GitHubError("API failure", 503); } }), GitHubError);
});

test("legacy world.yaml repositories are not indexed as Covel 0.1+ worlds", async () => {
  const legacyOnly = {
    repo: input().repo,
    tree: [{ path: "lantern/world.yaml", type: "blob", mode: "100644", sha: "1".repeat(40) }],
    read: async () => "name: Old\nversion: 1.0.0\n",
    config: { officialRepositories: [], maxWorldsPerRepository: 100 },
    discovery: "topic",
    commitSha: "a".repeat(40),
  };
  const { entries } = await extractWorlds(legacyOnly);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].status, "pending");
  assert.deepEqual(entries[0].problems, ["missing-manifest"]);
});

test("extractWorlds validates bundled child plugins independently for required files and sandbox budgets", async () => {
  const pluginJson = (id) => JSON.stringify({ id, title: { en: id }, summary: { en: `Summary for ${id}` } });
  const chunk = "a".repeat(600_000);

  // Multi-plugin world with > 1 MB aggregate across root + bundled children indexes cleanly.
  const validMulti = await extractWorlds(input({
    "demo/plugin.json": pluginJson("author.root"),
    "demo/index.ts": chunk,
    "demo/plugins/alpha/plugin.json": pluginJson("author.alpha"),
    "demo/plugins/alpha/index.ts": chunk,
    "demo/plugins/beta/plugin.json": pluginJson("author.beta"),
    "demo/plugins/beta/index.ts": chunk,
  }));
  assert.equal(validMulti.entries[0].status, "indexed");

  // Bundled child plugin missing index.ts marks the world pending with diagnostics.
  const missingChildEntry = await extractWorlds(input({
    "demo/plugins/alpha/plugin.json": pluginJson("author.alpha"),
  }));
  assert.equal(missingChildEntry.entries[0].status, "pending");
  assert.deepEqual(missingChildEntry.entries[0].problems, ["invalid-manifest"]);
  assert.ok(missingChildEntry.issues.some((i) => i.message.includes("missing-entry")));

  // Single bundled child exceeding 1,000,000 bytes fails validation.
  const oversizedChild = await extractWorlds(input({
    "demo/plugins/alpha/plugin.json": pluginJson("author.alpha"),
    "demo/plugins/alpha/index.ts": "a".repeat(1_000_001),
  }));
  assert.equal(oversizedChild.entries[0].status, "pending");
  assert.deepEqual(oversizedChild.entries[0].problems, ["invalid-manifest"]);
  assert.ok(oversizedChild.issues.some((i) => i.message.includes("1000000")));

  // Host-scoped bundled plugins inside a world fail extraction validation.
  const hostManifest = JSON.stringify({ id: "author.codex", scope: "host", title: { en: "Host" }, summary: { en: "Host plugin" } });
  for (const overrides of [
    { "demo/plugin.json": hostManifest, "demo/index.ts": "export default {};" },
    { "demo/plugins/codex/plugin.json": hostManifest, "demo/plugins/codex/index.ts": "export default {};" },
  ]) {
    const hostBundled = await extractWorlds(input(overrides));
    assert.equal(hostBundled.entries[0].status, "pending");
    assert.deepEqual(hostBundled.entries[0].problems, ["invalid-manifest"]);
    assert.ok(hostBundled.issues.some((i) => /host scope|standalone/i.test(i.message)));
  }
});
