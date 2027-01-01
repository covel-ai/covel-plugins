import semver from "semver";
import * as github from "../src/github.mjs";
import * as hashing from "../src/hash.mjs";
import { isPlainObject, normalizeLocale, parseLocalizedMap, text } from "./locale.mjs";
import { parseJsonObject, validateCovelPluginManifest, validatePluginSandboxBytes } from "./plugins.mjs";

const { MetadataError, MAX_FILE_BYTES } = github;
const { packageKey, safePath, fingerprintTree } = hashing;
const CATEGORIES = ["fantasy", "science-fiction", "mystery", "slice-of-life", "historical", "authoring"];
const WORLD_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const EXTENDS_PATTERN = /^[\w-]+$/;
const THEME_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
const SETTING_KEY_PATTERN = /^[a-z][a-zA-Z0-9-]{0,31}$/;
const THEME_VAR_PATTERN = /^--theme-[a-z0-9-]{1,40}$/;
const THEME_ATTR_PATTERN = /^data-theme-[a-z0-9-]{1,40}$/;
const ENUM_OPT_PATTERN = /^[a-z0-9-]{1,32}$/;
const ALLOWED_UNITS = new Set(["", "px", "rem", "em", "%"]);
const DANGEROUS_CSS_PATTERN = /url\s*\(|@import|https?:|data:|javascript:|expression\s*\(|[;{}<>\\]|\/\*|\*\/|[\x00-\x1f\x7f]/i;
const HEX_COLOR_PATTERN = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const COLOR_NUM = "\\d{1,3}(?:\\.\\d+)?";
const COLOR_ALPHA = "(?:0|1|0?\\.\\d+|\\d{1,3}%)";
const RGB_COMMA = new RegExp(`^rgb\\(\\s*(?:(${COLOR_NUM})\\s*,\\s*(${COLOR_NUM})\\s*,\\s*(${COLOR_NUM})|(${COLOR_NUM})%\\s*,\\s*(${COLOR_NUM})%\\s*,\\s*(${COLOR_NUM})%)\\s*\\)$`, "i");
const RGB_SPACE = new RegExp(`^rgb\\(\\s*(?:(${COLOR_NUM})\\s+(${COLOR_NUM})\\s+(${COLOR_NUM})|(${COLOR_NUM})%\\s+(${COLOR_NUM})%\\s+(${COLOR_NUM})%)(?:\\s*\\/\\s*(${COLOR_ALPHA}))?\\s*\\)$`, "i");
const HSL_COMMA = new RegExp(`^hsl\\(\\s*(${COLOR_NUM})(?:deg)?\\s*,\\s*(${COLOR_NUM})%\\s*,\\s*(${COLOR_NUM})%\\s*\\)$`, "i");
const HSL_SPACE = new RegExp(`^hsl\\(\\s*(${COLOR_NUM})(?:deg)?\\s+(${COLOR_NUM})%\\s+(${COLOR_NUM})%(?:\\s*\\/\\s*(${COLOR_ALPHA}))?\\s*\\)$`, "i");
const FLAT_FILE_PATTERN = /^[\w-]+(\.[\w-]+)*$/;
const IMAGE_FILE_PATTERN = /^[\w-]+(\.[\w-]+)*\.(?:webp|png|jpg)$/;
const CSS_FILE_PATTERN = /^[\w-]+(\.[\w-]+)*\.css$/;
const isReservedKey = (k) => k === "prototype" || k in {};
const isAlignedStep = (v, step) => { const q = v / step; return Number.isFinite(q) && Math.abs(q - Math.round(q)) <= 1e-9; };
const inRange = (s, max) => s !== undefined && Number(s) <= max;
const validAlpha = (a) => a === undefined || (a.endsWith("%") ? Number(a.slice(0, -1)) <= 100 : Number(a) <= 1);
function isSafeColor(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 48 || DANGEROUS_CSS_PATTERN.test(trimmed)) return false;
  if (HEX_COLOR_PATTERN.test(trimmed)) return true;
  const rgb = RGB_COMMA.exec(trimmed) ?? RGB_SPACE.exec(trimmed);
  if (rgb) return (rgb[1] ? inRange(rgb[1], 255) && inRange(rgb[2], 255) && inRange(rgb[3], 255) : inRange(rgb[4], 100) && inRange(rgb[5], 100) && inRange(rgb[6], 100)) && validAlpha(rgb[7]);
  const hsl = HSL_COMMA.exec(trimmed) ?? HSL_SPACE.exec(trimmed);
  return Boolean(hsl && inRange(hsl[1], 360) && inRange(hsl[2], 100) && inRange(hsl[3], 100) && validAlpha(hsl[4]));
}
const encodedPath = (value) => value.split("/").map(encodeURIComponent).join("/");
export { normalizeLocale };

export function parseManifest(source, label = "world.json") {
  if (Buffer.byteLength(source) > MAX_FILE_BYTES) throw new MetadataError(`${label} exceeds 256 KiB`);
  let value;
  try { value = JSON.parse(source); }
  catch { throw new MetadataError(`Invalid ${label}`); }
  if (!isPlainObject(value)) throw new MetadataError(`Expected a JSON object in ${label}`);
  return value;
}

/** Partitions root companion plugin and immediate `plugins/<dir>/` bundled child plugins. */
export function partitionWorldPlugins(files) {
  const packages = new Map();
  const root = new Map();
  for (const [name, value] of files) {
    if (!name.startsWith("plugins/")) {
      root.set(name, value);
      continue;
    }
    const rest = name.slice("plugins/".length);
    const slash = rest.indexOf("/");
    if (slash <= 0) throw new MetadataError("Expected a plugin directory under plugins/");
    const prefix = `plugins/${rest.slice(0, slash)}/`;
    if (!packages.has(prefix)) packages.set(prefix, new Map());
    packages.get(prefix).set(rest.slice(slash + 1), value);
  }
  if (packages.size > 32) throw new MetadataError("World exceeds the 32 bundled plugin limit");
  for (const [prefix, subset] of packages) {
    if (!subset.has("plugin.json")) throw new MetadataError(`Bundled plugin ${prefix.slice(0, -1)} is missing plugin.json`);
    for (const file of subset.keys()) {
      if (file === "world.json" || file === "theme.json" || file.startsWith("plugins/")) {
        throw new MetadataError(`Unexpected ${file} in bundled plugin ${prefix.slice(0, -1)}`);
      }
      if (file !== "plugin.json" && /(^|\/)plugin\.json$/.test(file)) {
        throw new MetadataError(`Nested plugin.json is not allowed in bundled plugin ${prefix.slice(0, -1)}`);
      }
    }
  }
  const ordered = new Map();
  if (root.has("plugin.json")) ordered.set("", root);
  for (const prefix of [...packages.keys()].sort()) ordered.set(prefix, packages.get(prefix));
  return ordered;
}

function validateThemeSettingSpec(key, spec, targets) {
  if (!SETTING_KEY_PATTERN.test(key) || isReservedKey(key)) throw new MetadataError(`Invalid theme setting key "${key}"`);
  if (!isPlainObject(spec)) throw new MetadataError(`Theme setting "${key}" must be an object`);
  const baseKeys = ["type", "label", "description", "cssVar", "attr", "default"];
  const extraByType = { boolean: [], number: ["min", "max", "step", "unit"], enum: ["options", "optionLabels"], color: [] };
  if (typeof spec.type !== "string" || !Object.hasOwn(extraByType, spec.type)) throw new MetadataError(`Invalid theme setting type for "${key}"`);
  const allowed = new Set([...baseKeys, ...extraByType[spec.type]]);
  for (const k of Object.keys(spec)) if (!allowed.has(k)) throw new MetadataError(`Unexpected field "${k}" in theme setting "${key}"`);
  parseLocalizedMap(spec.label, `theme setting ${key} label`, true, 200);
  if (spec.description !== undefined) parseLocalizedMap(spec.description, `theme setting ${key} description`, true, 4000);
  const hasVar = spec.cssVar !== undefined, hasAttr = spec.attr !== undefined;
  if (hasVar === hasAttr) throw new MetadataError(`Theme setting "${key}" must declare exactly one of cssVar or attr`);
  if (hasVar && (typeof spec.cssVar !== "string" || !THEME_VAR_PATTERN.test(spec.cssVar))) throw new MetadataError(`Invalid cssVar in theme setting "${key}"`);
  if (hasAttr && (typeof spec.attr !== "string" || !THEME_ATTR_PATTERN.test(spec.attr))) throw new MetadataError(`Invalid attr in theme setting "${key}"`);
  const target = hasVar ? spec.cssVar : spec.attr;
  if (targets.has(target)) throw new MetadataError(`Duplicate theme setting target "${target}"`);
  targets.add(target);
  if (spec.type === "boolean") {
    if (typeof spec.default !== "boolean") throw new MetadataError(`Theme setting "${key}" default must be boolean`);
  } else if (spec.type === "number") {
    if (typeof spec.min !== "number" || !Number.isFinite(spec.min) || typeof spec.max !== "number" || !Number.isFinite(spec.max) || spec.min > spec.max) {
      throw new MetadataError(`Invalid numeric range in theme setting "${key}"`);
    }
    if (typeof spec.default !== "number" || !Number.isFinite(spec.default) || spec.default < spec.min || spec.default > spec.max) {
      throw new MetadataError(`Invalid default in theme setting "${key}"`);
    }
    if (spec.step !== undefined && (typeof spec.step !== "number" || !Number.isFinite(spec.step) || spec.step <= 0 || !isAlignedStep(spec.default, spec.step))) {
      throw new MetadataError(`Invalid step in theme setting "${key}"`);
    }
    if (spec.unit !== undefined && (typeof spec.unit !== "string" || !ALLOWED_UNITS.has(spec.unit))) {
      throw new MetadataError(`Invalid unit in theme setting "${key}"`);
    }
  } else if (spec.type === "enum") {
    if (!Array.isArray(spec.options) || !spec.options.length || spec.options.length > 32 || spec.options.some((o) => typeof o !== "string" || !ENUM_OPT_PATTERN.test(o))) {
      throw new MetadataError(`Invalid enum options in theme setting "${key}"`);
    }
    const seen = new Set(spec.options);
    if (seen.size !== spec.options.length) throw new MetadataError(`Duplicate enum options in theme setting "${key}"`);
    if (typeof spec.default !== "string" || !seen.has(spec.default)) throw new MetadataError(`Invalid enum default in theme setting "${key}"`);
    if (spec.optionLabels !== undefined) {
      if (!isPlainObject(spec.optionLabels)) throw new MetadataError(`Invalid optionLabels in theme setting "${key}"`);
      for (const [opt, labels] of Object.entries(spec.optionLabels)) {
        if (!seen.has(opt)) throw new MetadataError(`Unknown option "${opt}" in theme setting "${key}"`);
        parseLocalizedMap(labels, `theme setting ${key} optionLabels.${opt}`, true, 200);
      }
    }
  } else if (!isSafeColor(spec.default)) {
    throw new MetadataError(`Invalid color default in theme setting "${key}"`);
  }
}

/** Validates a Covel 0.1+ theme.json manifest paired with theme.css. */
export function validateThemeManifest(source, hasFile) {
  const manifest = typeof source === "string" ? parseManifest(source, "theme.json") : source;
  if (!isPlainObject(manifest)) throw new MetadataError("Invalid theme.json");
  parseLocalizedMap(manifest.title, "theme title", true, 200);
  if (manifest.modes !== undefined) {
    if (!Array.isArray(manifest.modes) || !manifest.modes.length || manifest.modes.some((m) => m !== "dark" && m !== "light")) {
      throw new MetadataError("Invalid theme modes");
    }
  }
  if (manifest.settings !== undefined) {
    if (!isPlainObject(manifest.settings)) throw new MetadataError("Invalid theme settings");
    const entries = Object.entries(manifest.settings);
    if (entries.length > 32) throw new MetadataError("Too many theme settings");
    const targets = new Set();
    for (const [key, spec] of entries) validateThemeSettingSpec(key, spec, targets);
  }
  if (!hasFile("theme.css")) throw new MetadataError("Missing theme.css beside theme.json");
  return manifest;
}

/** World ID: the world's folder name (or repository name for a root world). */
export function worldId(manifest, packagePath, repoName) {
  const dirId = packagePath ? packagePath.split("/").at(-1) : repoName;
  const id = manifest.id ?? dirId;
  if (typeof id !== "string" || !WORLD_ID_PATTERN.test(id)) {
    throw new MetadataError(manifest.id === undefined ? "World directory name is not a valid world id" : "Invalid world id");
  }
  return { id, mismatch: manifest.id !== undefined && Boolean(packagePath) && dirId !== manifest.id };
}

/** Collects every local file referenced by world.json (cover, style, cast images, and settings `{ file }` / `{ image }`). */
export function inspectWorldReferences(manifest) {
  const files = new Set();
  const locales = new Set();
  if (manifest.cover !== undefined) {
    if (typeof manifest.cover !== "string" || !IMAGE_FILE_PATTERN.test(manifest.cover)) throw new MetadataError("Invalid world cover filename");
    files.add(manifest.cover);
  }
  if (manifest.style !== undefined) {
    if (typeof manifest.style !== "string" || !CSS_FILE_PATTERN.test(manifest.style)) throw new MetadataError("Invalid world style filename");
    files.add(manifest.style);
  }
  if (manifest.theme !== undefined) {
    if (typeof manifest.theme !== "string" || !THEME_ID_PATTERN.test(manifest.theme) || manifest.theme === "follow" || isReservedKey(manifest.theme)) {
      throw new MetadataError("Invalid or reserved world theme id");
    }
  }
  if (manifest.themeSettings !== undefined) {
    if (!isPlainObject(manifest.themeSettings)) throw new MetadataError("Invalid world themeSettings");
    const entries = Object.entries(manifest.themeSettings);
    if (entries.length > 32) throw new MetadataError("Too many world themeSettings");
    for (const [key, value] of entries) {
      if (!SETTING_KEY_PATTERN.test(key) || isReservedKey(key)) throw new MetadataError(`Invalid world themeSettings key "${key}"`);
      const valid = typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && (ENUM_OPT_PATTERN.test(value) || isSafeColor(value)));
      if (!valid) throw new MetadataError(`Invalid world themeSettings value for "${key}"`);
    }
  }
  if (manifest.cast !== undefined) {
    if (!Array.isArray(manifest.cast) || manifest.cast.length > 8) throw new MetadataError("Invalid world cast list");
    for (const member of manifest.cast) {
      if (!isPlainObject(member)) throw new MetadataError("Invalid cast entry");
      const keys = Object.keys(member);
      if (keys.some((k) => k !== "name" && k !== "image")) throw new MetadataError("Unexpected field in world cast entry");
      parseLocalizedMap(member.name, "cast name", true, 200);
      if (typeof member.image !== "string" || !IMAGE_FILE_PATTERN.test(member.image)) {
        throw new MetadataError("Invalid cast image reference");
      }
      files.add(member.image);
    }
  }
  const walkSettings = (node, depth = 0) => {
    if (!node || typeof node !== "object" || depth > 24) return;
    if (Array.isArray(node)) { node.forEach((item) => walkSettings(item, depth + 1)); return; }
    const keys = Object.keys(node);
    if (Object.hasOwn(node, "image") && keys.length === 1) {
      if (typeof node.image !== "string" || !IMAGE_FILE_PATTERN.test(node.image)) throw new MetadataError("Invalid settings image reference");
      files.add(node.image);
      return;
    }
    if (Object.hasOwn(node, "file")) {
      if (keys.length !== 1 || !isPlainObject(node.file)) throw new MetadataError("Settings file reference must be an object with only a file map");
      const entries = Object.entries(node.file);
      if (!entries.length) throw new MetadataError("Settings file map must not be empty");
      for (const [lang, fname] of entries) {
        const locale = normalizeLocale(lang);
        if (!locale) throw new MetadataError(`Invalid locale "${lang}" in settings file map`);
        if (typeof fname !== "string" || !FLAT_FILE_PATTERN.test(fname)) throw new MetadataError(`Unsafe or invalid world file reference: ${String(fname)}`);
        locales.add(locale);
        files.add(fname);
      }
      return;
    }
    for (const child of Object.values(node)) walkSettings(child, depth + 1);
  };
  if (manifest.settings !== undefined) {
    if (!isPlainObject(manifest.settings)) throw new MetadataError("Invalid world settings object");
    for (const [pluginKey, pluginSettings] of Object.entries(manifest.settings)) {
      if (!isPlainObject(pluginSettings)) throw new MetadataError(`Invalid settings object for ${pluginKey}`);
    }
    walkSettings(manifest.settings);
  }
  return { files: [...files], locales: [...locales] };
}

