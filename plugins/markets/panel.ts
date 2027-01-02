import type { BlockInput, Text } from "#kernel";
import type { ItemView } from "#contracts/items";
import {
  bestOpportunity,
  buyTotal,
  isShortage,
  maxSellBatchQty,
  partAt,
  projectCaravan,
  sellTotal,
  stockSignal,
  type Caravan,
  type ClockInfo,
  type Good,
  type Plan,
  type Settings,
  type Settlement,
  type StockMap,
  type Wallet,
} from "./engine.ts";

type Choices = Extract<BlockInput, { type: "choices" }>;
type Translate = (key: string, values?: Record<string, string | number>) => string;

const PLANS: readonly Plan[] = ["guild", "smuggle", "relief"];

export function findCargo(bag: readonly ItemView[], good: Good): ItemView | undefined {
  const lower = good.name.toLowerCase();
  return bag.find((item) => item.name.toLowerCase() === lower);
}

export function goodName(settings: Settings, goodId: string): string {
  return settings.goods.find((g) => g.id === goodId)?.name ?? goodId;
}

export function marketName(settings: Settings, place: string): string {
  return settings.markets.find((m) => m.place === place)?.name ?? place;
}

export function settlementText(settings: Settings, currency: string, t: Translate, s: Settlement): Text {
  const values = {
    plan: t(`plan.${s.plan}`),
    good: goodName(settings, s.good),
    qty: s.qty,
    delivered: s.delivered,
    lost: s.lost,
    overflow: s.overflow,
    to: marketName(settings, s.to),
    payout: s.payout,
    clipped: s.clipped,
    currency,
  };
  let baseKey: string;
  if (s.intercepted) baseKey = "settledIntercepted";
  else if (s.plan === "relief") baseKey = s.shortageEased && s.delivered > 0 ? "settledReliefBonus" : "settledRelief";
  else baseKey = s.shortageEased && s.delivered > 0 ? `settledBonus.${s.plan}` : "settledClean";

  const base = t(baseKey, values);
  const notes: string[] = [];
  if (s.overflow > 0) notes.push(t("noteOverflow", values));
  if (s.clipped > 0) notes.push(t("noteClipped", values));
  return notes.length ? t("withNotes", { base, notes: notes.join("; ") }) : { key: baseKey, values };
}

export function buildFacts(
  settings: Settings,
  clock: ClockInfo,
  place: string | null,
  stocks: StockMap,
  active: readonly Caravan[],
  funds: number,
  currency: string,
  t: Translate,
): Record<string, string> {
  const out: Record<string, string> = {};
  const market = place ? settings.markets.find((m) => m.place === place) : undefined;
  if (market) {
    const scarce = market.listings
      .filter((l) => isShortage(l, stocks[market.place]?.[l.good] ?? l.stock))
      .map((l) => goodName(settings, l.good));
    out["markets/here"] = t(scarce.length ? "factMarketShortage" : "factMarketSteady", {
      place: market.name,
      funds,
      currency,
      goods: scarce.join(", "),
    });
  }
  for (const c of active) {
    out[`markets/caravan-${c.id}`] = t("factCaravan", {
      plan: t(`plan.${c.plan}`),
      qty: c.qty,
      good: goodName(settings, c.good),
      to: marketName(settings, c.to),
      left: Math.max(0, c.arriveAt - clock.elapsed),
    });
  }
  return out;
}

