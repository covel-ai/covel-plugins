import { z } from "zod";
import { defineContract, definePlugin, every, fail, view, type BlockInput, type Ctx } from "#kernel";
import { activity, requireUnlocked } from "#contracts/activity";
import { items } from "#contracts/items";
import { scene } from "#contracts/scene";
import { time } from "#contracts/time";
import { plan } from "./plan.ts";

const floors = defineContract("supply-floors@1", {
  methods: {
    read: {
      input: z.null(), output: z.array(z.strictObject({ id: z.string(), count: z.int().min(1) })),
      effect: "read", callers: ["plugin"],
    },
  },
});

const recipe = z.strictObject({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(60),
  materials: z.array(z.strictObject({
    id: z.string().trim().min(1).max(60), name: z.string().min(1).max(60), count: z.int().min(1).max(999),
  })).min(1).max(8),
  yield: z.int().min(1).max(999),
  place: z.string().min(1).optional(),
  station: z.string().min(1).optional(),
});

const blueprints = defineContract("field-recipes@1", {
  methods: {
    list: { input: z.null(), output: z.array(recipe), effect: "read", callers: ["plugin"] },
  },
});

const workshop = defineContract("field-workshop@1", {
  methods: {
    make: {
      input: z.strictObject({ recipe: z.string(), batches: z.int().min(1).max(10), at: z.int().min(0) }),
      output: z.null(), effect: "write", callers: ["player"],
    },
  },
});

const uses = { items, time, locks: every(activity), scenes: every(scene), guards: every(floors), sources: every(blueprints) };
const settings = z.strictObject({
  recipes: z.array(recipe).max(30).default([]).meta({ grows: true }),
  batchLimit: z.int().min(1).max(10).default(5).meta({ player: true }),
});
type C = Ctx<typeof uses, {}, typeof settings>;

async function offers(ctx: C) {
  const list = [...ctx.settings.recipes];
  for (const book of ctx.use.sources) list.push(...await book.list(null));
  if (list.length > 30 || new Set(list.map((r) => r.id)).size !== list.length)
    throw fail("invalid_input", ctx.t("bad_book"));
  const bag = await ctx.use.items.list(null);
  const reserves: { id: string; count: number }[] = [];
  for (const guard of ctx.use.guards) reserves.push(...await guard.read(null));
  const place = (await ctx.use.scenes[0]?.current(null))?.place;
  return list.map((r) => ({
    recipe: r, here: !r.place || r.place === place,
    ...plan(r.materials, bag, reserves, ctx.settings.batchLimit),
  }));
}

export default definePlugin({ id: "covel.field-workshop", uses, settings })
  .provide(workshop, {
    async make({ recipe, batches, at }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const clock = await ctx.use.time.now(null);
      const offer = (await offers(ctx)).find((o) => o.recipe.id === recipe);
      if (!offer || !offer.here || offer.max < batches || at !== clock.elapsed)
        throw fail("conflict", ctx.t("refresh"));
      for (const line of offer.lines) await ctx.use.items.lose({ id: line.id, count: line.count * batches });
      const { name, yield: amount } = offer.recipe;
      await ctx.use.items.gain({ name, count: batches * amount });
      await ctx.use.time.skip({ to: clock.parts[(clock.parts.indexOf(clock.part) + 1) % clock.parts.length]! });
      await ctx.show({ type: "text", text: { key: "finished", values: { name, count: batches * amount } } });
      return null;
    },
  })
  .provide(view, {
    async show(_, ctx) {
      const list = await offers(ctx);
      const panels: BlockInput[] = [{
        type: "card", title: { key: "title" }, text: { key: list.length ? "tip" : "empty" },
        rows: list.map(({ recipe: r, here, lines }) => ({
          name: r.name + " × " + r.yield,
          value: here ? lines.map((l) => ctx.t("material", l)).join(" · ") : { key: "place", values: { station: r.station ?? r.place! } },
        })),
      }];
      const { elapsed: at } = await ctx.use.time.now(null);
      const options = list.flatMap(({ recipe: r, max, here }) => {
        if (!here || !max) return [];
        return (max > 1 ? [1, max] : [1]).map((batches) => ({
          label: { key: "make", values: { name: r.name, count: batches * r.yield } },
          call: "field-workshop@1/make", input: { recipe: r.id, batches, at },
        }));
      });
      if (options.length) panels.push({ type: "choices", options });
      return panels.map((block) => ({ place: "panel" as const, block }));
    },
  });