/** Validates Covel 0.1+ runtime world.json fields without requiring catalog release metadata (e.g. version). */
export function validateCovelWorldManifest(manifest, hasFile) {
  const titles = parseLocalizedMap(manifest.title, "title", true, 200);
  const summaries = parseLocalizedMap(manifest.summary, "summary", false, 4000);
  const isExt = manifest.extends !== undefined;
  if (manifest.main !== undefined && !text(manifest.main, 120)) throw new MetadataError("Invalid world main plugin");
  if (manifest.first !== undefined && !text(manifest.first, 120)) throw new MetadataError("Invalid world first plugin");
  if (manifest.plugins !== undefined) {
    if (!Array.isArray(manifest.plugins) || manifest.plugins.some((p) => typeof p !== "string" || !p.trim())) {
      throw new MetadataError("World plugins must be a list of non-empty plugin ids");
    }
  }
  if (isExt) {
    if (typeof manifest.extends !== "string" || !EXTENDS_PATTERN.test(manifest.extends)) throw new MetadataError("Invalid world extends id");
  } else {
    if (!text(manifest.main, 120)) throw new MetadataError("World must declare main or extends");
    if (!Array.isArray(manifest.plugins)) throw new MetadataError("World must declare a plugins list");
  }
  const refs = inspectWorldReferences(manifest);
  const problems = [];
  for (const rel of refs.files) {
    if (!hasFile(rel)) { problems.push("missing-file"); break; }
  }
  if (hasFile("theme.json") && !hasFile("theme.css")) problems.push("missing-theme-css");
  const locales = [...new Set([...Object.keys(titles), ...Object.keys(summaries), ...refs.locales])].sort().slice(0, 20);
  return { titles, summaries, locales, problems };
}

