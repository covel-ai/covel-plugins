export type ValueCond = string[] | { min?: number; max?: number };
export interface PlaceLink {
  id: string;
  name?: string;
  neighbors: string[];
}

export interface RumorDef {
  id: string;
  source: string;
  reporter: string;
  text: string;
  distorted?: string;
  topic?: string;
  startAt?: number;
  if: Record<string, ValueCond>;
  maxHops: number;
  ttl: number;
}

export interface RumorRecord {
  startedAt: number;
  quashedAt?: number;
  quashedPlaces?: string[];
}

export interface ReachedRumor {
  def: RumorDef;
  record: RumorRecord;
  hops: number;
  age: number;
  remaining: number;
  text: string;
  disputed: boolean;
  halted: boolean;
}

const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const RESERVED_IDS = new Set(["__proto__", "prototype", "constructor"]);

export function isSafeRumorId(value: string): boolean {
  return SAFE_ID.test(value) && !(value in Object.prototype) && !RESERVED_IDS.has(value);
}

export function buildGraph(places: readonly PlaceLink[]): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>();
  const ensure = (id: string) => {
    let set = graph.get(id);
    if (!set) {
      set = new Set<string>();
      graph.set(id, set);
    }
    return set;
  };
  for (const place of places) {
    const set = ensure(place.id);
    for (const neighbor of place.neighbors) {
      if (neighbor === place.id) continue;
      set.add(neighbor);
      ensure(neighbor).add(place.id);
    }
  }
  return graph;
}

/** Single outward BFS from `origin` on the undirected graph, bounded by `maxDepth`. */
export function distancesFrom(
  graph: ReadonlyMap<string, ReadonlySet<string>>,
  origin: string,
  maxDepth: number,
): Map<string, number> {
  const dist = new Map<string, number>([[origin, 0]]);
  if (maxDepth <= 0) return dist;
  let frontier: string[] = [origin];
  for (let hop = 1; hop <= maxDepth && frontier.length > 0; hop++) {
    const next: string[] = [];
    for (const node of frontier) {
      const neighbors = graph.get(node);
      if (!neighbors) continue;
      for (const n of neighbors) {
        if (dist.has(n)) continue;
        dist.set(n, hop);
        next.push(n);
      }
    }
    frontier = next;
  }
  return dist;
}

export function hasPendingConditions(
  defs: readonly RumorDef[],
  records: Readonly<Record<string, RumorRecord>>,
  elapsed: number,
): boolean {
  return defs.some(
    (def) => !Object.hasOwn(records, def.id)
      && (def.startAt === undefined || elapsed >= def.startAt)
      && Object.keys(def.if).length > 0,
  );
}

export function syncRumors(
  defs: readonly RumorDef[],
  records: Readonly<Record<string, RumorRecord>>,
  elapsed: number,
  matches: (conditions: Record<string, ValueCond>) => boolean,
) {
  let nextRecords: Record<string, RumorRecord> | undefined;
  for (const def of defs) {
    if (Object.hasOwn(records, def.id)) continue;
    if (def.startAt !== undefined && elapsed < def.startAt) continue;
    const hasCond = Object.keys(def.if).length > 0;
    if (hasCond && !matches(def.if)) continue;
    const startedAt = !hasCond && def.startAt !== undefined ? def.startAt : elapsed;
    if (!nextRecords) nextRecords = { ...records };
    nextRecords[def.id] = { startedAt };
  }
  return { nextRecords: nextRecords ?? records, changed: Boolean(nextRecords) };
}

export function reachedAtPlace(
  defs: readonly RumorDef[],
  graph: ReadonlyMap<string, ReadonlySet<string>>,
  records: Readonly<Record<string, RumorRecord>>,
  place: string,
  elapsed: number,
): ReachedRumor[] {
  const active: { def: RumorDef; record: RumorRecord; age: number; radius: number }[] = [];
  let maxRadius = 0;
  for (const def of defs) {
    const record = records[def.id];
    if (!record) continue;
    const age = elapsed - record.startedAt;
    if (age < 0 || age >= def.ttl) continue;
    const effective = record.quashedAt !== undefined
      ? Math.min(elapsed, record.quashedAt) - record.startedAt
      : age;
    const radius = Math.min(def.maxHops, Math.max(0, effective));
    if (radius > maxRadius) maxRadius = radius;
    active.push({ def, record, age, radius });
  }
  if (!active.length) return [];

  const distances = distancesFrom(graph, place, maxRadius);
  const out: ReachedRumor[] = [];
  for (const { def, record, age, radius } of active) {
    const hops = distances.get(def.source);
    if (hops === undefined || hops > radius) continue;
    const text = hops >= 2 && def.distorted ? def.distorted : def.text;
    const disputed = Boolean(record.quashedPlaces?.includes(place));
    out.push({
      def,
      record,
      hops,
      age,
      remaining: def.ttl - age,
      text,
      disputed,
      halted: record.quashedAt !== undefined,
    });
  }
  return out.sort((a, b) => b.record.startedAt - a.record.startedAt || a.hops - b.hops || a.def.id.localeCompare(b.def.id));
}
