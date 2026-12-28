import { z } from "zod";
import { defineContract, definePlugin, every, fail, view, type BlockInput, type Ctx } from "#kernel";
import { activity, requireUnlocked } from "#contracts/activity";
import { items, type ItemView } from "#contracts/items";
import { swapPlan } from "./swap.ts";

const piece = z.strictObject({ id: z.string(), name: z.string(), slot: z.string() });
const bank = z.enum(["A", "B", "C"]);
const stored = z.strictObject({ bank, label: z.string(), pieces: z.array(piece), revision: z.int() });
const uses = { items, locks: every(activity) };
const state = { outfits: z.array(stored).default([]) };
type C = Ctx<typeof uses, typeof state>;
const rack = defineContract("loadout-rack@1", {
  methods: {
    save: {
      input: z.strictObject({ bank, label: z.string().trim().min(1).max(32) }),
      effect: "write", callers: ["player"], output: z.null(),
    },
    wear: {
      input: z.strictObject({ bank, revision: z.int() }),
      effect: "write", callers: ["player"], output: z.null(),
    },
  },
});

function describe(ctx: C, gear: ItemView) {
  const { armor, damage, check } = gear.effects ?? {};
  const stats = [
    armor && ctx.t("armor", { armor }), damage && ctx.t("damage", { damage }),
    check && check.attribute + " " + (check.modifier > 0 ? "+" : "") + check.modifier,
  ].filter(Boolean);
  return gear.name + (stats.length ? " (" + stats.join(", ") + ")" : "");
}

export default definePlugin({ id: "covel.loadout-rack", uses, state })
  .provide(rack, {
    async save({ bank, label }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const worn = (await ctx.use.items.list(null)).filter((i) => i.equipped);
      if (!worn.length || worn.length > 20) throw fail("not_allowed", ctx.t("limit"));
      const pieces = worn.map(({ id, name, slot }) => ({ id, name, slot: slot ?? "" }));
      const outfits = (await ctx.state.get("outfits")).filter((o) => o.bank !== bank);
      outfits.push({ bank, label, pieces, revision: ctx.step.seq });
      await ctx.state.set("outfits", outfits.sort((a, b) => a.bank < b.bank ? -1 : 1));
      await ctx.show({ type: "text", text: { key: "saved", values: { bank, label } } });
      return null;
    },
    async wear({ bank, revision }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const saved = (await ctx.state.get("outfits")).find((o) => o.bank === bank && o.revision === revision);
      if (!saved) throw fail("conflict", ctx.t("refresh"));
      const plan = swapPlan(await ctx.use.items.list(null), saved.pieces);
      if (plan.missing.length || plan.active) throw fail("conflict", ctx.t("refresh"));
      for (const { id } of plan.takeOff) await ctx.use.items.unequip({ id });
      for (const { id } of plan.putOn) await ctx.use.items.equip({ id });
      await ctx.show({ type: "text", text: { key: "worn", values: { label: saved.label } } });
      return null;
    },
  })
  .provide(view, {
    async show(_, ctx) {
      const bag = await ctx.use.items.list(null);
      const outfits = await ctx.state.get("outfits");
      const worn = bag.filter((i) => i.equipped);
      const sets = outfits.map((o) => ({ ...o, ...swapPlan(bag, o.pieces) }));
      const panels: BlockInput[] = [{
        type: "card", title: { key: "title" }, text: { key: "intro" },
        rows: sets.map((o) => ({
          name: o.bank + " · " + o.label,
          value: o.missing.length
            ? { key: "missing", values: { names: o.missing.map((p) => p.name).join(", ") } }
            : (o.active ? ctx.t("active") + " · " : "") + o.pieces.map((p) => describe(ctx, bag.find((i) => i.id === p.id)!)).join(" / "),
        })),
      }];
      const options = sets.filter((o) => !o.missing.length && !o.active).map(({ label, bank, revision }) => ({
        label: { key: "wear", values: { label, bank } }, call: "loadout-rack@1/wear", input: { bank, revision },
      }));
      if (options.length) panels.push({ type: "choices", options });
      if (worn.length && worn.length <= 20) panels.push({
        type: "form", title: { key: "save" }, call: "loadout-rack@1/save", submit: { key: "store" },
        fields: [
          { kind: "select", name: "bank", label: { key: "bank" }, value: bank.options.find((b) => !outfits.some((o) => o.bank === b)) ?? "A",
            options: bank.options.map((value) => ({ value, label: value + " · " + (outfits.find((o) => o.bank === value)?.label ?? ctx.t("empty")) })) },
          { kind: "text", name: "label", label: { key: "label" }, value: "", placeholder: { key: "placeholder" } },
        ],
      });
      return panels.map((block) => ({ place: "panel" as const, block }));
    },
  });
