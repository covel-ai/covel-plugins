import { z } from "zod";
import { appendOnly, defineContract, definePlugin, every, fail, view, type BlockInput, type Ctx, type Text } from "#kernel";
import { activity, requireUnlocked } from "#contracts/activity";
import { after } from "#contracts/after";
import { changes } from "#contracts/changes";
import { facts } from "#contracts/facts";
import { items } from "#contracts/items";
import { narration } from "#contracts/narration";
import { scene } from "#contracts/scene";
import { time } from "#contracts/time";
import { readValues, values } from "#contracts/values";

const id = z.string().trim().min(1).max(64);
const route = z.strictObject({
  id, from: id, to: id, name: z.string().trim().min(1).max(100).optional(),
  parts: z.int().min(1).max(1000),
  if: z.record(z.string(), z.union([
    z.array(id).min(1), z.strictObject({ min: z.int().optional(), max: z.int().optional() }),
  ])).default({}),
  needsItem: id.optional(),
  openParts: z.array(id).min(1).optional(),
  hazard: z.string().trim().min(1).max(500).optional(),
  narrate: z.boolean().default(false),
}).refine((r) => r.from !== r.to, "A route needs two different places");

const atlas = defineContract("atlas@1", {
  methods: {
    travel: {
      input: z.strictObject({ id, at: z.int().min(0) }),
      output: z.null(), effect: "write", callers: ["player"],
    },
  },
});

const settings = z.strictObject({
  routes: z.array(route).max(100).default([]).meta({ grows: true }),
}).refine(({ routes }) => new Set(routes.map((r) => r.id)).size === routes.length, "Route ids must be unique");
const uses = { scene, time, locks: every(activity), bags: every(items), providers: every(values), narrators: every(narration) };
const state = { visited: appendOnly(z.string()), pendingEncounter: z.string().nullable().default(null) };
type C = Ctx<typeof uses, typeof state, typeof settings>;
type Route = z.infer<typeof route>;

async function departures(ctx: C) {
  const { place, placeName } = await ctx.use.scene.current(null);
  const { part, elapsed } = await ctx.use.time.now(null);
  const routes = ctx.settings.routes.filter((r) => r.from === place);
  const bag = routes.some((r) => r.needsItem) ? await ctx.use.bags[0]?.list(null) : undefined;
  const current = routes.some((r) => Object.keys(r.if).length) ? await readValues(ctx.use.providers) : undefined;

  function blocked(r: Route): Exclude<Text, string> | undefined {
    if (r.openParts && !r.openParts.includes(part)) return { key: "closed", values: { parts: r.openParts.join(" / ") } };
    if (r.needsItem && !bag?.some((i) => i.id === r.needsItem)) return { key: "missing", values: { item: r.needsItem } };
    for (const [key, want] of Object.entries(r.if)) {
      const now = current?.get(key);
      const met = Array.isArray(want) ? typeof now === "string" && want.includes(now)
        : typeof now === "number" && now >= (want.min ?? -Infinity) && now <= (want.max ?? Infinity);
      if (!met) return { key: "condition" };
    }
  }

  const trips = routes.map((route) => ({
    route, blocked: blocked(route), narrator: route.hazard || route.narrate ? ctx.use.narrators[0] : undefined,
  }));
  return { place, placeName, elapsed, trips };
}

export default definePlugin({ id: "covel.atlas", settings, uses, state })
  .provide(atlas, {
    async travel({ id, at }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const { trips, elapsed } = await departures(ctx);
      const trip = trips.find((t) => t.route.id === id);
      if (!trip || at !== elapsed) throw fail("conflict", ctx.t("stale"));
      const { route, blocked, narrator } = trip;
      if (blocked) throw fail("not_allowed", ctx.t(blocked.key, blocked.values));

      // Settle elapsed deadlines at the origin before the destination can satisfy a goal.
      await ctx.use.time.skip({ parts: route.parts });
      await ctx.use.scene.move({ place: route.to });
      const { placeName } = await ctx.use.scene.current(null);
      const values = { name: placeName ?? route.to, parts: route.parts, hazard: route.hazard ?? "" };
      await ctx.show({ type: "text", text: { key: route.hazard ? "encounter" : "arrival", values } });
      if (narrator) {
        await ctx.state.set("pendingEncounter", id);
        await narrator.continue(null);
      }
      return null;
    },
  })
  .provide(changes, {
    async changed({ id, before, now }, ctx) {
      if (id !== "place" || typeof before !== "string" || typeof now !== "string") return null;
      const visited = await ctx.state.get("visited");
      for (const place of new Set([before, now])) {
        if (place && !visited.includes(place)) await ctx.state.append("visited", place);
      }
      return null;
    },
  })
  .provide(facts, {
    async tell(_, ctx): Promise<Record<string, string>> {
      const pending = await ctx.state.get("pendingEncounter");
      if (!pending) return {};
      const route = ctx.settings.routes.find((r) => r.id === pending)!;
      const { formatted } = await ctx.use.time.now(null);
      return { "atlas/arrival": ctx.t("fact", { time: formatted, route: route.name ?? route.to, hazard: route.hazard ?? "" }).trim() };
    },
    check: async (_, ctx) => await ctx.state.get("pendingEncounter") ? ctx.t("rule") : "",
  })
  .provide(after, {
    async after(_, ctx) {
      if (await ctx.state.get("pendingEncounter")) await ctx.state.set("pendingEncounter", null);
      return null;
    },
  })
  .provide(view, {
    async show(_, ctx) {
      if (!ctx.settings.routes.length) return [];
      const { place, placeName, trips, elapsed: at } = await departures(ctx);
      const visited = new Set(await ctx.state.get("visited"));
      if (place) visited.add(place);
      const discovered = new Set(visited);
      for (const r of ctx.settings.routes) if (visited.has(r.from)) discovered.add(r.to);
      const options: Extract<BlockInput, { type: "choices" }>["options"] = [];
      const rows = trips.map(({ route, blocked, narrator }) => {
        const { id, to, name, parts } = route;
        const label = { key: narrator ? "storyRoute" : "route", values: { name: name ?? to, parts } };
        if (!blocked) options.push({ label, call: "atlas@1/travel", input: { id, at } });
        return { name: label, value: blocked ?? { key: visited.has(to) ? "visited" : "new" } };
      });
      const panels: BlockInput[] = [{
        type: "card", title: { key: "title", values: { name: placeName ?? place ?? "", visited: visited.size, discovered: discovered.size } },
        text: rows.length ? undefined : { key: "empty" }, rows,
      }];
      if (options.length) panels.push({ type: "choices", options });
      return panels.map((block) => ({ place: "panel" as const, block }));
    },
  });
