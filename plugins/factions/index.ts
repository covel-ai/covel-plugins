import { z } from "zod";
import { CovelError, defineContract, definePlugin, every, fail, view, type BlockInput, type Ctx, type Text } from "#kernel";
import { activity, requireUnlocked } from "#contracts/activity";
import { changes } from "#contracts/changes";
import { facts } from "#contracts/facts";
import { scene } from "#contracts/scene";
import { time } from "#contracts/time";
import { values } from "#contracts/values";
import { watch, watchIdSchema } from "#contracts/watch";
import {
  advanceClock, applyShift, diffValues, initClock, isClockVisible, isSafeId,
  latestMilestone, snapshotValues, stageOf, type ClockDef, type ClockEntry, type WatchSpec,
} from "./clock.ts";

const safeIdSchema = () => z.string().trim().min(1).max(48).refine(isSafeId, "Invalid identifier");
const labelStr = () => z.string().trim().min(1).max(80);
const textStr = () => z.string().trim().min(1).max(240);
const watchSpec = z.strictObject({
  id: watchIdSchema.optional(),
  target: labelStr(),
  state: textStr(),
  impact: textStr().optional(),
  endWhen: textStr().optional(),
});

const milestoneSchema = z.strictObject({
  id: safeIdSchema().refine((v) => v !== "initial" && v !== "foiled", "Reserved milestone id"),
  at: z.int().min(1).max(12),
  label: labelStr(),
  summary: textStr(),
  watch: watchSpec.optional(),
});

const clockSchema = z.strictObject({
  id: safeIdSchema(),
  faction: labelStr(),
  title: z.string().trim().min(1).max(100),
  place: z.string().trim().min(1).max(64),
  max: z.int().min(1).max(12),
  start: z.int().min(0).max(12).default(0),
  cadence: z.int().min(1).max(100).default(1),
  visibility: z.enum(["public", "local"]).default("public"),
  milestones: z.array(milestoneSchema).max(12).default([]),
})
  .refine((c) => c.start <= c.max, "Clock start cannot exceed max")
  .refine((c) => new Set(c.milestones.map((m) => m.id)).size === c.milestones.length, "Milestone ids must be unique")
  .refine((c) => new Set(c.milestones.map((m) => m.at)).size === c.milestones.length, "Milestone thresholds must be distinct")
  .refine((c) => c.milestones.every((m) => m.at <= c.max), "Milestone threshold cannot exceed clock max")
  .refine(
    (c) => c.visibility === "public" || c.milestones.every((m) => !m.watch || m.at === c.max),
    "Local clocks may only publish a public watch on their completing milestone",
  );

const sideEffectSchema = z.strictObject({
  clock: safeIdSchema(),
  delta: z.int().min(-12).max(12).default(0),
  foil: z.boolean().default(false),
});

const actionSchema = z.strictObject({
  id: safeIdSchema(),
  label: labelStr(),
  description: z.string().trim().min(1).max(200).optional(),
  clock: safeIdSchema(),
  place: z.string().trim().min(1).max(64).optional(),
  minProgress: z.int().min(0).max(12).default(0),
  maxProgress: z.int().min(0).max(12).optional(),
  once: z.boolean().default(true),
  parts: z.int().min(0).max(24).default(0),
  delta: z.int().min(-12).max(12).default(0),
  foil: z.boolean().default(false),
  also: z.array(sideEffectSchema).max(4).default([]),
  outcome: textStr(),
  watch: watchSpec.optional(),
});

const factions = defineContract("factions@1", {
  methods: {
    act: {
      input: z.strictObject({ id: safeIdSchema(), at: z.int().min(0) }),
      output: z.null(),
      effect: "write",
      callers: ["player"],
    },
  },
});

