import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  validateEntry,
  validateLocales,
  generate,
} from "./registry.mjs";
const schema = JSON.parse(
  await readFile(new URL("../registry/schema.json", import.meta.url), "utf8"),
);
const entry = JSON.parse(
  await readFile(
    new URL("../registry/plugins/anti-ai-flavor.json", import.meta.url),
    "utf8",
  ),
);
const locales = JSON.parse(
  await readFile(new URL("../registry/locales.json", import.meta.url), "utf8"),
);
const english = locales.find((locale) => locale.locale === "en-US");
const chinese = locales.find((locale) => locale.locale === "zh-CN");

test("pending entries do not become recommended before licensing and compatibility are supplied", () => {
  validateEntry(schema, entry, "anti-ai-flavor.json");
  assert.throws(() =>
    validateEntry(
      schema,
      { ...entry, status: "active" },
      "anti-ai-flavor.json",
    ),
  );
  assert.throws(() =>
    validateEntry(
      schema,
      { ...entry, maintainer: "official" },
      "anti-ai-flavor.json",
    ),
  );
});
test("rejects unknown metadata and traversal refs", () => {
  assert.throws(() =>
    validateEntry(
      schema,
      { ...entry, trust: "builtin" },
      "anti-ai-flavor.json",
    ),
  );
  assert.throws(() =>
    validateEntry(schema, { ...entry, ref: "../main" }, "anti-ai-flavor.json"),
  );
});
test("validates translation fields and safe, unique README locale filenames", () => {
  for (const translations of [
    { "zh-cn": { name: "x" } },
    { "zh-CN": { repository: "x" } },
    { "en-US": { name: "x" } },
    { "zh-CN": { name: "" } },
  ]) {
    assert.throws(() =>
      validateEntry(schema, { ...entry, translations }, "anti-ai-flavor.json"),
    );
  }
  validateLocales(locales);
  assert.throws(() => validateLocales([...locales, chinese]));
  assert.throws(() => validateLocales([chinese, english]));
  assert.throws(() =>
    validateLocales([english, { ...chinese, readme: "../README.zh-CN.md" }]),
  );
});
test("generates and checks every locale, links added languages, and validates pages before writing", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "covel-registry-"));
  try {
    await mkdir(path.join(root, "registry/plugins"), { recursive: true });
    await writeFile(
      path.join(root, "registry/schema.json"),
      JSON.stringify(schema),
    );
    await writeFile(
      path.join(root, "registry/plugins/anti-ai-flavor.json"),
      JSON.stringify(entry),
    );
    const added = {
      ...english,
      locale: "ja",
      label: "日本語",
      readme: "README.ja.md",
    };
    const configured = [
      english,
      { ...chinese, label: "<img>|[link]\nextra" },
      added,
    ];
    await writeFile(
      path.join(root, "registry/locales.json"),
      JSON.stringify(configured),
    );
    const template =
      "# Directory\n\n<!-- languages:start -->\n<!-- languages:end -->\n\n<!-- registry:start -->\n<!-- registry:end -->\n";
    for (const locale of configured)
      await writeFile(path.join(root, locale.readme), template);
    await generate(false, root);
    await generate(true, root);
    const en = await readFile(path.join(root, "README.md"), "utf8");
    assert.ok(en.includes("[日本語](README.ja.md)"));
    const escaped = "&lt;img&gt;&#124;&#91;link&#93; extra";
    assert.ok(en.includes(`[${escaped}](README.zh-CN.md)`));
    const zh = await readFile(path.join(root, chinese.readme), "utf8");
    assert.ok(zh.includes(`**${escaped}**`));
    const ja = await readFile(path.join(root, added.readme), "utf8");
    assert.ok(!ja.includes(entry.description));
    assert.ok(ja.includes("**日本語**"));
    await writeFile(path.join(root, "README.zh-CN.md"), template);
    await assert.rejects(generate(true, root), /README.zh-CN.md is stale/);
    await writeFile(path.join(root, added.readme), "Missing markers");
    await assert.rejects(
      generate(false, root),
      /expected exactly one languages section/,
    );
    assert.equal(
      await readFile(path.join(root, "README.zh-CN.md"), "utf8"),
      template,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
