import { z } from "zod";
import { defineContract, definePlugin, every, fail, kernel, main, view, type Ctx } from "#kernel";
import { activity } from "#contracts/activity";
import { combat } from "#contracts/combat";
import { facts } from "#contracts/facts";
import { health } from "#contracts/health";

const id = "covel.combat-card";
const action = z.union([
  z.strictObject({ action: z.literal("play"), index: z.int().min(0) }),
  z.strictObject({ action: z.enum(["endTurn", "flee"]) }),
]);
const cards = defineContract("combat-card@1", {
  methods: { act: { input: action, output: z.null(), effect: "write", callers: ["player"] } },
});

const card = z.enum(["cut", "guard", "riposte", "lunge", "step", "focus"]);
type Card = z.infer<typeof card>;
const deck: Card[] = ["cut", "cut", "cut", "guard", "guard", "guard", "riposte", "riposte", "step", "step", "lunge", "focus"];
const seed = z.int().min(1).max(2147483646);
const settings = z.strictObject({ seed: seed.optional() });
const fightSchema = z.strictObject({
  enemy: z.string(), enemyHp: z.int(), enemyMax: z.int(), attack: z.int(),
  hp: z.int(), maxHp: z.int(), block: z.int(), energy: z.int(), turn: z.int(), seed,
  draw: z.array(card), hand: z.array(card), discard: z.array(card),
});
type Fight = z.infer<typeof fightSchema>;
const state = { fight: fightSchema.nullable().default(null) };
const uses = { kernel, health: every(health) };
type C = Ctx<typeof uses, typeof state, typeof settings>;

// Persist the Park-Miller sequence alongside the piles so undo repeats draws across reshuffles.
function draw(f: Fight, count: number) {
  for (let i = 0; i < count; i++) {
    if (!f.draw.length) [f.draw, f.discard] = [f.discard, []];
    if (!f.draw.length) return;
    f.seed = (f.seed * 16807) % 2147483647;
    const index = Math.floor((f.seed / 2147483647) * f.draw.length);
    f.hand.push(...f.draw.splice(index, 1));
  }
}

function deal(f: Fight) {
  f.turn++;
  f.energy = 3;
  f.block = 0;
  f.discard.push(...f.hand);
  f.hand = [];
  draw(f, 4);
}

function intent(f: Fight) {
  if (f.turn % 3 === 0) return { key: "recover", damage: 0 };
  if (f.turn % 3 === 2) return { key: "heavy", damage: f.attack * 2 };
  return { key: "strike", damage: f.attack };
}

// Previews and actual plays use the same numbers, including Block gained earlier this turn.
function effect(f: Fight, name: Card) {
  const counter = Math.min(f.block, intent(f).damage);
  return {
    cut: { cost: 1, damage: 4, block: 0, draw: 0 },
    guard: { cost: 1, damage: 0, block: 5, draw: 0 },
    riposte: { cost: 1, damage: 2 + counter, block: 0, draw: 0 },
    lunge: { cost: 2, damage: 9, block: 0, draw: 0 },
    step: { cost: 1, damage: 0, block: 3, draw: 1 },
    focus: { cost: 0, damage: 0, block: 0, draw: 2 },
  }[name];
}

async function current(ctx: C) {
  const f = await ctx.state.get("fight");
  if (!f) return null;
  const kept = await ctx.use.health[0]?.get(null);
  if (kept) { f.hp = kept.now; f.maxHp = kept.max; }
  return { f, kept };
}

async function finish(ctx: C, f: Fight, outcome: "won" | "lost" | "fled") {
  await ctx.state.set("fight", null);
  await ctx.show({ type: "text", text: { key: outcome, values: { enemy: f.enemy } } });
  return ctx.use.kernel.handoff({
    data: { reason: "combat", enemy: f.enemy, outcome, playerHp: f.hp, playerMaxHp: f.maxHp },
  });
}

async function act(ctx: C, move: z.infer<typeof action> | { action: "attack" | "defend" }) {
  const live = await current(ctx);
  if (!live) throw fail("not_allowed", ctx.t("idle"));
  const { f, kept } = live;
  if (f.hp <= 0) return finish(ctx, f, "lost");
  if (move.action === "flee") return finish(ctx, f, "fled");
  if (move.action === "endTurn") {
    const damage = Math.max(0, intent(f).damage - f.block);
    f.hp = Math.max(0, f.hp - damage);
    if (kept && damage) await ctx.use.health[0]!.set({ now: f.hp });
    await ctx.show({ type: "text", text: { key: "taken", values: { enemy: f.enemy, damage } } });
    if (!f.hp) return finish(ctx, f, "lost");
    deal(f);
  } else {
    const index = move.action === "play" ? move.index : f.hand.findIndex((name) => {
      const card = effect(f, name);
      return card.cost <= f.energy && (move.action === "attack" ? card.damage : card.block) > 0;
    });
    const name = f.hand[index];
    if (!name) throw fail("invalid_input", ctx.t("missing"));
    const values = effect(f, name);
    if (values.cost > f.energy) throw fail("not_allowed", ctx.t("tired"));
    f.hand.splice(index, 1);
    f.energy -= values.cost;
    f.block += values.block;
    f.enemyHp = Math.max(0, f.enemyHp - values.damage);
    draw(f, values.draw);
    f.discard.push(name);
    await ctx.show({ type: "text", text: { key: name, values } });
    if (!f.enemyHp) return finish(ctx, f, "won");
  }
  await ctx.state.set("fight", f);
  return null;
}