function watchOwnerConflicts(clocks: readonly ClockDef[], actions: readonly z.infer<typeof actionSchema>[]): boolean {
  const owners = new Map<string, string>();
  const claim = (watchId: string, clockId: string) => {
    const existing = owners.get(watchId);
    if (existing && existing !== clockId) return true;
    owners.set(watchId, clockId);
    return false;
  };
  for (const c of clocks) {
    for (const m of c.milestones) {
      if (m.watch && claim(m.watch.id ?? `faction-${c.id}`, c.id)) return true;
    }
  }
  for (const a of actions) {
    if (a.watch && claim(a.watch.id ?? `faction-${a.clock}`, a.clock)) return true;
  }
  return false;
}

const settings = z.strictObject({
  clocks: z.array(clockSchema).max(16).default([]).meta({ grows: true }),
  actions: z.array(actionSchema).max(24).default([]).meta({ grows: true }),
  showCompleted: z.boolean().default(true).meta({ player: true }),
})
  .refine(({ clocks }) => new Set(clocks.map((c) => c.id)).size === clocks.length, "Clock ids must be unique")
  .refine(({ actions }) => new Set(actions.map((a) => a.id)).size === actions.length, "Action ids must be unique")
  .refine(({ clocks, actions }) => {
    const byId = new Map(clocks.map((c) => [c.id, c]));
    return actions.every((a) => {
      const target = byId.get(a.clock);
      if (!target || !a.also.every((e) => byId.has(e.clock))) return false;
      return target.visibility === "public" || a.place === target.place;
    });
  }, "Actions must reference configured clocks and local-clock actions must be scoped to that clock's place")
  .refine(({ clocks, actions }) => !watchOwnerConflicts(clocks, actions), "Different clocks cannot share the same watch id");

const entrySchema = z.strictObject({
  progress: z.int().min(0).max(12),
  status: z.enum(["active", "completed", "foiled"]),
  reached: z.array(z.string()),
  nextTick: z.int().min(0),
  watchId: z.string().optional(),
});

const uses = {
  clocks: every(time),
  scenes: every(scene),
  watches: every(watch),
  locks: every(activity),
  listeners: every(changes),
};

const state = {
  lastElapsed: z.int().min(0).default(0),
  clocks: z.record(z.string(), entrySchema).default({}),
  taken: z.array(z.string()).default([]),
};

type C = Ctx<typeof uses, typeof state, typeof settings>;
type ActionDef = z.infer<typeof actionSchema>;

function actionAvailable(
  action: ActionDef,
  defs: ReadonlyMap<string, ClockDef>,
  entries: Record<string, ClockEntry>,
  taken: Set<string>,
  place: string | null,
): boolean {
  if (action.once && taken.has(action.id)) return false;
  if (action.place && action.place !== place) return false;
  const def = defs.get(action.clock);
  const target = entries[action.clock];
  if (!def || !target || target.status !== "active") return false;
  if (!isClockVisible(def, target, place)) return false;
  if (target.progress < action.minProgress) return false;
  if (action.maxProgress !== undefined && target.progress > action.maxProgress) return false;
  return true;
}

async function resolveWatchSafe(ctx: C, id: string, reason: string) {
  const tracker = ctx.use.watches[0];
  if (!tracker) return;
  try {
    await tracker.resolve({ id, outcome: "cleared", reason });
  } catch (error) {
    if (!(error instanceof CovelError) || error.code !== "not_found") throw error;
  }
}

async function publishWatch(ctx: C, clockId: string, prevWatchId: string | undefined, spec: WatchSpec): Promise<string | undefined> {
  const tracker = ctx.use.watches[0];
  if (!tracker) return prevWatchId;
  const id = spec.id ?? `faction-${clockId}`;
  if (prevWatchId && prevWatchId !== id) {
    await resolveWatchSafe(ctx, prevWatchId, spec.state);
  }
  await tracker.publish({
    id,
    target: spec.target,
    state: spec.state,
    ...(spec.impact ? { impact: spec.impact } : {}),
    ...(spec.endWhen ? { endWhen: spec.endWhen } : {}),
    managed: true,
  });
  return id;
}

