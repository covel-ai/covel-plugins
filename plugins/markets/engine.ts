import { z } from "zod";

const id = z.string().trim().min(1).max(64);
const label = z.string().trim().min(1).max(100);

export const MAX_TRADE_QTY = 20;
export const MAX_HISTORY = 6;
export const MAX_FUNDS = 100_000;

const goodSchema = z.strictObject({
  id,
  name: z.string().trim().min(1).max(60),
  about: z.string().trim().max(120).default(""),
  base: z.int().min(2).max(500),
});

const listingSchema = z.strictObject({
  good: id,
  stock: z.int().min(0).max(40),
  target: z.int().min(1).max(40),
  cap: z.int().min(1).max(40),
  demand: z.int().min(-35).max(45).default(0),
  peakPart: label.optional(),
}).refine((l) => l.stock <= l.cap && l.target <= l.cap, "Stock and target must not exceed cap");

const marketSchema = z.strictObject({
  place: id,
  name: label,
  listings: z.array(listingSchema).min(1).max(20),
}).refine((m) => new Set(m.listings.map((l) => l.good)).size === m.listings.length, "Duplicate good in market");

const routeSchema = z.strictObject({
  id,
  from: id,
  to: id,
  name: label,
  parts: z.int().min(1).max(24),
  maxCargo: z.int().min(1).max(10).default(4),
  patrolParts: z.array(label).max(12).default([]),
  guildFee: z.int().min(1).max(200).default(4),
  smuggleFee: z.int().min(0).max(200).default(1),
  reliefFee: z.int().min(0).max(200).default(2),
}).refine((r) => r.from !== r.to, "Route needs two different markets");

export const settingsSchema = z.strictObject({
  currencyName: label.optional(),
  currencyValue: id.default("harbor-marks"),
  startingFunds: z.int().min(0).max(MAX_FUNDS).default(40),
  recoveryShifts: z.int().min(1).max(12).default(2),
  maxActiveCaravans: z.int().min(1).max(6).default(2),
  goods: z.array(goodSchema).max(24).default([]).meta({ grows: true }),
  markets: z.array(marketSchema).max(20).default([]).meta({ grows: true }),
  routes: z.array(routeSchema).max(40).default([]).meta({ grows: true }),
})
  .refine(({ goods }) => new Set(goods.map((g) => g.id)).size === goods.length, "Good ids must be unique")
  .refine(({ goods }) => new Set(goods.map((g) => g.name.toLowerCase())).size === goods.length, "Good names must be unique")
  .refine(({ markets }) => new Set(markets.map((m) => m.place)).size === markets.length, "Market places must be unique")
  .refine(({ routes }) => new Set(routes.map((r) => r.id)).size === routes.length, "Route ids must be unique")
  .refine(({ goods, markets }) => {
    const known = new Set(goods.map((g) => g.id));
    return markets.every((m) => m.listings.every((l) => known.has(l.good)));
  }, "Market listing references unknown good")
  .refine(({ markets, routes }) => {
    const places = new Set(markets.map((m) => m.place));
    return routes.every((r) => places.has(r.from) && places.has(r.to));
  }, "Route references unknown market");

export const planSchema = z.enum(["guild", "smuggle", "relief"]);
export type Plan = z.infer<typeof planSchema>;
export type Settings = z.infer<typeof settingsSchema>;
export type Good = z.infer<typeof goodSchema>;
export type Listing = z.infer<typeof listingSchema>;
export type Market = z.infer<typeof marketSchema>;
export type Route = z.infer<typeof routeSchema>;

export const caravanSchema = z.strictObject({
  id,
  seq: z.int().min(1),
  route: id,
  to: id,
  good: id,
  qty: z.int().min(1).max(10),
  plan: planSchema,
  arriveAt: z.int().min(1),
});
export type Caravan = z.infer<typeof caravanSchema>;

export const settlementSchema = z.strictObject({
  id,
  to: id,
  good: id,
  qty: z.int().min(1).max(10),
  delivered: z.int().min(0).max(10),
  lost: z.int().min(0).max(10),
  overflow: z.int().min(0).max(10),
  plan: planSchema,
  payout: z.int().min(0),
  clipped: z.int().min(0),
  intercepted: z.boolean(),
  shortageEased: z.boolean(),
});
export type Settlement = z.infer<typeof settlementSchema>;

export type ClockInfo = { elapsed: number; part: string; parts: readonly string[] };
export type StockMap = Record<string, Record<string, number>>;
export type SheetDelta = { id: string; by: number };
export type Wallet = { amount: number; max: number };