export function validateWorldStructure(manifest, hasFile) {
  const { titles, summaries, locales, problems } = validateCovelWorldManifest(manifest, hasFile);
  if (manifest.version !== undefined && (typeof manifest.version !== "string" || manifest.version.length > 100)) {
    throw new MetadataError("Version exceeds 100 characters");
  }
  const version = typeof manifest.version === "string" ? manifest.version : null;
  if (!version || !semver.valid(version)) problems.push("invalid-version");
  let covelVersion = null;
  if (manifest.covel !== undefined) {
    const raw = text(manifest.covel, 200);
    if (!raw || !semver.validRange(raw)) problems.push("invalid-compatibility");
    else covelVersion = raw;
  }
  return { titles, summaries, version, covelVersion, locales, problems };
}

export function findWorlds(tree) {
  const files = new Map();
  for (const file of tree) {
    if (file.type !== "blob" || !/^100(644|755)$/.test(file.mode) || !safePath(file.path) || file.path.split("/").some((part) => [".git", "node_modules"].includes(part))) continue;
    if (files.has(file.path)) throw new MetadataError("Duplicate Git file path");
    files.set(file.path, file);
  }
  return [...files.keys()]
    .filter((name) => /(^|\/)world\.json$/.test(name))
    .filter((name) => !name.split("/").some((part) => part === "vendor"))
    .sort()
    .map((manifestPath) => ({
      manifestPath,
      path: manifestPath === "world.json" ? "" : manifestPath.slice(0, -"/world.json".length),
      files,
    }));
}