async function notifyChanges(ctx: C, diffs: { id: string; before: number | string; now: number | string }[]) {
  if (!diffs.length || !ctx.use.listeners.length) return;
  for (const diff of diffs) {
    for (const listener of ctx.use.listeners) {
      await listener.changed(diff);
    }
  }
}

function ensureEntries(defs: readonly ClockDef[], stored: Record<string, ClockEntry>, seedElapsed: number): {
  entries: Record<string, ClockEntry>;
  seeded: boolean;
  seedWatches: { clockId: string; watch: WatchSpec }[];
} {
  const next = { ...stored };
  let seeded = false;
  const seedWatches: { clockId: string; watch: WatchSpec }[] = [];
  for (const def of defs) {
    if (Object.hasOwn(next, def.id)) continue;
    const entry = initClock(def, seedElapsed);
    const hit = latestMilestone(def, entry);
    if (hit?.watch && (def.visibility === "public" || entry.status === "completed")) {
      seedWatches.push({ clockId: def.id, watch: hit.watch });
    }
    next[def.id] = entry;
    seeded = true;
  }
  return { entries: next, seeded, seedWatches };
}

async function syncClocks(
  ctx: C,
  targetElapsed?: number,
  announce = false,
  seedElapsed?: number,
): Promise<{ elapsed: number; place: string | null; entries: Record<string, ClockEntry> } | undefined> {
  const clock = ctx.use.clocks[0];
  if (!clock || !ctx.settings.clocks.length) return undefined;
  const elapsed = targetElapsed ?? (await clock.now(null)).elapsed;
  const seedAt = seedElapsed ?? elapsed;
  const place = (await ctx.use.scenes[0]?.current(null))?.place ?? null;
  const beforeEntries = await ctx.state.get("clocks");
  const lastElapsed = await ctx.state.get("lastElapsed");
  const beforeVals = snapshotValues(ctx.settings.clocks, beforeEntries, lastElapsed);
  const { entries, seeded, seedWatches } = ensureEntries(ctx.settings.clocks, beforeEntries, seedAt);

  let dirty = seeded;
  const notices: { faction: string; label: string; summary: string }[] = [];

  for (const { clockId, watch: spec } of seedWatches) {
    const id = await publishWatch(ctx, clockId, entries[clockId]!.watchId, spec);
    if (id) entries[clockId] = { ...entries[clockId]!, watchId: id };
  }

  for (const def of ctx.settings.clocks) {
    const current = entries[def.id]!;
    const res = advanceClock(def, current, elapsed);
    if (!res.changed) continue;
    dirty = true;
    let updated = res.next;
    const latestWatch = res.crossed.findLast(
      (m) => m.watch && (def.visibility === "public" || updated.status === "completed"),
    );
    if (latestWatch?.watch) {
      const watchId = await publishWatch(ctx, def.id, updated.watchId, latestWatch.watch);
      if (watchId) updated = { ...updated, watchId };
    }
    entries[def.id] = updated;
    if (announce && res.crossed.length && isClockVisible(def, updated, place)) {
      for (const m of res.crossed) {
        notices.push({ faction: def.faction, label: m.label, summary: m.summary });
      }
    }
  }

  if (dirty || elapsed > lastElapsed) {
    await ctx.state.set("lastElapsed", Math.max(lastElapsed, elapsed));
    await ctx.state.set("clocks", entries);
    const afterVals = snapshotValues(ctx.settings.clocks, entries, elapsed);
    await notifyChanges(ctx, diffValues(beforeVals, afterVals));
  }

  for (let i = 0; i < notices.length; i += 100) {
    await ctx.show({
      type: "card",
      title: { key: "milestone_title" },
      rows: notices.slice(i, i + 100).map(({ faction, label, summary }) => ({
        name: { key: "milestone_row_name", values: { faction, label } },
        value: summary,
      })),
    });
  }

  return { elapsed, place, entries };
}