async function status(ctx: C) {
  const live = await current(ctx);
  if (!live) return "";
  const { f } = live;
  return ctx.t("status", {
    enemy: f.enemy, enemyHp: f.enemyHp, hp: f.hp, block: f.block, energy: f.energy, damage: intent(f).damage,
  });
}

export default definePlugin({ id, uses, state, settings })
  .provide(combat, {
    async start({ enemy, hp, attack }, ctx) {
      if (await ctx.state.get("fight")) throw fail("conflict", ctx.t("locked"));
      const kept = await ctx.use.health[0]?.get(null);
      if (kept && kept.now <= 0) throw fail("not_allowed", ctx.t("down"));
      const f: Fight = {
        enemy, enemyHp: hp, enemyMax: hp, attack, hp: kept?.now ?? 20, maxHp: kept?.max ?? 20,
        turn: 0, energy: 0, block: 0, seed: ctx.settings.seed ?? 1 + Math.floor(ctx.random() * 2147483646),
        draw: [...deck], hand: [], discard: [],
      };
      deal(f);
      await ctx.state.set("fight", f);
      return ctx.use.kernel.handoff({ to: id, data: null });
    },
    attack: (_, ctx) => act(ctx, { action: "attack" }),
    defend: (_, ctx) => act(ctx, { action: "defend" }),
    flee: (_, ctx) => act(ctx, { action: "flee" }),
  })
  .provide(cards, { act: (move, ctx) => act(ctx, move) })
  .provide(main, {
    async takeOver(_, ctx) {
      const f = await ctx.state.get("fight");
      if (f) await ctx.show({ type: "text", text: { key: "begin", values: { enemy: f.enemy } } });
      return null;
    },
    async respond({ text }, ctx) {
      const cmd = text.trim().toLowerCase();
      const play = /^(?:play\s+)?([1-9]\d*)$/.exec(cmd);
      if (play) return act(ctx, { action: "play", index: Number(play[1]) - 1 });
      if (cmd === "end" || cmd === "endturn") return act(ctx, { action: "endTurn" });
      if (cmd === "flee") return act(ctx, { action: "flee" });
      await ctx.show({ type: "text", text: { key: "commands" } });
      return null;
    },
  })
  .provide(activity, {
    locked: async (_, ctx) => await ctx.state.get("fight") ? { locked: true, reason: ctx.t("locked") } : { locked: false },
  })
  .provide(facts, {
    async tell(_, ctx) {
      const text = await status(ctx);
      return text ? { "combat-card.duel": text } : ({} as Record<string, string>);
    },
    check: (_, ctx) => status(ctx),
  })
  .provide(view, {
    async show(_, ctx) {
      const live = await current(ctx);
      if (!live) return [];
      const { f } = live;
      const { key, damage } = intent(f);
      const call = "combat-card@1/act";
      const hand = f.hand.map((name, index) => {
        const values = effect(f, name);
        const energy = f.energy - values.cost;
        // Labels retain the full cost and effect even when the preview is hidden.
        const description = energy < 0 ? { key: "tired" } : { key: "preview", values: {
          energy, hp: Math.max(0, f.enemyHp - values.damage), block: f.block + values.block,
          hand: f.hand.length - 1 + Math.min(values.draw, f.draw.length + f.discard.length),
        } };
        return { label: { key: name, values }, description, call, input: { action: "play", index } };
      });
      return [
        { place: "focus" as const, block: {
          type: "card" as const, title: { key: "turn", values: { turn: f.turn } },
          rows: [
            { name: { key: "you" }, value: `${f.hp}/${f.maxHp}` },
            { name: { key: "block" }, value: String(f.block) },
            { name: { key: "energy" }, value: String(f.energy) },
            { name: f.enemy, value: `${f.enemyHp}/${f.enemyMax}`, share: f.enemyHp / f.enemyMax },
            { name: { key: "intent" }, value: { key, values: { damage, taken: Math.max(0, damage - f.block) } } },
            { name: { key: "piles" }, value: `${f.draw.length} / ${f.discard.length}` },
          ],
        } },
        ...(hand.length > 0 ? [{ place: "focus" as const, block: { type: "choices" as const, layout: { kind: "hand" as const }, options: hand } }] : []),
        { place: "focus" as const, block: {
          type: "choices" as const,
          options: [
            { label: { key: "end" }, call, input: { action: "endTurn" } },
            { label: { key: "flee" }, call, input: { action: "flee" } },
          ],
        } },
      ];
    },
  });
