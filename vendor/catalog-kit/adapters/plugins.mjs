import semver from "semver";
import path from "node:path";
import { MetadataError, GitHubError, MAX_FILE_BYTES, repositoryPath } from "../src/github.mjs";
import { packageKey, safePath, fingerprintTree } from "../src/hash.mjs";
import { parseManifest as parseWorldManifest, validateCovelWorldManifest, validateThemeManifest } from "./worlds.mjs";

const CATEGORIES = ["narrative", "gameplay", "world", "media", "tools", "authoring", "other"];
const text = (value, max = 4000) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
const LOCALE_PATTERN = /^[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-(?:[A-Z]{2}|[0-9]{3}))?$/;
// Covel 0.1+ plugin ID (`<namespace>.<name>`), never `official.*` for external packs.
const PLUGIN_ID_PATTERN = /^[a-z0-9-]+\.[a-z0-9-]+$/;
const CONTRACT_PATTERN = /^[a-z][a-z0-9-]*@\d+$/;
const SANDBOX_FILE_PATTERN = /\.[cm]?[jt]s$|^texts\/.*\.(json|md)$/;
export const DEFAULT_PLUGIN_ENTRY = "index.ts";
/** Exact byte budget enforced by Covel's QuickJS sandbox snapshot (`cli/sandbox/limits.ts`). */
export const MAX_SANDBOX_BYTES = 1_000_000;

export const normalizeLocale = (raw) => {
  const tag = text(raw, 30);
  if (!tag || !LOCALE_PATTERN.test(tag)) return null;
  if (tag === "en") return "en-US";
  if (tag === "zh") return "zh-CN";
  return tag;
};