export function candidate(repo, { config, discovery, packagePath = null, commitSha = null, sourceTreeHash = null, problems = [], fetchedAt = null }) {
  const repositoryId = discovery === "local" ? null : repo.id;
  github.repositoryPath(repo.full_name);
  const url = `https://github.com/${repo.full_name}`;
  const ref = repo.default_branch || "main";
  const suffix = packagePath ? `/${encodedPath(packagePath)}` : "";
  return {
    key: packageKey(repositoryId, "worlds", packagePath), kind: "worlds",
    id: (packagePath?.split("/").at(-1) || repo.name || repo.full_name.split("/")[1]).slice(0, 200),
    name: (packagePath?.split("/").at(-1) || repo.name || repo.full_name.split("/")[1]).slice(0, 200),
    description: text(repo.description) ?? "", repositoryId,
    ownerId: Number.isSafeInteger(repo.owner?.id) && repo.owner.id > 0 ? repo.owner.id : null,
    repository: repo.full_name, repositoryUrl: url,
    author: repo.owner?.login ?? repo.full_name.split("/")[0], path: packagePath,
    sourceRef: { type: "branch", name: ref }, commitSha, sourceTreeHash,
    contentHash: null, hashScheme: null, version: null, covelVersion: null, pluginPreset: null,
    license: text(repo.license?.spdx_id, 200) === "NOASSERTION" ? null : text(repo.license?.spdx_id, 200),
    category: "other", tags: [], locales: [], translations: {},
    official: config.officialRepositories.some((name) => name.toLowerCase() === repo.full_name.toLowerCase()),
    discovery, fork: repo.fork === true, status: repo.archived ? "archived" : "pending", problems,
    stars: Number.isSafeInteger(repo.stargazers_count) && repo.stargazers_count >= 0 ? repo.stargazers_count : null,
    downloadRequests: null, releasePublishedAt: null, firstSeenAt: null, contentChangedAt: null, fetchedAt,
    installUrl: null, pinnedUrl: null,
    readmeUrl: `${url}/tree/${encodeURIComponent(commitSha ?? ref)}${suffix}`,
  };
}