function clockRowValue(def: ClockDef, entry: ClockEntry): Text {
  if (entry.status === "foiled") {
    return { key: "status_foiled", values: { progress: entry.progress, max: def.max } };
  }
  const hit = latestMilestone(def, entry);
  if (entry.status === "completed") {
    return hit
      ? { key: "status_completed_stage", values: { progress: entry.progress, max: def.max, stage: hit.label } }
      : { key: "status_completed", values: { progress: entry.progress, max: def.max } };
  }
  return hit
    ? { key: "status_active_stage", values: { progress: entry.progress, max: def.max, stage: hit.label } }
    : { key: "status_active", values: { progress: entry.progress, max: def.max } };
}

function factKeyFor(entry: ClockEntry, hasMilestone: boolean): string {
  if (entry.status === "foiled") return "fact_foiled";
  if (entry.status === "completed") return "fact_completed";
  return hasMilestone ? "fact_stage" : "fact_active";
}

export default definePlugin({ id: "covel.factions", uses, settings, state })
  .provide(values, {
    async values(_, ctx) {
      if (!ctx.settings.clocks.length) return {};
      const [entries, lastElapsed] = await Promise.all([ctx.state.get("clocks"), ctx.state.get("lastElapsed")]);
      return snapshotValues(ctx.settings.clocks, entries, lastElapsed);
    },
  })
  .provide(factions, {
    async act({ id, at }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const clock = ctx.use.clocks[0];
      if (!clock) throw fail("unavailable", ctx.t("no_clock"));
      const now = await clock.now(null);
      if (at !== now.elapsed) throw fail("conflict", ctx.t("stale"));
      const synced = await syncClocks(ctx, now.elapsed, false);
      if (!synced) throw fail("not_found", ctx.t("unknown_action"));

      const defs = new Map(ctx.settings.clocks.map((c) => [c.id, c]));
      const action = ctx.settings.actions.find((a) => a.id === id);
      const taken = new Set(await ctx.state.get("taken"));
      if (!action || !actionAvailable(action, defs, synced.entries, taken, synced.place)) {
        throw fail("not_allowed", ctx.t("action_unavailable"));
      }

      const beforeVals = snapshotValues(ctx.settings.clocks, synced.entries, now.elapsed);
      const nextEntries: Record<string, ClockEntry> = { ...synced.entries };
      const shifts: { clockId: string; delta: number; foil: boolean; actionWatch?: WatchSpec }[] = [
        { clockId: action.clock, delta: action.delta, foil: action.foil, actionWatch: action.watch },
        ...action.also.map((e) => ({ clockId: e.clock, delta: e.delta, foil: e.foil })),
      ];

      for (const item of shifts) {
        const def = defs.get(item.clockId)!;
        const res = applyShift(def, nextEntries[def.id]!, item.delta, item.foil, now.elapsed);
        let updated = res.next;
        if (res.clearedWatchId) {
          await resolveWatchSafe(ctx, res.clearedWatchId, action.outcome);
        }
        const milestoneWatch = res.crossed.findLast(
          (m) => m.watch && (def.visibility === "public" || updated.status === "completed"),
        )?.watch;
        const nextWatch = item.actionWatch ?? milestoneWatch;
        if (nextWatch) {
          const watchId = await publishWatch(ctx, def.id, updated.watchId, nextWatch);
          if (watchId) updated = { ...updated, watchId };
        }
        nextEntries[def.id] = updated;
      }

      await ctx.state.set("clocks", nextEntries);
      if (action.once) await ctx.state.set("taken", [...taken, action.id]);
      await ctx.show({ type: "text", text: action.outcome });

      const afterVals = snapshotValues(ctx.settings.clocks, nextEntries, now.elapsed);
      await notifyChanges(ctx, diffValues(beforeVals, afterVals));

      if (action.parts > 0) {
        await clock.skip({ parts: action.parts });
      }
      return null;
    },
  })
  .provide(changes, {
    async changed({ id, before, now }, ctx) {
      if (id !== "elapsed" || typeof now !== "number") return null;
      const seedAt = typeof before === "number" && before <= now ? before : now;
      await syncClocks(ctx, now, true, seedAt);
      return null;
    },
  })
  .provide(facts, {
    async tell(_, ctx) {
      const synced = await syncClocks(ctx, undefined, false);
      if (!synced) return {};
      const out: Record<string, string> = {};
      for (const def of ctx.settings.clocks) {
        const entry = synced.entries[def.id]!;
        if (!isClockVisible(def, entry, synced.place)) continue;
        const hit = latestMilestone(def, entry);
        out[`factions/${def.id}`] = ctx.t(factKeyFor(entry, Boolean(hit)), {
          faction: def.faction,
          title: def.title,
          progress: entry.progress,
          max: def.max,
          stage: hit?.label ?? "",
          summary: hit?.summary ?? "",
        });
      }
      return out;
    },
    async check(_, ctx) {
      if (!ctx.settings.clocks.length || !ctx.use.clocks.length) return "";
      const [entries, lastElapsed, place] = await Promise.all([
        ctx.state.get("clocks"),
        ctx.state.get("lastElapsed"),
        ctx.use.scenes[0]?.current(null).then((s) => s.place) ?? Promise.resolve(null),
      ]);
      const lines = ctx.settings.clocks.flatMap((def) => {
        const entry = entries[def.id] ?? initClock(def, lastElapsed);
        if (!isClockVisible(def, entry, place)) return [];
        const stage = stageOf(def, entry);
        return [`- ${def.id} (${def.faction} - ${def.title}): ${entry.progress}/${def.max}, status=${entry.status}, stage=${stage}`];
      });
      return {
        rules: ctx.t("check_rules"),
        current: lines.join("\n"),
      };
    },
  })
  .provide(view, {
    async show(_, ctx) {
      const clock = ctx.use.clocks[0];
      if (!clock || !ctx.settings.clocks.length) return [];
      const [now, stored, place, takenList] = await Promise.all([
        clock.now(null),
        ctx.state.get("clocks"),
        ctx.use.scenes[0]?.current(null).then((s) => s.place) ?? Promise.resolve(null),
        ctx.state.get("taken"),
      ]);
      const defs = new Map(ctx.settings.clocks.map((c) => [c.id, c]));
      const entries: Record<string, ClockEntry> = {};
      for (const def of ctx.settings.clocks) {
        entries[def.id] = stored[def.id] ?? initClock(def, now.elapsed);
      }

      const rows = ctx.settings.clocks.flatMap((def) => {
        const entry = entries[def.id]!;
        if (!isClockVisible(def, entry, place)) return [];
        if (!ctx.settings.showCompleted && entry.status !== "active") return [];
        return [{
          name: { key: "row_name", values: { faction: def.faction, title: def.title } },
          value: clockRowValue(def, entry),
          share: def.max > 0 ? Math.min(1, entry.progress / def.max) : 0,
        }];
      });

      const panels: BlockInput[] = [{
        type: "card",
        title: { key: "title" },
        text: rows.length ? undefined : { key: "empty" },
        rows,
      }];

      const taken = new Set(takenList);
      const options = ctx.settings.actions
        .filter((a) => actionAvailable(a, defs, entries, taken, place))
        .map((a) => ({
          label: a.parts > 0 ? { key: "action_parts", values: { label: a.label, parts: a.parts } } : a.label,
          ...(a.description ? { description: a.description } : {}),
          call: "factions@1/act",
          input: { id: a.id, at: now.elapsed },
        }));

      if (options.length) panels.push({ type: "choices", options });
      return panels.map((block) => ({ place: "panel" as const, block }));
    },
  });
