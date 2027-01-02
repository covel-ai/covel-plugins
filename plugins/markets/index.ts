import { z } from "zod";
import { defineContract, definePlugin, every, fail, view, type Ctx } from "#kernel";
import { activity, requireUnlocked } from "#contracts/activity";
import { changes } from "#contracts/changes";
import { facts } from "#contracts/facts";
import { items } from "#contracts/items";
import { scene } from "#contracts/scene";
import { sheet } from "#contracts/sheet";
import { time } from "#contracts/time";
import { readValues, values } from "#contracts/values";
import {
  MAX_FUNDS,
  MAX_HISTORY,
  MAX_TRADE_QTY,
  advanceSimulation,
  buyTotal,
  caravanSchema,
  partAt,
  planSchema,
  planTerms,
  sellTotal,
  settingsSchema,
  settlementSchema,
  type SheetDelta,
  type StockMap,
} from "./engine.ts";
import { buildFacts, buildPanel, findCargo, goodName, marketName, settlementText } from "./panel.ts";

const id = z.string().trim().min(1).max(64);
const tradeInput = z.strictObject({
  good: id,
  qty: z.int().min(1).max(MAX_TRADE_QTY),
  at: z.int().min(0),
  place: id,
  quote: z.int().min(1),
});

const markets = defineContract("markets@1", {
  methods: {
    buy: { input: tradeInput, output: z.null(), effect: "write", callers: ["player"] },
    sell: { input: tradeInput, output: z.null(), effect: "write", callers: ["player"] },
    dispatch: {
      input: z.strictObject({
        route: id,
        good: id,
        qty: z.int().min(1).max(10),
        plan: planSchema,
        at: z.int().min(0),
        place: id,
        fee: z.int().min(0),
        arriveAt: z.int().min(1),
      }),
      output: z.null(),
      effect: "write",
      callers: ["player"],
    },
  },
});

const uses = {
  scene,
  time,
  items,
  locks: every(activity),
  sheets: every(sheet),
  providers: every(values),
};

const state = {
  stocks: z.record(z.string(), z.record(z.string(), z.int().min(0).max(40))).nullable().default(null),
  syncedAt: z.int().min(0).default(0),
  funds: z.int().min(0).max(MAX_FUNDS).nullable().default(null),
  caravans: z.array(caravanSchema).default([]),
  nextSeq: z.int().min(1).default(1),
  history: z.array(settlementSchema).default([]),
};

type C = Ctx<typeof uses, typeof state, typeof settingsSchema>;

function currencyLabel(ctx: C): string {
  return ctx.settings.currencyName ?? ctx.t("currencyDefault");
}

async function readWallet(ctx: C) {
  const sheetId = ctx.settings.currencyValue;
  if (sheetId) {
    for (const owner of ctx.use.sheets) {
      const meta = (await owner.writable(null))[sheetId];
      if (meta?.kind !== "number" || meta.forward) continue;
      const current = (await readValues(ctx.use.providers)).get(sheetId);
      if (typeof current === "number") return { amount: current, max: meta.max, sheetId, owner };
    }
  }
  return { amount: (await ctx.state.get("funds")) ?? ctx.settings.startingFunds, max: MAX_FUNDS };
}

async function adjustFunds(ctx: C, wallet: Awaited<ReturnType<typeof readWallet>>, by: number): Promise<void> {
  if (by === 0) return;
  const { amount, max, owner, sheetId } = wallet;
  const clamped = Math.max(0, Math.min(max, amount + by));
  const delta = clamped - amount;
  if (delta === 0) return;
  if (owner && sheetId) await owner.change({ id: sheetId, by: delta });
  else await ctx.state.set("funds", clamped);
}

async function applySheetDeltas(ctx: C, deltas: readonly SheetDelta[]): Promise<void> {
  if (!deltas.length) return;
  const sheets = await Promise.all(ctx.use.sheets.map(async (client) => ({ client, writable: await client.writable(null) })));
  for (const { id, by } of deltas) {
    if (by === 0) continue;
    const owner = sheets.find((s) => Object.hasOwn(s.writable, id));
    const meta = owner?.writable[id];
    if (owner && meta?.kind === "number" && (!meta.forward || by > 0)) await owner.client.change({ id, by });
  }
}

async function readLedger(ctx: C, targetElapsed?: number) {
  const clock = await ctx.use.time.now(null);
  const wallet = await readWallet(ctx);
  const savedStocks = await ctx.state.get("stocks");
  const syncedAt = await ctx.state.get("syncedAt");
  const caravans = await ctx.state.get("caravans");
  const history = await ctx.state.get("history");
  const nextSeq = await ctx.state.get("nextSeq");
  const sim = advanceSimulation(ctx.settings, savedStocks, syncedAt, caravans, clock, targetElapsed ?? clock.elapsed, wallet);
  return { clock, wallet, savedStocks, syncedAt, history, nextSeq, sim };
}

