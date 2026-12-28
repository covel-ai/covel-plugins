// Validates every Covel 0.1+ plugin package in this repository with a Covel
// checkout's sandboxed pack checker: `COVEL_DIR=/path/to/covel pnpm check:covel`.
// The checkout must have run `pnpm install`.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const covel = process.env.COVEL_DIR ? path.resolve(process.env.COVEL_DIR) : "";
if (!covel || !existsSync(path.join(covel, "cli/pack.ts"))) {
  console.error("Set COVEL_DIR to a Covel 0.1+ checkout with dependencies installed.");
  process.exit(2);
}

const packages = ["plugins", "examples"].flatMap((group) => {
  const groupDir = path.join(root, group);
  if (!existsSync(groupDir)) return [];
  return readdirSync(groupDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ groupDir, dir: path.join(groupDir, entry.name) }))
    .filter(({ dir }) => existsSync(path.join(dir, "plugin.json")));
});

const scratch = mkdtempSync(path.join(os.tmpdir(), "covel-plugins-check-"));
const gamesDb = path.join(scratch, "games.db");
let failed = 0;

try {
  for (const { groupDir, dir } of packages) {
    const manifest = JSON.parse(readFileSync(path.join(dir, "plugin.json"), "utf8"));
    const label = path.relative(root, dir);
    const trust = spawnSync(
      process.execPath,
      ["cli/pack.ts", "trust", manifest.id, "--packs", groupDir, "--games", gamesDb],
      { cwd: covel, encoding: "utf8", input: "yes\n" },
    );
    if (trust.status !== 0) {
      failed += 1;
      console.error(`FAIL ${label} (trust): ${`${trust.stdout}${trust.stderr}`.trim()}`);
      continue;
    }
    const check = spawnSync(
      process.execPath,
      ["cli/pack.ts", "check", dir, "--packs", groupDir, "--games", gamesDb],
      { cwd: covel, encoding: "utf8" },
    );
    const output = `${check.stdout}${check.stderr}`.trim();
    if (check.status !== 0) {
      failed += 1;
      console.error(`FAIL ${label}:\n${output}`);
    } else {
      console.log(`PASS ${label} (${manifest.id})`);
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

console.log(`${packages.length - failed}/${packages.length} packages pass Covel validation`);
process.exit(failed ? 1 : 0);