export function normalizeWorld(source, item, repo, options) {
  const manifest = parseManifest(source);
  const { id, mismatch } = worldId(manifest, item.path, repo.name || repo.full_name.split("/")[1]);
  const prefix = item.path ? `${item.path}/` : "";
  const { titles, summaries, version, covelVersion, locales, problems } = validateWorldStructure(manifest, (rel) => item.files.has(`${prefix}${rel}`));
  if (mismatch) problems.push("directory-id-mismatch");
  const entry = candidate(repo, { ...options, packagePath: item.path });
  const tags = Array.isArray(manifest.tags) ? [...new Set(manifest.tags.map((tag) => text(tag, 100)).filter(Boolean))].slice(0, 50) : [];
  const primaryLocale = locales.includes("en-US") ? "en-US" : locales[0];
  const name = (primaryLocale ? titles[primaryLocale] : null) ?? Object.values(titles)[0] ?? id;
  const description = (primaryLocale ? summaries[primaryLocale] : null) ?? Object.values(summaries)[0] ?? entry.description;
  const translations = {};
  for (const locale of locales) {
    if (locale === primaryLocale) continue;
    const tName = titles[locale], tDesc = summaries[locale];
    if (tName || tDesc) translations[locale] = { ...(tName ? { name: tName } : {}), ...(tDesc ? { description: tDesc } : {}) };
  }
  Object.assign(entry, {
    id, name, description, version, covelVersion,
    author: text(typeof manifest.author === "string" ? manifest.author : manifest.author?.name, 200) ?? entry.author,
    license: text(manifest.license, 200) ?? entry.license,
    pluginPreset: text(manifest.main, 200) ?? (manifest.extends ? `extends:${manifest.extends}` : null),
    locales, translations, tags,
    category: text(manifest.category, 80) && CATEGORIES.includes(manifest.category)
      ? manifest.category
      : CATEGORIES.find((category) => tags.includes(category)) ?? "other",
    status: repo.archived ? "archived" : problems.length ? "pending" : "indexed",
    problems,
    readmeUrl: item.files.has(`${prefix}README.md`)
      ? `${entry.repositoryUrl}/blob/${encodeURIComponent(entry.commitSha ?? entry.sourceRef.name)}/${encodedPath(`${prefix}README.md`)}`
      : entry.readmeUrl,
  });
  if (entry.status === "indexed") {
    const suffix = item.path ? `/${encodedPath(item.path)}` : "";
    entry.installUrl = `${entry.repositoryUrl}/tree/${encodeURIComponent(entry.sourceRef.name)}${suffix}`;
    entry.pinnedUrl = entry.commitSha ? `${entry.repositoryUrl}/tree/${entry.commitSha}${suffix}` : null;
    entry.github = repo.full_name;
    entry.ref = entry.commitSha ?? entry.sourceRef.name;
  }
  return { entry };
}