async function syncToElapsed(ctx: C, targetElapsed?: number) {
  const ledger = await readLedger(ctx, targetElapsed);
  const { sim, savedStocks, syncedAt, history } = ledger;
  if (savedStocks === null || syncedAt !== sim.syncedAt || sim.settled.length > 0) {
    await ctx.state.set("stocks", sim.stocks);
    await ctx.state.set("syncedAt", sim.syncedAt);
    if (sim.settled.length) {
      await ctx.state.set("caravans", sim.active);
      await ctx.state.set("history", [...history, ...sim.settled].slice(-MAX_HISTORY));
      if (sim.totalPayout > 0) await adjustFunds(ctx, ledger.wallet, sim.totalPayout);
      await applySheetDeltas(ctx, sim.sheetDeltas);
      const currency = currencyLabel(ctx);
      await ctx.show({
        type: "card",
        title: { key: "caravanSettledTitle" },
        rows: sim.settled.map((s) => ({
          name: {
            key: "caravanRowName",
            values: { good: goodName(ctx.settings, s.good), qty: s.qty, to: marketName(ctx.settings, s.to) },
          },
          value: settlementText(ctx.settings, currency, (k, v) => ctx.t(k, v), s),
        })),
      });
    }
  }
  const wallet = sim.settled.length ? await readWallet(ctx) : ledger.wallet;
  return { ...ledger, wallet, previousBalance: ledger.wallet.amount };
}

async function prepareAction(ctx: C, place: string, at: number) {
  await requireUnlocked(ctx.use.locks);
  const here = await ctx.use.scene.current(null);
  const clock = await ctx.use.time.now(null);
  if (here.place !== place || clock.elapsed !== at) throw fail("conflict", ctx.t("stale"));
  return syncToElapsed(ctx, clock.elapsed);
}

function findListing(ctx: C, place: string, goodId: string) {
  const market = ctx.settings.markets.find((m) => m.place === place);
  const good = ctx.settings.goods.find((g) => g.id === goodId);
  const listing = market?.listings.find((l) => l.good === goodId);
  if (!market || !good || !listing) throw fail("not_found", ctx.t("unknownGood"));
  return { market, good, listing };
}

