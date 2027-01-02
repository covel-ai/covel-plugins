import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));
const MAX_SANDBOX_BYTES = 1_000_000;
const FORBIDDEN_IMPORT = /\bfrom\s+["'](?:node:|fs|path|http|https|net|child_process|os|url|crypto|worker_threads)/;
const EXAMPLES = [
  "examples/field-workshop",
  "examples/supply-guard",
  "examples/loadout-rack",
  "examples/courier-board",
  "examples/shift-bell",
];
const OFFICIAL_PLUGINS = [
  "plugins/atlas",
  "plugins/combat-card",
  "plugins/factions",
  "plugins/markets",
  "plugins/openai-codex",
  "plugins/phone-social",
  "plugins/rumors",
  "plugins/schedules",
];

async function collectFiles(dir, prefix = "") {
  const out = [];
  for (const entry of await readdir(path.join(dir, prefix), { withFileTypes: true })) {
    if (["node_modules", ".git"].includes(entry.name)) continue;
    const rel = prefix ? path.posix.join(prefix, entry.name) : entry.name;
    if (entry.isDirectory()) out.push(...(await collectFiles(dir, rel)));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

for (const folder of [...EXAMPLES, ...OFFICIAL_PLUGINS]) {
  const isExample = folder.startsWith("examples/");
  test(`${folder} follows Covel 0.1+ sandboxed plugin layout`, async () => {
    const dir = path.join(root, folder);
    const files = await collectFiles(dir);
    assert.ok(!files.includes("PLUGIN.md"), "legacy PLUGIN.md must be removed");
    assert.ok(!files.includes("package.json"), "sandbox plugins should not carry runtime package.json");
    assert.ok(files.includes("plugin.json"), "plugin.json is required");
    assert.ok(files.includes("index.ts"), "index.ts is required");
    assert.ok(files.includes("texts/en/texts.json"), "English texts.json is required");
    assert.ok(files.includes("texts/zh/texts.json"), "Chinese texts.json is required");
    assert.ok(files.includes("README.md"), "README.md is required");
    assert.ok(files.includes("README.zh-CN.md"), "README.zh-CN.md is required");
    assert.ok((await readFile(path.join(dir, "LICENSE"), "utf8")).includes("MIT"));

    const manifest = JSON.parse(await readFile(path.join(dir, "plugin.json"), "utf8"));
    assert.match(manifest.id, /^[a-z0-9-]+\.[a-z0-9-]+$/);
    assert.ok(!manifest.id.startsWith("official."));
    assert.equal(manifest.covel, ">=0.1.0-0");
    assert.equal(manifest.license, "MIT");
    assert.ok(manifest.author?.name);
    assert.ok(manifest.title?.en && manifest.title?.zh);
    assert.ok(manifest.summary?.en && manifest.summary?.zh);
    if (isExample) {
      assert.ok(manifest.uses.includes("activity@1"));
      const world = JSON.parse(await readFile(path.join(dir, "world.json"), "utf8"));
      assert.ok(world.plugins.includes(manifest.id));
      assert.match(world.title.en, / -demo$/);
      assert.match(world.title.zh, / -demo$/);
      assert.match(world.summary.en, /^Test build\. .*may change at any time\./);
      assert.match(world.summary.zh, /^测试版，.*随时可能更改。/);
      assert.ok(world.settings["official.narrator"].openings[0].text.file.zh);
    }

    const isHostProvider = manifest.scope === "host";
    if (isHostProvider) {
      assert.ok(manifest.provider?.id && manifest.provider?.baseUrl && manifest.provider?.protocol);
      assert.ok(manifest.permissions?.http?.length > 0);
    }

    const enTexts = JSON.parse(await readFile(path.join(dir, "texts/en/texts.json"), "utf8"));
    const zhTexts = JSON.parse(await readFile(path.join(dir, "texts/zh/texts.json"), "utf8"));
    assert.deepEqual(Object.keys(zhTexts).sort(), Object.keys(enTexts).sort(), "en and zh text keys must match");

    let sandboxBytes = 0;
    for (const rel of files) {
      const info = await stat(path.join(dir, rel));
      assert.equal(info.mode & 0o111, 0, `${rel} must not ship executable host scripts inside a plugin package`);
      if (!/\.[cm]?[jt]s$|^texts\/.*\.(json|md)$/.test(rel)) continue;
      sandboxBytes += info.size;
      if (!isHostProvider && /\.[cm]?[jt]s$/.test(rel)) {
        const source = await readFile(path.join(dir, rel), "utf8");
        assert.ok(!FORBIDDEN_IMPORT.test(source), `${rel} must not import Node APIs`);
      }
    }
    assert.ok(sandboxBytes > 0 && sandboxBytes <= MAX_SANDBOX_BYTES);
  });
}