export async function extractWorlds({ repo, tree, read, config, discovery, commitSha = null, fetchedAt = null }) {
  const items = findWorlds(tree);
  if (items.length > config.maxWorldsPerRepository) throw new github.GitHubError(`${repo.full_name}: world count exceeds the configured limit`);
  const entries = [];
  const issues = [];
  for (const item of items) {
    let sourceTreeHash = null;
    if (discovery !== "local") {
      try { sourceTreeHash = fingerprintTree(tree, item.path); }
      catch { throw new github.GitHubError(`${repo.full_name}: invalid package tree`); }
    }
    const options = { config, discovery, commitSha, sourceTreeHash, fetchedAt };
    const prefix = item.path ? `${item.path}/` : "";
    try {
      const hasFile = (rel) => item.files.has(`${prefix}${rel}`);
      if (hasFile("theme.json")) validateThemeManifest(await read(item.files.get(`${prefix}theme.json`)), hasFile);
      const worldFiles = new Map();
      for (const [fullPath, meta] of item.files) if (fullPath.startsWith(prefix)) worldFiles.set(fullPath.slice(prefix.length), meta);
      const seenPluginIds = new Set();
      for (const [pluginPrefix, subset] of partitionWorldPlugins(worldFiles)) {
        const label = (name) => `${pluginPrefix}${name}`;
        const hasChildFile = (rel) => subset.has(rel);
        const pluginRaw = parseJsonObject(await read(subset.get("plugin.json")), label("plugin.json"));
        if (pluginRaw.scope === "host") throw new MetadataError(`Bundled ${label("plugin.json")} cannot declare host scope; host plugins must be standalone`);
        const pkg = hasChildFile("package.json") ? parseJsonObject(await read(subset.get("package.json")), label("package.json")) : null;
        const companion = validateCovelPluginManifest(pluginRaw, pkg, hasChildFile);
        if (companion.problems.length) throw new MetadataError(`Companion ${label("plugin.json")} failed validation: ${companion.problems.join(", ")}`);
        if (seenPluginIds.has(companion.id)) throw new MetadataError(`Duplicate bundled plugin id: ${companion.id}`);
        seenPluginIds.add(companion.id);
        validatePluginSandboxBytes(subset);
      }
      const { entry } = normalizeWorld(await read(item.files.get(item.manifestPath)), item, repo, options);
      entries.push(entry);
      for (const problem of entry.problems) issues.push({ repository: repo.full_name, path: item.path, message: problem });
    } catch (error) {
      if (!(error instanceof MetadataError)) throw error;
      entries.push(candidate(repo, { ...options, packagePath: item.path, problems: ["invalid-manifest"] }));
      issues.push({ repository: repo.full_name, path: item.path, message: error.message });
    }
  }
  if (!items.length) entries.push(candidate(repo, { config, discovery, commitSha, fetchedAt, problems: ["missing-manifest"] }));
  return { entries, issues };
}
