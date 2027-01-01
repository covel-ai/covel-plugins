import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, rm, lstat } from "node:fs/promises";
import path from "node:path";
import { zip } from "fflate";
import { parseManifest as parseWorldManifest, partitionWorldPlugins, validateThemeManifest, validateWorldStructure } from "../adapters/worlds.mjs";
import { parseJsonObject, validateCovelPluginManifest, validatePluginSandboxBytes } from "../adapters/plugins.mjs";
import { fingerprintFiles, fingerprintTree, HASH_SCHEME, PACKAGER_VERSION, safePath, sha256 } from "./hash.mjs";
import { GitHubError, MetadataError } from "./github.mjs";

/** Aligned with Covel 0.1+ ZIP installer limits (`cli/zip.ts`). */
export const PACKAGING_LIMITS = Object.freeze({
  maxFiles: 500,
  maxFileBytes: 10 * 1024 * 1024,
  maxUnpackedBytes: 25 * 1024 * 1024,
  maxZipBytes: 20 * 1024 * 1024,
});
const MAX_ARCHIVE_PATH_LEN = 240;
const MAX_ARCHIVE_PATH_DEPTH = 16;
const canonicalRef = (value) => typeof value === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);

function packageFiles(tree, packagePath, limits) {
  if (packagePath !== "" && !safePath(packagePath)) throw new MetadataError("Invalid package directory");
  const prefix = packagePath ? `${packagePath}/` : "";
  const files = new Map();
  let total = 0;
  for (const file of tree) {
    if (!file.path.startsWith(prefix) || file.type === "tree") continue;
    const relative = file.path.slice(prefix.length);
    // A Git path can be valid on Linux but unsafe when imported on Windows or rejected by Covel's ZIP parser.
    if (!safePath(relative) || relative.length > MAX_ARCHIVE_PATH_LEN || relative.split("/").length > MAX_ARCHIVE_PATH_DEPTH || relative.split("/").some((part) => /[<>:"|?*]/.test(part) || /[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw new MetadataError("Archive contains an unsafe or nonportable path");
    if (file.type !== "blob" || !/^100(644|755)$/.test(file.mode) || !canonicalRef(file.sha)) throw new MetadataError("Archives cannot contain symlinks or submodules");
    if (!Number.isSafeInteger(file.size) || file.size < 0) throw new MetadataError("Git file is missing a valid size");
    if (file.size > limits.maxFileBytes) throw new MetadataError("Package exceeds archive file or byte limits");
    if (files.has(relative)) throw new MetadataError("Archive contains duplicate paths");
    files.set(relative, file);
    total += file.size;
    if (files.size > limits.maxFiles || total > limits.maxUnpackedBytes) throw new MetadataError("Package exceeds archive file or byte limits");
  }
  if (!files.size) throw new MetadataError("Package directory is empty");
  // A case-insensitive client must not receive two different files at one path.
  const folded = [...files.keys()].map((name) => name.normalize("NFC").toLowerCase());
  if (new Set(folded).size !== files.size) throw new MetadataError("Archive contains ambiguous case or Unicode paths");
  const filePaths = new Set(folded);
  for (const name of folded) {
    const parts = name.split("/");
    for (let count = 1; count < parts.length; count++) {
      if (filePaths.has(parts.slice(0, count).join("/"))) throw new MetadataError("Archive contains a file/directory path conflict");
    }
  }
  return [...files].sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}

function decodeBase64Strict(content) {
  const encoded = content.replace(/\s+/g, "");
  if (encoded.length % 4 !== 0) throw new MetadataError("Invalid blob base64");
  if (!encoded.length) return Buffer.alloc(0);
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
  const body = padding ? encoded.slice(0, -padding) : encoded;
  // Non-backtracking scan avoids V8 Irregexp stack overflow on multi-megabyte blobs.
  if (!body.length || /[^A-Za-z0-9+/]/.test(body)) throw new MetadataError("Invalid blob base64");
  if ((padding === 2 && !/[AQgw]/.test(body.at(-1))) || (padding === 1 && !/[AEIMQUYcgkosw048]/.test(body.at(-1)))) {
    throw new MetadataError("Invalid blob base64");
  }
  const data = Buffer.from(encoded, "base64");
  if (data.length !== (encoded.length / 4) * 3 - padding) throw new MetadataError("Invalid blob base64");
  return data;
}

async function bytesFor(get, repository, file, limits) {
  const blob = await get(`/repos/${repository}/git/blobs/${file.sha}`, {
    immutable: true,
    responseLimitBytes: Math.min(300 * 1024 * 1024, Math.ceil(file.size * 1.5) + 4096),
  });
  if (blob.encoding !== "base64" || typeof blob.content !== "string" || blob.content.length > Math.ceil(file.size * 1.5) + 100 || (blob.size !== undefined && blob.size !== file.size)) throw new MetadataError("Git blob encoding or size differs from its tree");
  const data = decodeBase64Strict(blob.content);
  if (data.length !== file.size || data.length > limits.maxFileBytes || data.length > limits.maxUnpackedBytes) throw new MetadataError("Git blob byte size does not match its tree");
  const objectHash = createHash(file.sha.length === 64 ? "sha256" : "sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
  if (objectHash !== file.sha) throw new MetadataError("Git blob content hash does not match its tree");
  return data;
}

export function validateWorldPackage(files, entry) {
  const content = (name) => { const value = files.get(name); return value instanceof Uint8Array ? value : value?.data; };
  const textOf = (name) => {
    const raw = content(name);
    if (!raw) throw new MetadataError(`Missing ${name} at ZIP root`);
    return Buffer.from(raw).toString("utf8");
  };
  if (files.has("world.yaml") && !files.has("world.json")) throw new MetadataError("Legacy world.yaml packages are no longer supported");
  const hasFile = (rel) => files.has(rel);
  const manifest = parseWorldManifest(textOf("world.json"));
  if ((manifest.id ?? entry.id) !== entry.id || manifest.version !== entry.version) {
    throw new MetadataError("World manifest differs from its indexed revision");
  }
  const { problems } = validateWorldStructure(manifest, hasFile);
  if (problems.length) throw new MetadataError(`World package failed validation: ${problems.join(", ")}`);
  if (hasFile("theme.json")) validateThemeManifest(textOf("theme.json"), hasFile);
  const seenPluginIds = new Set();
  for (const [pluginPrefix, subset] of partitionWorldPlugins(files)) {
    const label = (name) => `${pluginPrefix}${name}`;
    const hasChildFile = (rel) => subset.has(rel);
    const childText = (name) => {
      const raw = content(label(name));
      if (!raw) throw new MetadataError(`Missing ${label(name)} in archive`);
      return Buffer.from(raw).toString("utf8");
    };
    const pluginRaw = parseJsonObject(childText("plugin.json"), label("plugin.json"));
    if (pluginRaw.scope === "host") throw new MetadataError(`Bundled ${label("plugin.json")} cannot declare host scope; host plugins must be standalone`);
    const pkg = hasChildFile("package.json") ? parseJsonObject(childText("package.json"), label("package.json")) : null;
    const companion = validateCovelPluginManifest(pluginRaw, pkg, hasChildFile);
    if (companion.problems.length) throw new MetadataError(`Companion ${label("plugin.json")} failed validation: ${companion.problems.join(", ")}`);
    if (seenPluginIds.has(companion.id)) throw new MetadataError(`Duplicate bundled plugin id: ${companion.id}`);
    seenPluginIds.add(companion.id);
    validatePluginSandboxBytes(subset);
  }
  for (const file of files.keys()) {
    if (file !== "world.json" && /(^|\/)world\.json$/.test(file)) throw new MetadataError("Nested world.json is not allowed in a single world archive");
  }
}

/** No package-specific validator means no archive, rather than distributing a
 * syntactically valid ZIP that Covel cannot import. */
export function createPackager({ get, cacheDir, validatePackage, limits = PACKAGING_LIMITS, maxConcurrent = 2 }) {
  if (typeof get !== "function" || typeof validatePackage !== "function" || !cacheDir) throw new Error("Packager requires API, private cache and a package validator");
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) throw new Error("Invalid packaging concurrency");
  for (const [name, maximum] of Object.entries(PACKAGING_LIMITS)) {
    if (!Number.isSafeInteger(limits[name]) || limits[name] < 1 || limits[name] > maximum) throw new Error(`Invalid packaging limit: ${name}`);
  }
  const flights = new Map();
  const queue = [];
  let active = 0;
  async function limited(work) {
    if (active >= maxConcurrent) await new Promise((resolve) => queue.push(resolve));
    else active++;
    try { return await work(); }
    finally {
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  }
  async function liveRepository(entry) {
    if (!Number.isSafeInteger(entry.repositoryId) || entry.repositoryId < 1 || entry.path === null || !canonicalRef(entry.commitSha) || !/^[a-f0-9]{64}$/.test(entry.sourceTreeHash ?? "") || entry.status !== "indexed") throw new MetadataError("Entry has no distributable pinned revision");
    const repo = await get(`/repositories/${entry.repositoryId}`, { optional: true });
    if (!repo || repo.private !== false || repo.disabled || repo.archived || repo.id !== entry.repositoryId) throw new MetadataError("Repository is unavailable for distribution");
    if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repo.full_name)) throw new GitHubError("Invalid live repository identity");
    if (entry.ownerId === null || repo.owner?.id !== entry.ownerId) throw new MetadataError("Repository ownership changed; refresh the directory before downloading");
    return repo;
  }
  async function build(entry, repo, cacheKey) {
    await mkdir(cacheDir, { recursive: true, mode: 0o700 });
    const manifestPath = path.join(cacheDir, `${cacheKey}.json`);
    try {
      const record = JSON.parse(await readFile(manifestPath, "utf8"));
      if (record.cacheKey !== cacheKey || record.sourceTreeHash !== entry.sourceTreeHash || record.hashScheme !== HASH_SCHEME || record.packagerVersion !== PACKAGER_VERSION || !/^[a-f0-9]{64}\.zip$/.test(record.storageKey) || !/^[a-f0-9]{64}$/.test(record.contentHash)) throw new Error("Invalid artifact cache record");
      if (typeof record.entryId !== "string" || !Object.hasOwn(record, "entryVersion")) throw new Error("Invalid cached package identity");
      if (record.entryId !== entry.id || record.entryVersion !== entry.version) throw new MetadataError("Cached package identity differs from its indexed revision");
      const filename = path.join(cacheDir, record.storageKey);
      const stat = await lstat(filename);
      if (!stat.isFile() || stat.size > limits.maxZipBytes) throw new Error("Invalid cached artifact file");
      const bytes = await readFile(filename);
      if (bytes.byteLength !== record.size || bytes.byteLength > limits.maxZipBytes || sha256(bytes) !== record.artifactSha256) throw new Error("Cached artifact checksum differs");
      if (entry.contentHash && entry.contentHash !== record.contentHash) throw new MetadataError("Cached package content differs from its revision");
      const { cacheKey: _cacheKey, sourceTreeHash: _tree, entryId: _id, entryVersion: _version, ...artifact } = record;
      return artifact;
    } catch (error) {
      if (error instanceof MetadataError) throw error;
      if (!(["ENOENT"].includes(error.code) || error instanceof SyntaxError || error.message.startsWith("Invalid") || error.message.startsWith("Cached"))) throw error;
    }
    const commit = await get(`/repos/${repo.full_name}/commits/${entry.commitSha}`, { immutable: true });
    if (commit.sha !== entry.commitSha || !canonicalRef(commit.commit?.tree?.sha)) throw new MetadataError("Commit resolution changed during packaging");
    const response = await get(`/repos/${repo.full_name}/git/trees/${commit.commit.tree.sha}?recursive=1`, { immutable: true });
    if (response.truncated !== false || !Array.isArray(response.tree)) throw new GitHubError("Incomplete package Git tree");
    if (fingerprintTree(response.tree, entry.path) !== entry.sourceTreeHash) throw new MetadataError("Package source differs from the indexed file tree");
    const files = new Map();
    for (const [relative, file] of packageFiles(response.tree, entry.path, limits)) files.set(relative, { data: await bytesFor(get, repo.full_name, file, limits), mode: file.mode });
    await validatePackage(entry.kind, files, entry);
    const contentHash = fingerprintFiles(files);
    if (entry.contentHash && contentHash !== entry.contentHash) throw new MetadataError("Package content differs from its recorded revision");
    const zipInput = Object.create(null);
    for (const [relative, file] of files) zipInput[relative] = [file.data, {
      // ZIP has local calendar fields: a local fixed date stays identical across TZs.
      mtime: new Date(1980, 0, 1, 0, 0, 0), os: 3,
      attrs: (file.mode === "100755" ? 0o100755 : 0o100644) << 16,
    }];
    const bytes = await new Promise((resolve, reject) => zip(zipInput, { level: 6 }, (error, result) => error ? reject(error) : resolve(result)));
    if (bytes.length > limits.maxZipBytes) throw new MetadataError("Compressed package exceeds the ZIP byte limit");
    const artifactSha256 = sha256(bytes);
    const storageKey = `${artifactSha256}.zip`;
    // Worlds derive their folder id (referenced by `extends`) from the ZIP filename in Covel's installer.
    const safeName = (entry.kind === "worlds" ? entry.id : `${entry.id}-${entry.version ?? entry.commitSha.slice(0, 12)}`)
      .replace(/[^A-Za-z0-9._-]/g, "-")
      .slice(0, 160);
    const artifact = { artifactSha256, contentHash, hashScheme: HASH_SCHEME, packagerVersion: PACKAGER_VERSION, size: bytes.length, filename: `${safeName || "covel-package"}.zip`, storageKey };
    const temporary = path.join(cacheDir, `${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, bytes, { mode: 0o600 });
      await rename(temporary, path.join(cacheDir, storageKey));
      const metadataTemporary = `${manifestPath}.${randomUUID()}.tmp`;
      try {
        await writeFile(metadataTemporary, JSON.stringify({ cacheKey, sourceTreeHash: entry.sourceTreeHash, entryId: entry.id, entryVersion: entry.version, ...artifact }), { mode: 0o600 });
        await rename(metadataTemporary, manifestPath);
      } finally { await rm(metadataTemporary, { force: true }); }
    } finally { await rm(temporary, { force: true }); }
    return artifact;
  }
  return {
    async prepare(entry) {
      // Even a single-flight join or an artifact hit must verify current identity.
      const repo = await liveRepository(entry);
      const cacheKey = sha256(JSON.stringify([entry.repositoryId, entry.kind, entry.path, entry.commitSha, PACKAGER_VERSION]));
      if (!flights.has(cacheKey)) {
        const flight = limited(() => build(entry, repo, cacheKey));
        flights.set(cacheKey, { promise: flight, entryId: entry.id, version: entry.version, sourceTreeHash: entry.sourceTreeHash });
        flight.finally(() => flights.delete(cacheKey)).catch(() => {});
      }
      const flight = flights.get(cacheKey);
      if (flight.entryId !== entry.id || flight.version !== entry.version || flight.sourceTreeHash !== entry.sourceTreeHash) throw new MetadataError("Concurrent package identity differs from its indexed revision");
      const artifact = await flight.promise;
      if (entry.contentHash && artifact.contentHash !== entry.contentHash) throw new MetadataError("Package content differs from its recorded revision");
      return artifact;
    },
  };
}
