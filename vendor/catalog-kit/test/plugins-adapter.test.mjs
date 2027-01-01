import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { extractPlugins, parseManifest, validatePluginPackage } from "../adapters/plugins.mjs";
import { GitHubError, MetadataError } from "../src/github.mjs";

const config = { officialRepositories: [], maxPluginsPerRepository: 100, overrides: {} };
const repo = (id = 1) => ({
  id, owner: { id: 4, login: "author" }, name: `plugins-${id}`, full_name: `author/plugins-${id}`,
  private: false, topics: ["covel-plugin"], default_branch: "main", stargazers_count: 12,
});
const makeManifest = (extra = {}) => JSON.stringify({
  id: "author.demo",
  version: "1.0.0",
  covel: ">=0.1.0-0",
  license: "MIT",
  uses: ["review@1"],
  title: { en: "Demo", zh: "示例" },
  summary: { en: "A sandboxed demo plugin.", zh: "一个沙箱示例插件。" },
  tags: ["tools"],
  ...extra,
});
function source(extra = {}) {
  const files = {
    "plugin.json": makeManifest(),
    "index.ts": "export default {};\n",
    "README.md": "# Demo\n",
    ...extra,
  };
  const tree = Object.entries(files).map(([path, bytes]) => ({
    path, type: "blob", mode: "100644", sha: createHash("sha1").update(bytes).digest("hex"), size: Buffer.byteLength(bytes),
  }));
  return { tree, read: async (file) => files[file.path] };
}
const extract = (files, options = {}) => extractPlugins({ repo: repo(), ...files, config, discovery: "topic", commitSha: "a".repeat(40), ...options });
const zip = (files) => new Map(Object.entries(files).map(([name, text]) => [name, { data: Buffer.from(text), mode: "100644" }]));

test("indexes Covel 0.1+ plugin.json + index.ts packs, normalizes locales, and emits installer fields", async () => {
  const files = source({
    "texts/en/texts.json": JSON.stringify({ hello: "Hello" }),
    "texts/ja/texts.json": JSON.stringify({ hello: "こんにちは" }),
    "bad/plugin.json": "{not json",
    "no-entry/plugin.json": makeManifest({ id: "author.no-entry" }),
  });
  const result = await extract(files);
  assert.equal(result.entries.length, 3);
  const root = result.entries.find((e) => e.path === "");
  assert.equal(root.status, "indexed");
  assert.equal(root.id, "author.demo");
  assert.equal(root.name, "Demo");
  assert.deepEqual(root.translations["zh-CN"], { name: "示例", description: "一个沙箱示例插件。" });
  assert.deepEqual(root.locales, ["en-US", "ja", "zh-CN"]);
  assert.equal(root.github, "author/plugins-1");
  assert.equal(root.ref, "a".repeat(40));
  assert.equal(result.entries.find((e) => e.path === "bad").status, "pending");
  const missingEntry = result.entries.find((e) => e.path === "no-entry");
  assert.equal(missingEntry.status, "pending");
  assert.ok(missingEntry.problems.includes("missing-entry"));
});

test("rejects invalid plugin ids, official.* prefix, invalid uses contracts, and runtime dependencies", async () => {
  for (const bad of [
    makeManifest({ id: "official.hack" }),
    makeManifest({ id: "no-dot" }),
    makeManifest({ uses: ["bad contract"] }),
    makeManifest({ title: {} }),
  ]) {
    const res = await extract(source({ "plugin.json": bad }));
    assert.equal(res.entries[0].status, "pending");
    assert.deepEqual(res.entries[0].problems, ["invalid-manifest"]);
  }
  for (const overrides of [
    { "plugin.json": makeManifest({ version: "tomorrow" }) },
    { "plugin.json": makeManifest({ covel: "unknown" }) },
    { "package.json": JSON.stringify({ name: "demo", version: "1.0.0" }) },
    { "package.json": JSON.stringify({ name: "demo", type: "module", dependencies: { unsafe: "*" } }) },
    { "theme.json": JSON.stringify({ title: { en: "Skin" } }) },
  ]) {
    const res = await extract(source(overrides));
    assert.equal(res.entries[0].status, "pending");
    assert.equal(res.entries[0].installUrl, null);
    assert.equal(res.entries[0].github, undefined);
  }
  assert.equal((await extract(source({ "plugin.json": makeManifest({ version: "tomorrow" }) }))).entries[0].version, "tomorrow");
  assert.throws(() => parseManifest("[1, 2]"), MetadataError);
});