export function partAt(clock: ClockInfo, targetElapsed: number): string {
  const n = clock.parts.length;
  if (n === 0) return clock.part;
  const idx = Math.max(0, clock.parts.indexOf(clock.part));
  const offset = ((targetElapsed - clock.elapsed) % n + n) % n;
  return clock.parts[(idx + offset) % n]!;
}

function wavePct(place: string, good: string, elapsed: number): number {
  let h = 2166136261;
  for (let i = 0; i < place.length; i++) h = Math.imul(h ^ place.charCodeAt(i), 16777619);
  for (let i = 0; i < good.length; i++) h = Math.imul(h ^ good.charCodeAt(i), 16777619);
  const phase = ((elapsed + (h >>> 0)) % 4 + 4) % 4;
  return phase === 0 ? -6 : phase === 2 ? 6 : 0;
}

export function isShortage(listing: Listing, stock: number): boolean {
  return stock < listing.target || (listing.demand >= 15 && stock <= listing.target);
}

function fairAt(base: number, listing: Listing, stock: number, isPeak: boolean, wave: number): number {
  const denom = Math.max(6, listing.target);
  const ratio = Math.max(-1, Math.min(1, (listing.target - stock) / denom));
  const pct = Math.max(55, Math.min(190, 100 + listing.demand + ratio * 35 + (isPeak ? 15 : 0) + wave));
  return Math.max(2, Math.round((base * pct) / 100));
}

function askAt(base: number, listing: Listing, postStock: number, isPeak: boolean, wave: number): number {
  const fair = fairAt(base, listing, postStock, isPeak, wave);
  return Math.max(fair + 1, Math.ceil(fair * 1.1));
}

function bidAt(base: number, listing: Listing, postStock: number, isPeak: boolean, wave: number): number {
  const fair = fairAt(base, listing, postStock, isPeak, wave);
  return Math.max(1, Math.min(fair - 1, Math.floor(fair * 0.9)));
}

export function buyTotal(place: string, good: Good, listing: Listing, stock: number, qty: number, elapsed: number, part: string): number {
  const isPeak = listing.peakPart !== undefined && listing.peakPart === part;
  const wave = wavePct(place, good.id, elapsed);
  let total = 0;
  for (let i = 1; i <= qty; i++) total += askAt(good.base, listing, stock - i, isPeak, wave);
  return total;
}

export function sellTotal(place: string, good: Good, listing: Listing, stock: number, qty: number, elapsed: number, part: string): number {
  const isPeak = listing.peakPart !== undefined && listing.peakPart === part;
  const wave = wavePct(place, good.id, elapsed);
  let total = 0;
  for (let i = 1; i <= qty; i++) total += bidAt(good.base, listing, stock + i, isPeak, wave);
  return total;
}

function reliefPayout(good: Good, accepted: number): number {
  return Math.max(1, Math.floor(good.base * 0.85)) * accepted;
}

export function planTerms(route: Route, plan: Plan, elapsed: number): { fee: number; parts: number; arriveAt: number } {
  if (plan === "guild") return { fee: route.guildFee, parts: route.parts + 1, arriveAt: elapsed + route.parts + 1 };
  if (plan === "smuggle") return { fee: route.smuggleFee, parts: route.parts, arriveAt: elapsed + route.parts };
  return { fee: route.reliefFee, parts: route.parts, arriveAt: elapsed + route.parts };
}

function initStocks(settings: Settings, saved: StockMap | null): StockMap {
  const out: StockMap = {};
  for (const m of settings.markets) {
    const prev = saved?.[m.place];
    const row: Record<string, number> = {};
    for (const l of m.listings) {
      const raw = prev?.[l.good];
      row[l.good] = typeof raw === "number" && Number.isInteger(raw)
        ? Math.max(0, Math.min(l.cap, raw))
        : l.stock;
    }
    out[m.place] = row;
  }
  return out;
}

function recoverStocks(settings: Settings, stocks: StockMap, from: number, to: number): StockMap {
  if (to <= from) return stocks;
  const ticks = Math.floor(to / settings.recoveryShifts) - Math.floor(from / settings.recoveryShifts);
  if (ticks <= 0) return stocks;
  const next: StockMap = {};
  for (const m of settings.markets) {
    const row = { ...stocks[m.place] };
    for (const l of m.listings) {
      const cur = row[l.good] ?? l.stock;
      row[l.good] = cur < l.target
        ? Math.min(l.target, cur + ticks)
        : cur > l.target
          ? Math.max(l.target, cur - ticks)
          : cur;
    }
    next[m.place] = row;
  }
  return next;
}