export function parseJsonObject(source, label = "plugin.json") {
  if (Buffer.byteLength(source) > MAX_FILE_BYTES) throw new MetadataError(`${label} exceeds 256 KiB`);
  let value;
  try { value = JSON.parse(source); }
  catch { throw new MetadataError(`Invalid ${label}`); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new MetadataError(`${label} must be a JSON object`);
  return value;
}

export const parseManifest = (source) => parseJsonObject(source, "plugin.json");

function parseLocalizedMap(raw, label, required = false, max = 4000) {
  if (raw === undefined) {
    if (required) throw new MetadataError(`Missing ${label}`);
    return {};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new MetadataError(`Invalid ${label}`);
  const out = {};
  for (const [key, val] of Object.entries(raw)) {
    const locale = normalizeLocale(key);
    const cleaned = text(val, max);
    if (!locale || !cleaned) throw new MetadataError(`Invalid localized text in ${label}`);
    out[locale] = cleaned;
  }
  if (required && !Object.keys(out).length) throw new MetadataError(`Missing localized text in ${label}`);
  return out;
}

export function pluginId(manifest) {
  if (typeof manifest.id !== "string" || !PLUGIN_ID_PATTERN.test(manifest.id) || manifest.id.length > 64) {
    throw new MetadataError("Invalid plugin id (expected <namespace>.<name>)");
  }
  if (manifest.id.startsWith("official.")) throw new MetadataError("External plugin id cannot use the official. prefix");
  return manifest.id;
}

export function findPackages(tree) {
  const files = new Map();
  for (const file of tree) {
    if (file.type !== "blob" || !/^100(644|755)$/.test(file.mode) || !safePath(file.path) || file.path.split("/").some((part) => [".git", "node_modules"].includes(part))) continue;
    if (files.has(file.path)) throw new GitHubError("Duplicate Git path in package tree");
    files.set(file.path, file);
  }
  return [...files.keys()]
    .filter((file) => path.posix.basename(file) === "plugin.json")
    .filter((file) => !file.split("/").some((part) => part === "vendor"))
    .map((file) => ({ path: path.posix.dirname(file) === "." ? "" : path.posix.dirname(file), files }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export function githubUrl(repository, kind, ref, packagePath = "") {
  const suffix = packagePath ? `/${packagePath.split("/").map(encodeURIComponent).join("/")}` : "";
  return `https://github.com/${repository}/${kind}/${encodeURIComponent(ref)}${suffix}`;
}

export function candidate(repo, { config, discovery, packagePath = null, commitSha = null, sourceTreeHash = null, fetchedAt = null, problems = [] }) {
  repositoryPath(repo.full_name);
  const repositoryId = discovery === "local" ? null : repo.id;
  return {
    key: packageKey(repositoryId, "plugins", packagePath), kind: "plugins",
    id: (packagePath?.split("/").at(-1) || repo.name || repo.full_name.split("/")[1]).slice(0, 200),
    name: (packagePath?.split("/").at(-1) || repo.name || repo.full_name.split("/")[1]).slice(0, 200),
    description: text(repo.description) ?? "",
    repositoryId, ownerId: Number.isSafeInteger(repo.owner?.id) && repo.owner.id > 0 ? repo.owner.id : null,
    repository: repo.full_name, repositoryUrl: `https://github.com/${repo.full_name}`, author: repo.owner?.login ?? repo.full_name.split("/")[0], path: packagePath,
    sourceRef: { type: "branch", name: repo.default_branch || "main" }, commitSha, sourceTreeHash, contentHash: null, hashScheme: null,
    version: null, covelVersion: null, license: repo.license?.spdx_id === "NOASSERTION" ? null : text(repo.license?.spdx_id, 200),
    category: "other", tags: [], locales: [], translations: {},
    official: config.officialRepositories.some((name) => name.toLowerCase() === repo.full_name.toLowerCase()), discovery, fork: repo.fork === true,
    status: repo.archived ? "archived" : "pending", problems,
    stars: Number.isSafeInteger(repo.stargazers_count) && repo.stargazers_count >= 0 ? repo.stargazers_count : null,
    downloadRequests: null, releasePublishedAt: null, firstSeenAt: null, contentChangedAt: null, fetchedAt,
    installUrl: null, pinnedUrl: null, readmeUrl: githubUrl(repo.full_name, "tree", commitSha ?? repo.default_branch ?? "main", packagePath ?? ""),
  };
}

/** Validates Covel 0.1+ plugin.json runtime structure without requiring catalog version/covel fields. */
export function validateCovelPluginManifest(manifest, pkg, hasFile) {
  const problems = [];
  const id = pluginId(manifest);
  const titles = parseLocalizedMap(manifest.title, "title", true, 200);
  const summaries = parseLocalizedMap(manifest.summary, "summary", true, 4000);
  if (manifest.uses !== undefined) {
    if (!Array.isArray(manifest.uses) || manifest.uses.some((c) => typeof c !== "string" || !CONTRACT_PATTERN.test(c))) {
      throw new MetadataError("Invalid uses contract list");
    }
  }
  if (!hasFile(DEFAULT_PLUGIN_ENTRY)) problems.push("missing-entry");
  if (hasFile("theme.json") && !hasFile("theme.css")) problems.push("missing-theme-css");
  if (pkg) {
    if (pkg.type !== "module") problems.push("invalid-package");
    for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      if (pkg[field] && (typeof pkg[field] !== "object" || Object.keys(pkg[field]).length)) problems.push("requires-build");
    }
  }
  return { id, titles, summaries, problems };
}

function validateManifestFields(manifest, pkg, hasFile) {
  const { id, titles, summaries, problems } = validateCovelPluginManifest(manifest, pkg, hasFile);
  if (manifest.version !== undefined && (typeof manifest.version !== "string" || manifest.version.length > 100)) {
    throw new MetadataError("Version must be a string of at most 100 characters");
  }
  const version = typeof manifest.version === "string" ? manifest.version : null;
  if (!version || !semver.valid(version)) problems.push("invalid-version");
  const covel = text(manifest.covel, 200);
  if (!covel || !semver.validRange(covel)) problems.push("missing-compatibility");
  return { id, titles, summaries, version, covel, problems };
}

/** Verifies total QuickJS sandbox code + texts bytes stay within Covel's 1,000,000-byte limit. */
export function validatePluginSandboxBytes(files) {
  let bytes = 0;
  for (const [name, file] of files) {
    if (!SANDBOX_FILE_PATTERN.test(name)) continue;
    const data = file instanceof Uint8Array ? file : file?.data;
    const size = data ? data.byteLength : file?.size;
    if (typeof size !== "number") continue;
    bytes += size;
    if (bytes > MAX_SANDBOX_BYTES) throw new MetadataError(`Plugin code and texts exceed Covel's ${MAX_SANDBOX_BYTES}-byte sandbox limit`);
  }
}

export async function extractPlugins({ repo, tree, read, config, discovery, commitSha = null, fetchedAt = null, overrides = [] }) {
  const items = findPackages(tree);
  if (items.length > config.maxPluginsPerRepository) throw new GitHubError(`${repo.full_name}: package count exceeds configured limit`);
  const entries = [], issues = [];
  for (const item of items) {
    const sourceTreeHash = discovery === "local" ? null : fingerprintTree(tree, item.path);
    const entry = candidate(repo, { config, discovery, packagePath: item.path, commitSha, sourceTreeHash, fetchedAt });
    const prefix = item.path ? `${item.path}/` : "";
    try {
      const hasFile = (rel) => item.files.has(`${prefix}${rel}`);
      const manifest = parseManifest(await read(item.files.get(`${prefix}plugin.json`)));
      const pkg = hasFile("package.json") ? parseJsonObject(await read(item.files.get(`${prefix}package.json`)), "package.json") : null;
      const { id, titles, summaries, version, covel, problems } = validateManifestFields(manifest, pkg, hasFile);
      if (hasFile("theme.json")) validateThemeManifest(await read(item.files.get(`${prefix}theme.json`)), hasFile);
      if (hasFile("world.json")) {
        const companion = validateCovelWorldManifest(parseWorldManifest(await read(item.files.get(`${prefix}world.json`))), hasFile);
        if (companion.problems.length) throw new MetadataError(`Companion world.json failed validation: ${companion.problems.join(", ")}`);
      }
      const sandboxSizes = new Map();
      for (const [fullPath, meta] of item.files) {
        if (!fullPath.startsWith(prefix)) continue;
        sandboxSizes.set(fullPath.slice(prefix.length), meta);
      }
      validatePluginSandboxBytes(sandboxSizes);
      const license = text(manifest.license, 200) ?? text(pkg?.license, 200) ?? entry.license;
      if (!license || ["UNLICENSED", "NOASSERTION"].includes(license)) problems.push("missing-license");
      const legacy = overrides.find((o) => o.repository.toLowerCase() === entry.repositoryUrl.toLowerCase() && o.path === item.path);
      const tags = Array.isArray(manifest.tags) ? [...new Set(manifest.tags.map((v) => text(v, 100)).filter(Boolean))].slice(0, 50) : [];
      const category = text(manifest.category, 80) && CATEGORIES.includes(manifest.category)
        ? manifest.category
        : CATEGORIES.find((c) => tags.includes(c) || (repo.topics ?? []).includes(`covel-plugin-${c}`)) ?? legacy?.category ?? "other";
      const author = text(typeof manifest.author === "string" ? manifest.author : manifest.author?.name, 200) ?? entry.author;
      const textLocales = [...item.files.keys()]
        .filter((f) => f.startsWith(`${prefix}texts/`) && /\/texts\.json$/.test(f))
        .map((f) => normalizeLocale(f.slice(`${prefix}texts/`.length).split("/")[0]))
        .filter(Boolean);
      const locales = [...new Set([...Object.keys(titles), ...Object.keys(summaries), ...textLocales])].sort().slice(0, 30);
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
        id, name, description, author, version, covelVersion: covel, license, tags, category, locales, translations,
        problems, status: repo.archived ? "archived" : problems.length ? "pending" : "indexed",
        ...(legacy ? { legacyMetadata: { covelVersion: legacy.covelVersion ?? null, notes: text(legacy.notes) ?? "" } } : {}),
      });
      const readme = [`${prefix}README.md`, "README.md"].find((file) => item.files.has(file));
      if (readme) entry.readmeUrl = githubUrl(repo.full_name, "blob", commitSha ?? entry.sourceRef.name, readme);
      if (entry.status === "indexed") {
        entry.installUrl = githubUrl(repo.full_name, "tree", entry.sourceRef.name, item.path);
        entry.pinnedUrl = commitSha ? githubUrl(repo.full_name, "tree", commitSha, item.path) : null;
        entry.github = repo.full_name;
        entry.ref = commitSha ?? entry.sourceRef.name;
      }
    } catch (error) {
      if (!(error instanceof MetadataError)) throw error;
      entry.problems.push("invalid-manifest");
      issues.push({ repository: repo.full_name, path: item.path, message: error.message });
    }
    entries.push(entry);
    for (const problem of entry.problems) issues.push({ repository: repo.full_name, path: item.path, message: problem });
  }
  if (!items.length) entries.push(candidate(repo, { config, discovery, commitSha, fetchedAt, problems: ["missing-manifest"] }));
  return { entries, issues };
}

/** Validates a Covel 0.1+ sandboxed plugin archive statically without executing code. */
export function validatePluginPackage(files, entry) {
  const source = (name) => {
    const file = files.get(name);
    const bytes = file instanceof Uint8Array ? file : file?.data;
    if (!bytes) throw new MetadataError(`Missing ${name} at ZIP root`);
    return Buffer.from(bytes).toString("utf8");
  };
  if (files.has("PLUGIN.md")) throw new MetadataError("Legacy PLUGIN.md packages are no longer supported");
  const hasFile = (rel) => files.has(rel);
  const manifest = parseManifest(source("plugin.json"));
  const pkg = hasFile("package.json") ? parseJsonObject(source("package.json"), "package.json") : null;
  const { id, version, covel, problems } = validateManifestFields(manifest, pkg, hasFile);
  if (problems.length || id !== entry.id || version !== entry.version || covel !== entry.covelVersion) {
    throw new MetadataError("Plugin manifest differs from its indexed revision or is incomplete");
  }
  if (!hasFile(DEFAULT_PLUGIN_ENTRY)) throw new MetadataError("Plugin is missing index.ts at ZIP root");
  validatePluginSandboxBytes(files);
  if (hasFile("theme.json")) validateThemeManifest(source("theme.json"), hasFile);
  if (hasFile("world.json")) {
    const companion = validateCovelWorldManifest(parseWorldManifest(source("world.json")), hasFile);
    if (companion.problems.length) throw new MetadataError(`Companion world.json failed validation: ${companion.problems.join(", ")}`);
  }
  for (const file of files.keys()) {
    if (file !== "plugin.json" && /(^|\/)plugin\.json$/.test(file)) throw new MetadataError("Nested plugin.json is not allowed in a single plugin archive");
  }
}
