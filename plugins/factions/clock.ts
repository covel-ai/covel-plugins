export type ClockStatus = "active" | "completed" | "foiled";

export interface WatchSpec {
  id?: string;
  target: string;
  state: string;
  impact?: string;
  endWhen?: string;
}

export interface MilestoneDef {
  id: string;
  at: number;
  label: string;
  summary: string;
  watch?: WatchSpec;
}

export interface ClockDef {
  id: string;
  faction: string;
  title: string;
  place: string;
  max: number;
  start: number;
  cadence: number;
  visibility: "public" | "local";
  milestones: MilestoneDef[];
}

export interface ClockEntry {
  progress: number;
  status: ClockStatus;
  reached: string[];
  nextTick: number;
  watchId?: string;
}

export interface AdvanceResult {
  next: ClockEntry;
  crossed: MilestoneDef[];
  changed: boolean;
}

export interface ShiftResult {
  next: ClockEntry;
  crossed: MilestoneDef[];
  clearedWatchId?: string;
  changed: boolean;
}

const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const RESERVED_IDS = new Set(["__proto__", "prototype", "constructor"]);

export function isSafeId(value: string): boolean {
  return SAFE_ID.test(value) && !(value in Object.prototype) && !RESERVED_IDS.has(value);
}

export function orderedMilestones(def: ClockDef): MilestoneDef[] {
  return [...def.milestones].sort((a, b) => a.at - b.at);
}

export function initClock(def: ClockDef, elapsed: number): ClockEntry {
  const progress = Math.max(0, Math.min(def.max, def.start));
  const status: ClockStatus = progress >= def.max ? "completed" : "active";
  const reached = orderedMilestones(def)
    .filter((m) => m.at <= progress)
    .map((m) => m.id);
  return { progress, status, reached, nextTick: elapsed + def.cadence };
}

export function latestMilestone(def: ClockDef, entry: ClockEntry): MilestoneDef | undefined {
  const reached = new Set(entry.reached);
  let latest: MilestoneDef | undefined;
  for (const m of orderedMilestones(def)) {
    if (reached.has(m.id)) latest = m;
  }
  return latest;
}

export function stageOf(def: ClockDef, entry: ClockEntry): string {
  if (entry.status === "foiled") return "foiled";
  return latestMilestone(def, entry)?.id ?? "initial";
}

export function isClockVisible(def: ClockDef, entry: ClockEntry, place: string | null): boolean {
  return def.visibility === "public" || entry.status !== "active" || def.place === place;
}

export function advanceClock(def: ClockDef, entry: ClockEntry, elapsed: number): AdvanceResult {
  if (entry.status !== "active" || elapsed < entry.nextTick) {
    return { next: entry, crossed: [], changed: false };
  }
  const ticks = Math.floor((elapsed - entry.nextTick) / def.cadence) + 1;
  const progress = Math.min(def.max, entry.progress + ticks);
  const nextTick = entry.nextTick + ticks * def.cadence;
  const status: ClockStatus = progress >= def.max ? "completed" : "active";
  const seen = new Set(entry.reached);
  const crossed = orderedMilestones(def).filter((m) => m.at <= progress && !seen.has(m.id));
  const reached = crossed.length ? [...entry.reached, ...crossed.map((m) => m.id)] : entry.reached;
  const changed = progress !== entry.progress || status !== entry.status || crossed.length > 0 || nextTick !== entry.nextTick;
  return {
    next: { ...entry, progress, status, reached, nextTick },
    crossed,
    changed,
  };
}

export function applyShift(
  def: ClockDef,
  entry: ClockEntry,
  delta: number,
  foil: boolean,
  elapsed: number,
): ShiftResult {
  if (entry.status !== "active") {
    return { next: entry, crossed: [], changed: false };
  }
  const progress = Math.max(0, Math.min(def.max, entry.progress + delta));
  let status: ClockStatus = "active";
  if (foil) status = "foiled";
  else if (progress >= def.max) status = "completed";

  const seen = new Set(entry.reached);
  const crossed = foil
    ? []
    : orderedMilestones(def).filter((m) => m.at <= progress && !seen.has(m.id));
  const reached = crossed.length ? [...entry.reached, ...crossed.map((m) => m.id)] : entry.reached;
  const nextTick = delta < 0 && status === "active"
    ? Math.max(entry.nextTick, elapsed + def.cadence)
    : entry.nextTick;
  const clearedWatchId = foil && entry.watchId ? entry.watchId : undefined;
  const next: ClockEntry = {
    progress,
    status,
    reached,
    nextTick,
    ...(clearedWatchId || !entry.watchId ? {} : { watchId: entry.watchId }),
  };
  const changed = progress !== entry.progress
    || status !== entry.status
    || crossed.length > 0
    || nextTick !== entry.nextTick
    || Boolean(clearedWatchId);
  return { next, crossed, clearedWatchId, changed };
}

export function snapshotValues(
  defs: readonly ClockDef[],
  entries: Readonly<Record<string, ClockEntry>>,
  elapsed = 0,
): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const def of defs) {
    const entry = entries[def.id] ?? initClock(def, elapsed);
    out[`faction.${def.id}`] = entry.progress;
    out[`faction.${def.id}.stage`] = stageOf(def, entry);
    out[`faction.${def.id}.status`] = entry.status;
  }
  return out;
}

export function diffValues(
  before: Readonly<Record<string, number | string>>,
  after: Readonly<Record<string, number | string>>,
): { id: string; before: number | string; now: number | string }[] {
  const diffs: { id: string; before: number | string; now: number | string }[] = [];
  for (const [id, now] of Object.entries(after)) {
    const prev = before[id];
    if (prev !== undefined && prev !== now) diffs.push({ id, before: prev, now });
  }
  return diffs;
}
