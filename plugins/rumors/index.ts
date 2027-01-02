import { z } from "zod";
import { defineContract, definePlugin, every, fail, view, type BlockInput, type Ctx, type Text } from "#kernel";
import { activity, requireUnlocked } from "#contracts/activity";
import { changes } from "#contracts/changes";
import { facts } from "#contracts/facts";
import { scene } from "#contracts/scene";
import { time } from "#contracts/time";
import { holds, readValues, valueConditions, values } from "#contracts/values";
import {
  buildGraph, hasPendingConditions, isSafeRumorId, reachedAtPlace, syncRumors,
  type ReachedRumor, type RumorRecord,
} from "./spread.ts";

const placeId = () => z.string().trim().min(1).max(64);
const safeRumorId = () => z.string().trim().min(1).max(48).refine(isSafeRumorId, "Invalid rumor id");

const placeSchema = z.strictObject({
  id: placeId(),
  name: z.string().trim().min(1).max(100).optional(),
  neighbors: z.array(placeId()).max(12).default([]),
});

const rumorSchema = z.strictObject({
  id: safeRumorId(),
  source: placeId(),
  reporter: z.string().trim().min(1).max(80),
  text: z.string().trim().min(1).max(280),
  distorted: z.string().trim().min(1).max(280).optional(),
  topic: z.string().trim().min(1).max(48).optional(),
  startAt: z.int().min(0).max(1000).optional(),
  if: valueConditions.default({}),
  maxHops: z.int().min(0).max(8).default(2),
  ttl: z.int().min(1).max(48).default(6),
});

const rumorsContract = defineContract("rumors@1", {
  methods: {
    quash: {
      input: z.strictObject({ id: safeRumorId(), at: z.int().min(0) }),
      output: z.null(),
      effect: "write",
      callers: ["player"],
    },
  },
});

const settings = z.strictObject({
  places: z.array(placeSchema).max(40).default([]).meta({ grows: true }),
  rumors: z.array(rumorSchema).max(40).default([]).meta({ grows: true }),
  maxShown: z.int().min(1).max(20).default(6).meta({ player: true }),
})
  .refine(({ places }) => new Set(places.map((p) => p.id)).size === places.length, "Place ids must be unique")
  .refine(({ rumors }) => new Set(rumors.map((r) => r.id)).size === rumors.length, "Rumor ids must be unique");

const recordSchema = z.strictObject({
  startedAt: z.int().min(0),
  quashedAt: z.int().min(0).optional(),
  quashedPlaces: z.array(z.string()).optional(),
});

const uses = {
  clocks: every(time),
  scenes: every(scene),
  providers: every(values),
  locks: every(activity),
};

const state = {
  records: z.record(z.string(), recordSchema).default({}),
};

type C = Ctx<typeof uses, typeof state, typeof settings>;

function placeLabel(ctx: C, id: string): string {
  return ctx.settings.places.find((p) => p.id === id)?.name ?? id;
}

function watchedValueIds(ctx: C): Set<string> {
  const ids = new Set<string>(["elapsed", "place"]);
  for (const r of ctx.settings.rumors) {
    for (const key of Object.keys(r.if)) ids.add(key);
  }
  return ids;
}

function rowName(ctx: C, item: ReachedRumor): Text {
  const source = placeLabel(ctx, item.def.source);
  let key: string;
  if (item.disputed) key = item.hops === 0 ? "row_source_disputed" : "row_spread_disputed";
  else key = item.hops === 0 ? "row_source" : "row_spread";
  return { key, values: { reporter: item.def.reporter, source, hops: item.hops } };
}

async function inspectRumors(
  ctx: C,
  options: { persist: boolean; includeLocal: boolean; targetElapsed?: number },
): Promise<{
  elapsed: number;
  place: string | null;
  placeName?: string;
  records: Record<string, RumorRecord>;
  reached: ReachedRumor[];
} | undefined> {
  const clock = ctx.use.clocks[0];
  const stage = ctx.use.scenes[0];
  if (!clock || !stage || !ctx.settings.rumors.length) return undefined;

  const [elapsed, here, stored] = await Promise.all([
    options.targetElapsed !== undefined ? Promise.resolve(options.targetElapsed) : clock.now(null).then((c) => c.elapsed),
    options.includeLocal ? stage.current(null) : Promise.resolve({ place: null, placeName: undefined }),
    ctx.state.get("records"),
  ]);

  const currentValues = hasPendingConditions(ctx.settings.rumors, stored, elapsed)
    ? await readValues(ctx.use.providers)
    : new Map<string, number | string>();
  const { nextRecords, changed } = syncRumors(ctx.settings.rumors, stored, elapsed, (conditions) => holds(currentValues, conditions));
  if (options.persist && changed) {
    await ctx.state.set("records", nextRecords);
  }

  const reached = options.includeLocal && here.place
    ? reachedAtPlace(ctx.settings.rumors, buildGraph(ctx.settings.places), nextRecords, here.place, elapsed)
    : [];

  return { elapsed, place: here.place, placeName: here.placeName, records: nextRecords, reached };
}