function cloneStocks(stocks: StockMap): StockMap {
  const out: StockMap = {};
  for (const [place, row] of Object.entries(stocks)) out[place] = { ...row };
  return out;
}

function resolveCaravan(
  settings: Settings,
  stocks: StockMap,
  caravan: Caravan,
  arrivalPart: string,
  walletRoom: number,
): { settlement: Settlement; nextStocks: StockMap; sheetDeltas: SheetDelta[] } {
  const route = settings.routes.find((r) => r.id === caravan.route);
  const market = settings.markets.find((m) => m.place === caravan.to);
  const good = settings.goods.find((g) => g.id === caravan.good);
  const listing = market?.listings.find((l) => l.good === caravan.good);
  const nextStocks = cloneStocks(stocks);
  const sheetDeltas: SheetDelta[] = [];

  if (!market || !good || !listing) {
    return {
      settlement: {
        id: caravan.id, to: caravan.to, good: caravan.good, qty: caravan.qty,
        delivered: 0, lost: caravan.qty, overflow: 0, plan: caravan.plan,
        payout: 0, clipped: 0, intercepted: false, shortageEased: false,
      },
      nextStocks,
      sheetDeltas,
    };
  }

  const beforeStock = nextStocks[market.place]![good.id] ?? listing.stock;
  const room = Math.max(0, listing.cap - beforeStock);
  const shortageEased = isShortage(listing, beforeStock);
  const intercepted = caravan.plan === "smuggle" && Boolean(route?.patrolParts.includes(arrivalPart));
  const lost = intercepted ? 1 : 0;
  const arrived = Math.max(0, caravan.qty - lost);
  const delivered = Math.min(arrived, room);
  const overflow = arrived - delivered;

  let grossPayout = 0;
  let stockAdded = delivered;
  if (caravan.plan === "guild") {
    grossPayout = delivered > 0 ? sellTotal(market.place, good, listing, beforeStock, delivered, caravan.arriveAt, arrivalPart) : 0;
    if (shortageEased && delivered > 0) sheetDeltas.push({ id: "guild-attitude", by: 1 });
  } else if (caravan.plan === "smuggle") {
    const baseSale = delivered > 0 ? sellTotal(market.place, good, listing, beforeStock, delivered, caravan.arriveAt, arrivalPart) : 0;
    grossPayout = baseSale + delivered;
    if (intercepted) {
      sheetDeltas.push({ id: "council-attitude", by: -1 }, { id: "stress", by: 1 });
    } else if (shortageEased && delivered > 0) {
      sheetDeltas.push({ id: "salt-fangs-attitude", by: 1 });
    }
  } else {
    grossPayout = reliefPayout(good, delivered);
    stockAdded = delivered > 0 ? Math.min(room, delivered + 1) : 0;
    if (shortageEased && delivered > 0) sheetDeltas.push({ id: "council-attitude", by: 1 }, { id: "stress", by: -1 });
  }

  const payout = Math.min(grossPayout, Math.max(0, walletRoom));
  const clipped = grossPayout - payout;
  nextStocks[market.place]![good.id] = Math.min(listing.cap, beforeStock + stockAdded);
  return {
    settlement: {
      id: caravan.id, to: caravan.to, good: caravan.good, qty: caravan.qty,
      delivered, lost, overflow, plan: caravan.plan,
      payout, clipped, intercepted, shortageEased,
    },
    nextStocks,
    sheetDeltas,
  };
}

/**
 * Advances stocks and settles due caravans in arrival and dispatch-sequence order.
 * Enforces both destination stall capacity and wallet ceiling truthfully.
 */
export function advanceSimulation(
  settings: Settings,
  savedStocks: StockMap | null,
  syncedAt: number,
  caravans: readonly Caravan[],
  clock: ClockInfo,
  targetElapsed: number,
  wallet: Wallet = { amount: 0, max: MAX_FUNDS },
): {
  stocks: StockMap;
  syncedAt: number;
  active: Caravan[];
  settled: Settlement[];
  sheetDeltas: SheetDelta[];
  totalPayout: number;
} {
  let stocks = initStocks(settings, savedStocks);
  let cursor = Math.min(syncedAt, targetElapsed);
  const due = caravans
    .filter((c) => c.arriveAt <= targetElapsed)
    .sort((a, b) => a.arriveAt - b.arriveAt || a.seq - b.seq);
  const active = caravans.filter((c) => c.arriveAt > targetElapsed);
  const settled: Settlement[] = [];
  const sheetDeltas: SheetDelta[] = [];
  let runningFunds = wallet.amount;
  let totalPayout = 0;

  for (const caravan of due) {
    if (caravan.arriveAt > cursor) {
      stocks = recoverStocks(settings, stocks, cursor, caravan.arriveAt);
      cursor = caravan.arriveAt;
    }
    const arrivalPart = partAt(clock, caravan.arriveAt);
    const out = resolveCaravan(settings, stocks, caravan, arrivalPart, wallet.max - runningFunds);
    stocks = out.nextStocks;
    settled.push(out.settlement);
    sheetDeltas.push(...out.sheetDeltas);
    runningFunds += out.settlement.payout;
    totalPayout += out.settlement.payout;
  }

  if (targetElapsed > cursor) stocks = recoverStocks(settings, stocks, cursor, targetElapsed);
  return { stocks, syncedAt: targetElapsed, active, settled, sheetDeltas, totalPayout };
}