export function buildPanel(input: {
  settings: Settings;
  clock: ClockInfo;
  place: string;
  placeName?: string;
  bag: readonly ItemView[];
  stocks: StockMap;
  active: readonly Caravan[];
  recent: readonly Settlement[];
  pending: boolean;
  wallet: Wallet;
  nextSeq: number;
  currency: string;
  t: Translate;
}): { place: "panel"; block: BlockInput }[] {
  const { settings, clock, place, placeName, bag, stocks, active, recent, wallet, nextSeq, currency, t } = input;
  const market = settings.markets.find((m) => m.place === place);
  const rows: { name: Text; value: Text; share?: number }[] = [];
  const tradeOptions: Choices["options"] = [];
  const caravanOptions: Choices["options"] = [];

  if (market) {
    for (const listing of market.listings) {
      const good = settings.goods.find((g) => g.id === listing.good)!;
      const stock = stocks[place]![good.id]!;
      const held = findCargo(bag, good)?.count ?? 0;
      const isPeak = listing.peakPart === clock.part;
      const ask = stock > 0 ? buyTotal(place, good, listing, stock, 1, clock.elapsed, clock.part) : 0;
      const bid = stock < listing.cap ? sellTotal(place, good, listing, stock, 1, clock.elapsed, clock.part) : 0;
      const signal = t(`signal.${stockSignal(listing, stock, isPeak)}`);

      rows.push({
        name: held > 0 ? { key: "goodCarried", values: { good: good.name, held } } : good.name,
        value: stock === 0
          ? { key: "quoteEmpty", values: { sell: bid, cap: listing.cap, signal } }
          : stock >= listing.cap
            ? { key: "quoteFull", values: { buy: ask, stock, cap: listing.cap, signal } }
            : { key: "quoteRow", values: { buy: ask, sell: bid, stock, cap: listing.cap, signal } },
        share: listing.cap > 0 ? stock / listing.cap : 0,
      });

      if (stock > 0 && wallet.amount >= ask) {
        tradeOptions.push({
          label: { key: "buyOne", values: { good: good.name, price: ask, currency } },
          call: "markets@1/buy",
          input: { good: good.id, qty: 1, at: clock.elapsed, place, quote: ask },
        });
      }
      const maxBatch = held > 0 && stock < listing.cap
        ? maxSellBatchQty(place, good, listing, stock, held, clock, wallet)
        : 0;
      if (maxBatch >= 1) {
        tradeOptions.push({
          label: { key: "sellOne", values: { good: good.name, price: bid, currency } },
          call: "markets@1/sell",
          input: { good: good.id, qty: 1, at: clock.elapsed, place, quote: bid },
        });
      }
      if (maxBatch > 1) {
        const batch = sellTotal(place, good, listing, stock, maxBatch, clock.elapsed, clock.part);
        tradeOptions.push({
          label: { key: "sellBatch", values: { qty: maxBatch, good: good.name, price: batch, currency } },
          call: "markets@1/sell",
          input: { good: good.id, qty: maxBatch, at: clock.elapsed, place, quote: batch },
        });
      }
    }

    for (const route of settings.routes.filter((r) => r.from === place)) {
      const dest = settings.markets.find((m) => m.place === route.to)!;
      const opp = bestOpportunity(settings, stocks, active, dest, clock, clock.elapsed + route.parts, wallet);
      rows.push({
        name: { key: "routePreviewName", values: { name: route.name, parts: route.parts } },
        value: opp
          ? {
            key: route.patrolParts.length ? "routePreviewPatrol" : "routePreviewClear",
            values: { good: opp.good.name, bid: opp.bid, currency, patrol: route.patrolParts.join(" / ") },
          }
          : { key: "routePreviewSaturated" },
      });

      if (active.length < settings.maxActiveCaravans && !active.some((c) => c.route === route.id)) {
        for (const good of settings.goods) {
          const held = findCargo(bag, good)?.count ?? 0;
          if (held <= 0 || !dest.listings.some((l) => l.good === good.id)) continue;
          const qty = Math.min(held, route.maxCargo);
          for (const plan of PLANS) {
            const proj = projectCaravan(settings, stocks, active, nextSeq, clock, route, good, qty, plan, wallet);
            if (wallet.amount < proj.fee) continue;
            const descKey = proj.intercepted
              ? "planDescPatrol"
              : plan === "relief"
                ? (proj.shortageEased && proj.delivered > 0 ? "planDescReliefBonus" : "planDescRelief")
                : proj.shortageEased && proj.delivered > 0
                  ? `planDescBonus.${plan}`
                  : "planDescSafe";
            const vals = {
              fee: proj.fee,
              parts: proj.parts,
              part: proj.arrivePart,
              payout: proj.payout,
              net: proj.net,
              currency,
              lost: proj.lost,
              overflow: proj.overflow,
              clipped: proj.clipped,
            };
            const notes: string[] = [];
            if (proj.overflow > 0) notes.push(t("noteOverflow", vals));
            if (proj.clipped > 0) notes.push(t("noteClipped", vals));
            const description: Text = notes.length
              ? t("withNotes", { base: t(descKey, vals), notes: notes.join("; ") })
              : { key: descKey, values: vals };
            caravanOptions.push({
              label: { key: "dispatchLabel", values: { plan: t(`plan.${plan}`), qty, good: good.name, to: dest.name } },
              description,
              call: "markets@1/dispatch",
              input: {
                route: route.id,
                good: good.id,
                qty,
                plan,
                at: clock.elapsed,
                place,
                fee: proj.fee,
                arriveAt: proj.arriveAt,
              },
            });
          }
        }
      }
    }
  }

  for (const c of active) {
    const route = settings.routes.find((r) => r.id === c.route);
    const arrivePart = partAt(clock, c.arriveAt);
    const intercepted = c.plan === "smuggle" && Boolean(route?.patrolParts.includes(arrivePart));
    rows.push({
      name: { key: "caravanRowName", values: { good: goodName(settings, c.good), qty: c.qty, to: marketName(settings, c.to) } },
      value: {
        key: intercepted ? "caravanInTransitRisk" : "caravanInTransit",
        values: { plan: t(`plan.${c.plan}`), left: Math.max(0, c.arriveAt - clock.elapsed), part: arrivePart },
      },
    });
  }

  for (const s of recent) {
    rows.push({
      name: { key: "recentCaravanName", values: { good: goodName(settings, s.good), to: marketName(settings, s.to) } },
      value: settlementText(settings, currency, t, s),
    });
  }

  const panels: BlockInput[] = [{
    type: "card",
    title: { key: input.pending ? "pendingTitle" : "title", values: { place: market?.name ?? placeName ?? place, funds: wallet.amount, currency } },
    text: market
      ? { key: "marketTip", values: { part: clock.part, active: active.length, max: settings.maxActiveCaravans } }
      : { key: "noMarket", values: { part: clock.part } },
    rows: rows.slice(0, 100),
  }];
  if (tradeOptions.length) panels.push({ type: "choices", options: tradeOptions.slice(0, 100) });
  if (caravanOptions.length) panels.push({ type: "choices", options: caravanOptions.slice(0, 100) });
  return panels.map((block) => ({ place: "panel" as const, block }));
}