export default definePlugin({ id: "covel.rumors", uses, settings, state })
  .provide(rumorsContract, {
    async quash({ id, at }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const snapshot = await inspectRumors(ctx, { persist: true, includeLocal: true });
      if (!snapshot || !snapshot.place) throw fail("unavailable", ctx.t("no_context"));
      if (at !== snapshot.elapsed) throw fail("conflict", ctx.t("stale"));

      const target = snapshot.reached.find((item) => item.def.id === id);
      if (!target) throw fail("not_found", ctx.t("unavailable"));
      if (target.disputed) throw fail("conflict", ctx.t("already_quashed"));

      const prev = snapshot.records[id]!;
      const next: RumorRecord = {
        ...prev,
        quashedAt: prev.quashedAt ?? snapshot.elapsed,
        quashedPlaces: [...(prev.quashedPlaces ?? []), snapshot.place],
      };
      await ctx.state.set("records", { ...snapshot.records, [id]: next });
      await ctx.show({
        type: "text",
        text: {
          key: "quashed",
          values: { reporter: target.def.reporter, place: snapshot.placeName ?? placeLabel(ctx, snapshot.place) },
        },
      });
      return null;
    },
  })
  .provide(changes, {
    async changed({ id, now }, ctx) {
      if (!ctx.settings.rumors.length || !watchedValueIds(ctx).has(id)) return null;
      await inspectRumors(ctx, {
        persist: true,
        includeLocal: false,
        targetElapsed: id === "elapsed" && typeof now === "number" ? now : undefined,
      });
      return null;
    },
  })
  .provide(facts, {
    async tell(_, ctx) {
      const snapshot = await inspectRumors(ctx, { persist: true, includeLocal: true });
      if (!snapshot || !snapshot.place) return {};
      const visible = snapshot.reached.slice(0, ctx.settings.maxShown);
      if (!visible.length) return {};
      const hereName = snapshot.placeName ?? placeLabel(ctx, snapshot.place);
      const out: Record<string, string> = {};
      for (const item of visible) {
        const key = item.disputed ? "fact_disputed" : "fact_report";
        out[`rumors/${item.def.id}`] = ctx.t(key, {
          place: hereName,
          reporter: item.def.reporter,
          source: placeLabel(ctx, item.def.source),
          hops: item.hops,
          text: item.text,
        });
      }
      out["rumors"] = ctx.t("fact_framing");
      return out;
    },
    async check(_, ctx) {
      const snapshot = await inspectRumors(ctx, { persist: false, includeLocal: true });
      if (!snapshot) return "";
      const visible = snapshot.reached.slice(0, ctx.settings.maxShown);
      const lines = visible.map((item) =>
        `- ${item.def.id} (${item.disputed ? "disputed report" : "unverified report"}, reporter=${item.def.reporter}, source=${item.def.source}, hops=${item.hops}): ${item.text}`,
      );
      return {
        rules: ctx.t("check_rules"),
        current: lines.join("\n"),
      };
    },
  })
  .provide(view, {
    async show(_, ctx) {
      const snapshot = await inspectRumors(ctx, { persist: false, includeLocal: true });
      if (!snapshot || !snapshot.place) return [];
      const visible = snapshot.reached.slice(0, ctx.settings.maxShown);
      const hereName = snapshot.placeName ?? placeLabel(ctx, snapshot.place);
      const rows = visible.map((item) => ({
        name: rowName(ctx, item),
        value: item.text,
      }));
      const panels: BlockInput[] = [{
        type: "card",
        title: { key: "title", values: { place: hereName } },
        text: rows.length ? { key: "disclaimer" } : { key: "empty", values: { place: hereName } },
        rows: rows.slice(0, 100),
      }];
      const options = visible
        .filter((item) => !item.disputed)
        .slice(0, 100)
        .map((item) => ({
          label: { key: "quash_label", values: { topic: item.def.topic ?? item.def.reporter } },
          description: { key: "quash_desc", values: { reporter: item.def.reporter } },
          call: "rumors@1/quash",
          input: { id: item.def.id, at: snapshot.elapsed },
        }));
      if (options.length) panels.push({ type: "choices", options });
      return panels.map((block) => ({ place: "panel" as const, block }));
    },
  });