export function projectCaravan(
  settings: Settings,
  currentStocks: StockMap,
  activeCaravans: readonly Caravan[],
  nextSeq: number,
  clock: ClockInfo,
  route: Route,
  good: Good,
  qty: number,
  plan: Plan,
  wallet: Wallet,
): {
  fee: number;
  parts: number;
  arriveAt: number;
  arrivePart: string;
  payout: number;
  clipped: number;
  net: number;
  intercepted: boolean;
  delivered: number;
  lost: number;
  overflow: number;
  shortageEased: boolean;
} {
  const { fee, parts, arriveAt } = planTerms(route, plan, clock.elapsed);
  const arrivePart = partAt(clock, arriveAt);
  const seq = Math.max(nextSeq, ...activeCaravans.map((c) => c.seq + 1));
  const probe: Caravan = {
    id: "~preview", seq, route: route.id, to: route.to, good: good.id, qty, plan, arriveAt,
  };
  const walletAfterFee = { amount: Math.max(0, wallet.amount - fee), max: wallet.max };
  const sim = advanceSimulation(settings, currentStocks, clock.elapsed, [...activeCaravans, probe], clock, arriveAt, walletAfterFee);
  const hit = sim.settled.find((s) => s.id === "~preview")!;
  return {
    fee, parts, arriveAt, arrivePart,
    payout: hit.payout,
    clipped: hit.clipped,
    net: hit.payout - fee,
    intercepted: hit.intercepted,
    delivered: hit.delivered,
    lost: hit.lost,
    overflow: hit.overflow,
    shortageEased: hit.shortageEased,
  };
}

export function bestOpportunity(
  settings: Settings,
  currentStocks: StockMap,
  activeCaravans: readonly Caravan[],
  dest: Market,
  clock: ClockInfo,
  arrivalAt: number,
  wallet: Wallet,
): { good: Good; bid: number } | undefined {
  const sim = advanceSimulation(settings, currentStocks, clock.elapsed, activeCaravans, clock, arrivalAt, wallet);
  const arrivalPart = partAt(clock, arrivalAt);
  let best: { good: Good; bid: number; margin: number } | undefined;
  for (const listing of dest.listings) {
    const good = settings.goods.find((g) => g.id === listing.good);
    if (!good) continue;
    const stock = sim.stocks[dest.place]?.[good.id] ?? listing.stock;
    if (stock >= listing.cap) continue;
    const bid = sellTotal(dest.place, good, listing, stock, 1, arrivalAt, arrivalPart);
    const margin = bid - good.base;
    if (!best || margin > best.margin) best = { good, bid, margin };
  }
  return best ? { good: best.good, bid: best.bid } : undefined;
}

export function maxSellBatchQty(
  place: string,
  good: Good,
  listing: Listing,
  stock: number,
  held: number,
  clock: ClockInfo,
  wallet: Wallet,
): number {
  const upper = Math.min(held, listing.cap - stock, MAX_TRADE_QTY);
  const room = Math.max(0, wallet.max - wallet.amount);
  let best = 0;
  for (let q = 1; q <= upper; q++) {
    if (sellTotal(place, good, listing, stock, q, clock.elapsed, clock.part) <= room) best = q;
    else break;
  }
  return best;
}

export function stockSignal(listing: Listing, stock: number, isPeak: boolean): "out" | "scarce_peak" | "scarce" | "full" | "surplus" | "peak" | "steady" {
  if (stock === 0) return "out";
  if (stock >= listing.cap) return "full";
  if (isShortage(listing, stock)) return isPeak ? "scarce_peak" : "scarce";
  if (stock > listing.target || listing.demand <= -15) return "surplus";
  return isPeak ? "peak" : "steady";
}