export default definePlugin({ id: "covel.markets", settings: settingsSchema, uses, state })
  .provide(markets, {
    async buy({ good: goodId, qty, at, place, quote }, ctx) {
      const { clock, wallet, sim } = await prepareAction(ctx, place, at);
      const { market, good, listing } = findListing(ctx, place, goodId);
      const stock = sim.stocks[place]![goodId]!;
      if (stock < qty) throw fail("conflict", ctx.t("outOfStock", { good: good.name, stock }));

      const expected = buyTotal(place, good, listing, stock, qty, clock.elapsed, clock.part);
      if (expected !== quote) throw fail("conflict", ctx.t("stale"));
      if (wallet.amount < expected) {
        throw fail("not_allowed", ctx.t("noFunds", { need: expected, have: wallet.amount, currency: currencyLabel(ctx) }));
      }

      const nextStocks: StockMap = { ...sim.stocks, [place]: { ...sim.stocks[place], [goodId]: stock - qty } };
      await ctx.state.set("stocks", nextStocks);
      await adjustFunds(ctx, wallet, -expected);
      await ctx.use.items.gain({ name: good.name, about: good.about, count: qty });
      await ctx.show({
        type: "text",
        text: { key: "bought", values: { qty, good: good.name, total: expected, currency: currencyLabel(ctx), place: market.name } },
      });
      return null;
    },

    async sell({ good: goodId, qty, at, place, quote }, ctx) {
      const { clock, wallet, sim } = await prepareAction(ctx, place, at);
      const { market, good, listing } = findListing(ctx, place, goodId);
      const stock = sim.stocks[place]![goodId]!;
      if (stock + qty > listing.cap) throw fail("not_allowed", ctx.t("stallFull", { good: good.name, room: listing.cap - stock }));

      const carried = findCargo(await ctx.use.items.list(null), good);
      if (!carried || carried.count < qty) throw fail("not_allowed", ctx.t("noCargo", { good: good.name }));

      const expected = sellTotal(place, good, listing, stock, qty, clock.elapsed, clock.part);
      if (expected !== quote) throw fail("conflict", ctx.t("stale"));
      if (wallet.amount + expected > wallet.max) {
        throw fail("not_allowed", ctx.t("walletFull", { room: wallet.max - wallet.amount, currency: currencyLabel(ctx) }));
      }

      const nextStocks: StockMap = { ...sim.stocks, [place]: { ...sim.stocks[place], [goodId]: stock + qty } };
      await ctx.state.set("stocks", nextStocks);
      await ctx.use.items.lose({ id: carried.id, count: qty });
      await adjustFunds(ctx, wallet, expected);
      await ctx.show({
        type: "text",
        text: { key: "sold", values: { qty, good: good.name, total: expected, currency: currencyLabel(ctx), place: market.name } },
      });
      return null;
    },

    async dispatch({ route: routeId, good: goodId, qty, plan, at, place, fee, arriveAt }, ctx) {
      const { clock, wallet, nextSeq, sim } = await prepareAction(ctx, place, at);
      const route = ctx.settings.routes.find((r) => r.id === routeId && r.from === place);
      const dest = route ? ctx.settings.markets.find((m) => m.place === route.to) : undefined;
      const good = ctx.settings.goods.find((g) => g.id === goodId);
      if (!route || !dest || !good || !dest.listings.some((l) => l.good === goodId)) {
        throw fail("not_found", ctx.t("unknownRoute"));
      }
      if (qty > route.maxCargo) throw fail("invalid_input", ctx.t("overCapacity", { max: route.maxCargo }));
      if (sim.active.length >= ctx.settings.maxActiveCaravans) {
        throw fail("not_allowed", ctx.t("caravanLimit", { max: ctx.settings.maxActiveCaravans }));
      }
      if (sim.active.some((c) => c.route === route.id)) throw fail("conflict", ctx.t("routeBusy", { route: route.name }));

      const terms = planTerms(route, plan, clock.elapsed);
      if (terms.fee !== fee || terms.arriveAt !== arriveAt) throw fail("conflict", ctx.t("stale"));

      const carried = findCargo(await ctx.use.items.list(null), good);
      if (!carried || carried.count < qty) throw fail("not_allowed", ctx.t("noCargo", { good: good.name }));
      if (wallet.amount < terms.fee) {
        throw fail("not_allowed", ctx.t("noFunds", { need: terms.fee, have: wallet.amount, currency: currencyLabel(ctx) }));
      }

      const seq = Math.max(nextSeq, ...sim.active.map((c) => c.seq + 1));
      const caravanId = ctx.id("caravan", (candidate) => sim.active.some((c) => c.id === candidate));
      await ctx.state.set("caravans", [
        ...sim.active,
        { id: caravanId, seq, route: route.id, to: route.to, good: good.id, qty, plan, arriveAt: terms.arriveAt },
      ]);
      await ctx.state.set("nextSeq", seq + 1);
      await adjustFunds(ctx, wallet, -terms.fee);
      await ctx.use.items.lose({ id: carried.id, count: qty });
      await ctx.show({
        type: "text",
        text: {
          key: "dispatched",
          values: {
            plan: ctx.t(`plan.${plan}`),
            qty,
            good: good.name,
            to: dest.name,
            parts: terms.parts,
            part: partAt(clock, terms.arriveAt),
            fee: terms.fee,
            currency: currencyLabel(ctx),
          },
        },
      });
      return null;
    },
  })
  .provide(changes, {
    async changed({ id: changedId, now }, ctx) {
      if (changedId !== "elapsed" || typeof now !== "number" || !ctx.settings.markets.length) return null;
      await syncToElapsed(ctx, now);
      return null;
    },
  })
  .provide(facts, {
    async tell(_, ctx) {
      if (!ctx.settings.markets.length) return {};
      const { clock, wallet, previousBalance, sim } = await syncToElapsed(ctx);
      const here = await ctx.use.scene.current(null);
      const current = buildFacts(
        ctx.settings,
        clock,
        here.place,
        sim.stocks,
        sim.active,
        wallet.amount,
        currencyLabel(ctx),
        (k, v) => ctx.t(k, v),
      );
      // The sheet may already have reported its balance before this catch-up settlement.
      if (previousBalance !== wallet.amount) {
        const receipt = ctx.t("factReceipt", { before: previousBalance, after: wallet.amount, currency: currencyLabel(ctx) });
        current["markets/here"] = [receipt, current["markets/here"]].filter(Boolean).join(" ");
      }
      return current;
    },
    check: async (_, ctx) => ctx.settings.markets.length ? ctx.t("rule") : "",
  })
  .provide(view, {
    async show(_, ctx) {
      if (!ctx.settings.markets.length) return [];
      const { clock, wallet, history, nextSeq, sim } = await readLedger(ctx);
      const here = await ctx.use.scene.current(null);
      const bag = await ctx.use.items.list(null);
      return buildPanel({
        settings: ctx.settings,
        clock,
        place: here.place ?? "",
        placeName: here.placeName,
        bag,
        stocks: sim.stocks,
        active: sim.active,
        recent: [...history, ...sim.settled].slice(-2),
        pending: sim.settled.length > 0,
        wallet: { amount: Math.min(wallet.max, wallet.amount + sim.totalPayout), max: wallet.max },
        nextSeq,
        currency: currencyLabel(ctx),
        t: (k, v) => ctx.t(k, v),
      });
    },
  });
