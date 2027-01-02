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
import { holds, readValues, values } from "#contracts/values";

const id = z.string().trim().min(1).max(64);
const name = z.string().trim().min(1).max(100).optional();
const coordinate = z.number().min(0).max(100);
const conditions = z.record(z.string(), z.union([
  z.array(id).min(1), z.strictObject({ min: z.int().optional(), max: z.int().optional() }),
]));
const rule = conditions.refine((v) => Object.keys(v).length > 0, "A route rule needs at least one condition");
const route = z.strictObject({
  id, from: id, to: id, name,
  parts: z.int().min(1).max(1000),
  if: conditions.default({}),
  unless: rule.optional(),
  revealIf: rule.optional(),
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
  places: z.array(z.strictObject({ id, x: coordinate, y: coordinate, name })).max(40).default([])
    .refine((places) => new Set(places.map((p) => p.id)).size === places.length, "Place ids must be unique")
    .meta({ grows: true }),
}).refine(({ routes }) => new Set(routes.map((r) => r.id)).size === routes.length, "Route ids must be unique");
const uses = { scene, time, locks: every(activity), bags: every(items), providers: every(values), narrators: every(narration) };
const state = { visited: appendOnly(z.string()), pendingEncounter: z.string().nullable().default(null) };
type C = Ctx<typeof uses, typeof state, typeof settings>;
type Route = z.infer<typeof route>;
type Choices = Extract<BlockInput, { type: "choices" }>;

function mapLayout(settings: C["settings"], routes: Route[], visited: Set<string>, discovered: Set<string>, current: string | null, options: Map<string, number>): Choices["layout"] {
  const places = settings.places.filter(({ id }) => discovered.has(id));
  if (!places.length) return;
  const indices = new Map(places.map(({ id }, i) => [id, i]));
  const nodes = places.map(({ id, x, y, name }) => ({
    x, y, label: name ?? id, current: id === current, option: options.get(id),
  }));
  // Parallel and return trips share a line. Only routes explored from a visited origin appear.
  const edges = new Map<string, [number, number]>();
  for (const route of routes) {
    if (!visited.has(route.from)) continue;
    const a = indices.get(route.from), b = indices.get(route.to);
    if (a === undefined || b === undefined) continue;
    const pair: [number, number] = a < b ? [a, b] : [b, a];
    edges.set(pair.join(), pair);
    if (edges.size === 80) break;
  }
  return { kind: "spatial", nodes, edges: [...edges.values()] };
}

async function departures(ctx: C) {
  const { place, placeName } = await ctx.use.scene.current(null);
  const { part, elapsed } = await ctx.use.time.now(null);
  // Filter undiscovered paths before producing either buttons or map edges.
  const needsValues = ctx.settings.routes.some((r) => r.revealIf || (r.from === place && (r.unless || Object.keys(r.if).length)));
  const current = needsValues ? await readValues(ctx.use.providers) : new Map<string, number | string>();
  const visible = ctx.settings.routes.filter((r) => !r.revealIf || holds(current, r.revealIf));
  const routes = visible.filter((r) => r.from === place);
  const bag = routes.some((r) => r.needsItem) ? await ctx.use.bags[0]?.list(null) : undefined;

  function blocked(r: Route): Exclude<Text, string> | undefined {
    if (r.openParts && !r.openParts.includes(part)) return { key: "closed", values: { parts: r.openParts.join(" / ") } };
    if (r.needsItem && !bag?.some((i) => i.id === r.needsItem)) return { key: "missing", values: { item: r.needsItem } };
    if (!holds(current, r.if) || (r.unless && holds(current, r.unless))) return { key: "condition" };
  }

  const trips = routes.map((route) => ({
    route, blocked: blocked(route), narrator: route.hazard || route.narrate ? ctx.use.narrators[0] : undefined,
  }));
  return { place, placeName, elapsed, trips, visible };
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
      const { place, placeName, trips, visible, elapsed: at } = await departures(ctx);
      const visited = new Set(await ctx.state.get("visited"));
      if (place) visited.add(place);
      const discovered = new Set(visited);
      for (const r of visible) if (visited.has(r.from)) discovered.add(r.to);
      const options: Choices["options"] = [];
      const destinations = new Map<string, number>();
      const rows = trips.map(({ route, blocked, narrator }) => {
        const { id, to, name, parts } = route;
        const label = { key: narrator ? "storyRoute" : "route", values: { name: name ?? to, parts } };
        if (!blocked) {
          // Other routes to the same destination stay in the ordinary button row.
          if (!destinations.has(to)) destinations.set(to, options.length);
          options.push({ label, call: "atlas@1/travel", input: { id, at } });
        }
        return { name: label, value: blocked ?? { key: visited.has(to) ? "visited" : "new" } };
      });
      const panels: BlockInput[] = [{
        type: "card", title: { key: "title", values: { name: placeName ?? place ?? "", visited: visited.size, discovered: discovered.size } },
        text: rows.length ? undefined : { key: "empty" }, rows,
      }];
      const layout = mapLayout(ctx.settings, visible, visited, discovered, place, destinations);
      if (options.length || layout) panels.push({ type: "choices", options, layout });
      return panels.map((block) => ({ place: "panel" as const, block }));
    },
  });