test("fixed-SHA README, topic isolation, and API error propagation stay strict", async () => {
  const e = (await extract(source({ "plugin.json": makeManifest({ official: true }) }))).entries[0];
  assert.equal(e.official, false);
  assert.ok(e.readmeUrl.includes("a".repeat(40)));
  assert.equal(e.stars, 12);
  await assert.rejects(extract({ ...source(), read: async () => { throw new GitHubError("rate limit", 429); } }), GitHubError);
  assert.equal((await extract(source(), { repo: { ...repo(), archived: true } })).entries[0].installUrl, null);
});

test("legacy PLUGIN.md repositories are not indexed as Covel 0.1+ plugins", async () => {
  const legacyOnly = {
    tree: [{ path: "PLUGIN.md", type: "blob", mode: "100644", sha: "1".repeat(40), size: 32 }],
    read: async () => "---\nid: old\nversion: 1.0.0\n---\n",
  };
  const res = await extract(legacyOnly);
  assert.equal(res.entries.length, 1);
  assert.equal(res.entries[0].status, "pending");
  assert.deepEqual(res.entries[0].problems, ["missing-manifest"]);
});

test("validatePluginPackage validates exact root files without executing code", async () => {
  const input = source();
  const entry = (await extract(input)).entries[0];
  const files = new Map(await Promise.all(input.tree.map(async (f) => [f.path, { data: Buffer.from(await input.read(f)), mode: f.mode }])));
  validatePluginPackage(files, entry);
  files.delete("index.ts");
  assert.throws(() => validatePluginPackage(files, entry), /missing-entry|incomplete/);
  assert.throws(() => validatePluginPackage(zip({ "PLUGIN.md": "---\nid: old\n---", "plugin.json": makeManifest(), "index.ts": "" }), entry), /Legacy PLUGIN\.md/);
  assert.throws(() => validatePluginPackage(zip({ "plugin.json": makeManifest(), "index.ts": "", "nested/plugin.json": makeManifest() }), entry), /Nested plugin\.json/);
  assert.throws(() => validatePluginPackage(zip({ "plugin.json": makeManifest({ version: "2.0.0" }), "index.ts": "" }), entry), /differs/);
  // Companion manifests and exact 1,000,000-byte sandbox budget.
  validatePluginPackage(zip({
    "plugin.json": makeManifest(),
    "index.ts": "export default {};",
    "world.json": JSON.stringify({ title: { en: "Demo" }, main: "official.narrator", plugins: ["official.narrator"] }),
    "theme.json": JSON.stringify({ title: { en: "Skin" } }),
    "theme.css": "body{}",
  }), entry);
  assert.throws(() => validatePluginPackage(zip({ "plugin.json": makeManifest(), "index.ts": "", "world.json": "{}" }), entry), /title|Missing/i);
  assert.throws(() => validatePluginPackage(zip({ "plugin.json": makeManifest(), "index.ts": "", "theme.json": "{}", "theme.css": "body{}" }), entry), /title|Missing/i);
  assert.throws(() => validatePluginPackage(zip({ "plugin.json": makeManifest(), "index.ts": "x".repeat(1_000_001) }), entry), /1000000/);
});

test("plugins and worlds adapters share identical normalizeLocale exports", async () => {
  const { normalizeLocale: pluginLocale } = await import("../adapters/plugins.mjs");
  const { normalizeLocale: worldLocale } = await import("../adapters/worlds.mjs");
  assert.equal(pluginLocale, worldLocale);
  assert.equal(pluginLocale("en"), "en-US");
  assert.equal(pluginLocale("zh"), "zh-CN");
  assert.equal(pluginLocale("ja"), "ja");
  assert.equal(pluginLocale("zh-Hant-TW"), "zh-Hant-TW");
  assert.equal(pluginLocale("not_a_locale"), null);
});
