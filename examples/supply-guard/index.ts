import { z } from "zod";
import { defineContract, definePlugin, every, fail, view, type BlockInput, type Ctx } from "#kernel";
import { activity, requireUnlocked } from "#contracts/activity";
import { facts } from "#contracts/facts";
import { items, type ItemView } from "#contracts/items";

const floors = defineContract("supply-floors@1", {
  methods: {
    read: {
      input: z.null(), output: z.array(z.strictObject({ id: z.string(), count: z.int().min(1) })),
      effect: "read", callers: ["plugin"],
    },
  },
});

const guard = defineContract("supply-guard@1", {
  methods: {
    reserve: {
      input: z.strictObject({ id: z.string().min(1), count: z.int().min(0).max(9999) }),
      output: z.null(), effect: "write", callers: ["player"],
    },
  },
});

const uses = { items, locks: every(activity) };
const state = {
  stock: z.array(z.strictObject({ id: z.string(), name: z.string(), count: z.int() })).default([]),
};
const settings = z.strictObject({
  warnOnly: z.boolean().default(false).meta({ player: true }),
});
type C = Ctx<typeof uses, typeof state, typeof settings>;

async function report(ctx: C, bag: ItemView[]) {
  const stock = await ctx.state.get("stock");
  return stock.map(({ id, name, count }) => {
    const held = bag.find((i) => i.id === id)?.count ?? 0;
    return { id, name, count, held, short: Math.max(0, count - held) };
  });
}

export default definePlugin({ id: "covel.supply-guard", uses, state, settings })
  .provide(floors, {
    async read(_, ctx) {
      return (await ctx.state.get("stock")).map(({ id, count }) => ({ id, count }));
    },
  })
  .provide(guard, {
    async reserve({ id, count }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const stock = await ctx.state.get("stock");
      const prev = stock.find((i) => i.id === id);
      const item = (await ctx.use.items.list(null)).find((i) => i.id === id) ?? prev;
      if (!item || (!count && !prev)) throw fail("not_found", ctx.t("unknown"));
      if (count === prev?.count) throw fail("conflict", ctx.t("same"));
      const next = stock.filter((i) => i.id !== id);
      if (count) next.push({ id, count, name: item.name });
      if (next.length > 20) throw fail("not_allowed", ctx.t("limit"));
      await ctx.state.set("stock", next);
      await ctx.show({ type: "text", text: { key: count ? "reserved" : "released", values: { name: item.name, count } } });
      return null;
    },
  })
  .provide(facts, {
    async tell(_, ctx) {
      const result: Record<string, string> = {};
      for (const row of await report(ctx, await ctx.use.items.list(null))) {
        if (row.short) result["supply-guard/" + row.id] = ctx.t("shortage", { name: row.name, count: row.short });
      }
      return result;
    },
    async check(_, ctx) { return ctx.t("rule"); },
  })
  .provide(view, {
    async show(_, ctx) {
      const bag = await ctx.use.items.list(null);
      const stock = await report(ctx, bag);
      const visible = stock.filter((s) => !ctx.settings.warnOnly || s.short);
      const panels: BlockInput[] = [{
        type: "card", title: { key: "title" }, text: { key: stock.length ? "tip" : "intro" },
        rows: visible.map(({ name, held, count, short }) => ({
          name, value: { key: short ? "missing" : "enough", values: { held, count, short, spare: held - count } },
          share: Math.min(1, held / count),
        })),
      }];
      // Keep zero-stock entries addressable even when the item disappears from the bag.
      const options = [...stock, ...bag.filter((i) => !stock.some((s) => s.id === i.id))]
        .map((i) => ({ value: i.id, label: i.name }));
      for (let n = 0; n < options.length; n += 100) {
        panels.push({
          type: "form", title: { key: "edit" }, call: "supply-guard@1/reserve", submit: { key: "apply" },
          fields: [
            { kind: "select", name: "id", label: { key: "item" }, value: options[n]!.value, options: options.slice(n, n + 100) },
            { kind: "number", name: "count", label: { key: "floor" }, value: 1, min: 0, max: 9999 },
          ],
        });
      }
      return panels.map((block) => ({ place: "panel" as const, block }));
    },
  });
