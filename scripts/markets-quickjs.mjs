import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  applyGameplaySelection, covel, covelDir, createKernel, emptySheet, finishMistportSetup, kernel, loadPlugins,
  loadWorld, modelDemo, pluginsDir, setupShowcase,
} from "./quickjs-harness.mjs";

const { defineContract, definePlugin, main } = await covel("kernel/index.ts");
const { storageSqlite } = await covel("plugins/storage-sqlite/index.ts");
const { time } = await covel("contracts/time.ts");
const { packs, play } = await setupShowcase(["covel.markets", "covel.atlas"]);
const marketsDir = join(pluginsDir, "markets");
const atlasDir = join(pluginsDir, "atlas");

const testClock = definePlugin({ id: "test.clock", uses: { time } }).provide(
  defineContract("test-clock@1", {
    methods: {
      skip: {
        input: time.methods.skip.input,
        output: time.methods.skip.output,
        effect: "write",
        callers: ["player"],
      },
    },
  }),
  { skip: (input, ctx) => ctx.use.time.skip(input) },
);

const silent = definePlugin({ id: "test.silent" }).provide(main, {
  respond: async () => null,
  takeOver: async () => null,
});

async function createSession(start, options) {
  const session = await play(start, "Fog settles over Mid-Harbor Piers.", options);
  const { views } = session;
  const sheetValue = async (name) => {
    const row = (await views("official.sheet")).flatMap((b) => b.rows ?? []).find((r) => r.name === name);
    assert.ok(row, `Missing sheet row ${name}`);
    return Number.parseInt(String(row.value).split("/")[0], 10);
  };
  return { ...session, sheetValue };
}

test("Mistport + Atlas (in-memory demo): spot trade, stale quote rejection, undo, and alternate caravan outcomes", async () => {
  const loaded = await loadWorld(packs.worlds.get("mistport").folder, "en", [atlasDir, marketsDir], packs);
  const start = applyGameplaySelection(loaded.start, packs);
  const { game, call, sheetValue, findOpt, requests } = await createSession(start);

  const lockedBuy = await findOpt("covel.markets", (o) => o.call === "markets@1/buy" && o.input.good === "sea-salt");
  assert.ok(lockedBuy);
  assert.partialDeepStrictEqual(await game.call(lockedBuy.call, lockedBuy.input), { ok: false, error: { code: "not_allowed" } });

  await finishMistportSetup(call);
  assert.equal(await sheetValue("Harbor Marks"), 40);

  const buySalt1 = await findOpt("covel.markets", (o) => o.call === "markets@1/buy" && o.input.good === "sea-salt");
  assert.ok(buySalt1);
  const firstPrice = buySalt1.input.quote;
  await call(buySalt1.call, buySalt1.input);
  assert.equal(await sheetValue("Harbor Marks"), 40 - firstPrice);
  assert.equal((await call("items@1/list")).find((i) => i.name === "Dry Sea-Salt")?.count, 1);

  const sellSaltBack = await findOpt("covel.markets", (o) => o.call === "markets@1/sell" && o.input.good === "sea-salt" && o.input.qty === 1);
  assert.ok(sellSaltBack && sellSaltBack.input.quote < firstPrice);
  await call(sellSaltBack.call, sellSaltBack.input);
  assert.ok((await sheetValue("Harbor Marks")) < 40);

  await call(kernel.name + "/undo");
  const saltItem = (await call("items@1/list")).find((i) => i.name === "Dry Sea-Salt");
  assert.equal(saltItem?.count, 1);
  const sellBeforeDrop = await findOpt("covel.markets", (o) => o.call === "markets@1/sell" && o.input.good === "sea-salt" && o.input.qty === 1);
  await call("items@1/drop", { id: saltItem.id, count: 1 });
  assert.partialDeepStrictEqual(await game.call(sellBeforeDrop.call, sellBeforeDrop.input), { ok: false, error: { code: "not_allowed" } });
  await call(kernel.name + "/undo");

  const buySalt2 = await findOpt("covel.markets", (o) => o.call === "markets@1/buy" && o.input.good === "sea-salt");
  const fundsBeforeConflict = await sheetValue("Harbor Marks");
  for (const bad of [
    { ...buySalt2.input, quote: buySalt2.input.quote - 1 },
    { ...buySalt2.input, at: 99 },
    { ...buySalt2.input, place: "clocktower" },
  ]) {
    assert.partialDeepStrictEqual(await game.call("markets@1/buy", bad), { ok: false, error: { code: "conflict" } });
  }
  assert.equal(await sheetValue("Harbor Marks"), fundsBeforeConflict);

  await call(buySalt2.call, buySalt2.input);
  assert.equal((await call("items@1/list")).find((i) => i.name === "Dry Sea-Salt")?.count, 2);

  const toGate = await findOpt("covel.atlas", (o) => o.input.id === "gate");
  await call(toGate.call, toGate.input);
  assert.equal((await call("scene@1/current")).place, "tide-seal-gate");
  assert.equal((await call("time@1/now")).elapsed, 1);
  assert.partialDeepStrictEqual(await game.call(buySalt2.call, buySalt2.input), { ok: false, error: { code: "conflict" } });

  const sellBatch = await findOpt("covel.markets", (o) => o.call === "markets@1/sell" && o.input.good === "sea-salt" && o.input.qty === 2);
  assert.ok(sellBatch);
  await call(sellBatch.call, sellBatch.input);
  assert.ok((await sheetValue("Harbor Marks")) > 40);
  assert.equal((await call("items@1/list")).find((i) => i.name === "Dry Sea-Salt"), undefined);

  const travel = async (routeId) => {
    const opt = await findOpt("covel.atlas", (o) => o.input.id === routeId);
    assert.ok(opt, `Missing atlas route ${routeId}`);
    await call(opt.call, opt.input);
  };
  await travel("seawall");
  await travel("inn");
  for (let i = 0; i < 2; i++) {
    const buyOil = await findOpt("covel.markets", (o) => o.call === "markets@1/buy" && o.input.good === "fog-oil");
    await call(buyOil.call, buyOil.input);
  }
  await travel("quay");
  await travel("inn");
  assert.equal((await call("time@1/now")).elapsed, 5);
  const checkpointFunds = await sheetValue("Harbor Marks");

  // Outcome A: Salt-Fangs Runner arriving on High Tide (elapsed 7) hits patrol.
  const smuggleOpt = await findOpt("covel.markets", (o) =>
    o.call === "markets@1/dispatch" && o.input.route === "inn-to-tower" && o.input.good === "fog-oil" && o.input.plan === "smuggle");
  assert.ok(smuggleOpt);
  assert.match(smuggleOpt.description, /PATROL RISK/);
  await call(smuggleOpt.call, smuggleOpt.input);
  assert.partialDeepStrictEqual(await game.call(smuggleOpt.call, smuggleOpt.input), { ok: false, error: { code: "conflict" } });

  await travel("quay");
  assert.equal(await sheetValue("Stress"), 0);
  await travel("inn");
  assert.equal(await sheetValue("Council Attitude"), -1);
  assert.equal(await sheetValue("Stress"), 1);
  const smugglePayoutNet = (await sheetValue("Harbor Marks")) - checkpointFunds;
  assert.ok(game.steps().at(-1).shows.some((s) => s.plugin === "covel.markets" && /hit patrol/i.test(game.render(s).rows?.[0]?.value ?? "")));

  // Undo back to checkpoint and take Outcome B: Guild Escort.
  await call(kernel.name + "/undo");
  assert.equal(await sheetValue("Council Attitude"), 0);
  assert.equal(await sheetValue("Stress"), 0);
  await call(kernel.name + "/undo");
  await call(kernel.name + "/undo");
  assert.equal(await sheetValue("Harbor Marks"), checkpointFunds);
  assert.equal((await call("items@1/list")).find((i) => i.name === "Lamp Fog-Oil")?.count, 2);

  const guildOpt = await findOpt("covel.markets", (o) =>
    o.call === "markets@1/dispatch" && o.input.route === "inn-to-tower" && o.input.good === "fog-oil" && o.input.plan === "guild");
  assert.ok(guildOpt);
  assert.match(guildOpt.description, /Safe/);
  assert.match(guildOpt.description, /\+1 Guild/);
  await call(guildOpt.call, guildOpt.input);
  await travel("quay");
  await travel("inn");
  await travel("quay");
  assert.equal(await sheetValue("Guild Attitude"), 1);
  assert.equal(await sheetValue("Council Attitude"), 0);
  assert.equal(await sheetValue("Stress"), 0);
  const guildPayoutNet = (await sheetValue("Harbor Marks")) - checkpointFunds;
  assert.ok(guildPayoutNet > smugglePayoutNet);

  // Undo back to checkpoint and take Outcome C: Relief Charter.
  for (let i = 0; i < 4; i++) await call(kernel.name + "/undo");
  assert.equal((await call("time@1/now")).elapsed, 5);
  assert.equal(await sheetValue("Guild Attitude"), 0);

  const reliefOpt = await findOpt("covel.markets", (o) =>
    o.call === "markets@1/dispatch" && o.input.route === "inn-to-tower" && o.input.good === "fog-oil" && o.input.plan === "relief");
  assert.ok(reliefOpt);
  assert.match(reliefOpt.description, /Safe restock/);
  await call(reliefOpt.call, reliefOpt.input);
  await travel("quay");
  await travel("inn");
  assert.equal(await sheetValue("Council Attitude"), 1);
  const reliefPayoutNet = (await sheetValue("Harbor Marks")) - checkpointFunds;
  assert.ok(reliefPayoutNet < guildPayoutNet);
  assert.equal(requests.length, 0);
});

test("Huge time skip settles offscreen caravans deterministically and keeps stock and prices bounded", async () => {
  const loaded = await loadWorld(packs.worlds.get("mistport").folder, "en", [marketsDir], packs);
  const start = applyGameplaySelection(loaded.start, packs);
  start.plugins = [...start.plugins, testClock.id];
  const { game, call, views, sheetValue, findOpt, requests } = await createSession(start, { extraPlugins: [testClock] });
  await finishMistportSetup(call);

  for (let i = 0; i < 2; i++) {
    const buy = await findOpt("covel.markets", (o) => o.call === "markets@1/buy" && o.input.good === "sea-salt");
    await call(buy.call, buy.input);
  }
  const staleBuy = await findOpt("covel.markets", (o) => o.call === "markets@1/buy" && o.input.good === "sea-salt");
  const smuggleClear = await findOpt("covel.markets", (o) =>
    o.call === "markets@1/dispatch" && o.input.route === "pier-to-gate" && o.input.good === "sea-salt" && o.input.plan === "smuggle");
  assert.ok(smuggleClear);
  assert.match(smuggleClear.description, /Clear tide/);
  await call(smuggleClear.call, smuggleClear.input);
  const afterDispatchFunds = await sheetValue("Harbor Marks");

  await call("test-clock@1/skip", { parts: 120 });
  assert.equal((await call("time@1/now")).elapsed, 120);
  assert.equal(await sheetValue("Salt Fangs Attitude"), 1);
  assert.equal(await sheetValue("Stress"), 0);
  assert.ok((await sheetValue("Harbor Marks")) > afterDispatchFunds);

  const [card] = await views("covel.markets");
  assert.match(card.rows.find((r) => r.name === "Dry Sea-Salt").value, /Stock 7\/10/);
  assert.partialDeepStrictEqual(await game.call(staleBuy.call, staleBuy.input), { ok: false, error: { code: "conflict" } });
  assert.equal(requests.length, 0);
});

test("A re-enabled market settles overdue cargo on the first narration using the owning sheet", async () => {
  const loaded = await loadWorld(packs.worlds.get("mistport").folder, "en", [marketsDir], packs);
  const start = applyGameplaySelection(loaded.start, packs);
  start.plugins = [emptySheet.id, ...start.plugins, testClock.id];
  const { call, views, sheetValue, findOpt, requests } = await createSession(start, { extraPlugins: [emptySheet, testClock] });
  await finishMistportSetup(call);
  const buy = await findOpt("covel.markets", (o) => o.call === "markets@1/buy" && o.input.good === "sea-salt");
  await call(buy.call, buy.input);
  const shipment = await findOpt("covel.markets", (o) => o.input.plan === "guild" && o.input.route === "pier-to-gate");
  await call(shipment.call, shipment.input);
  const balance = 40 - buy.input.quote - shipment.input.fee;
  assert.equal(await sheetValue("Harbor Marks"), balance);

  await call(kernel.name + "/change", { off: ["covel.markets"] });
  await call("test-clock@1/skip", { parts: shipment.input.arriveAt });
  await call(kernel.name + "/change", { on: ["covel.markets"] });
  assert.match((await views("covel.markets"))[0].title, /pending/i);
  assert.equal(await sheetValue("Harbor Marks"), balance, "views cannot credit a settlement");
  await call("main@1/respond", { text: "Check my cargo receipt." });
  assert.equal((await call("time@1/now")).elapsed, shipment.input.arriveAt);
  const credited = await sheetValue("Harbor Marks");
  assert.ok(credited > balance);
  const prompt = requests.findLast((r) => r.purpose === "narrate").messages.at(-1).text;
  assert.ok(prompt.includes(`raised the balance from ${balance} to ${credited} Harbor Marks`));
  assert.equal(await sheetValue("Guild Attitude"), 1);
  assert.doesNotMatch((await views("covel.markets"))[0].title, /pending/i);
  await call("test-clock@1/skip", { parts: 1 });
  assert.equal(await sheetValue("Harbor Marks"), credited, "no double payment when time advances again");
});

test("Temporary SQLite profile: canonical ZH Mistport + Atlas persistence and official cli/pack.ts check", async () => {
  const profileDir = mkdtempSync(join(tmpdir(), "covel-markets-profile-"));
  try {
    const profileDb = join(profileDir, "games.db");
    const trustRes = spawnSync(
      process.execPath,
      ["cli/pack.ts", "trust", "covel.markets", "--packs", pluginsDir, "--games", profileDb],
      { cwd: covelDir, encoding: "utf8", input: "yes\n" },
    );
    assert.equal(trustRes.status, 0, trustRes.stdout + trustRes.stderr);

    const checkRes = spawnSync(
      process.execPath,
      ["cli/pack.ts", "check", marketsDir, "--packs", pluginsDir, "--games", profileDb],
      { cwd: covelDir, encoding: "utf8" },
    );
    assert.equal(checkRes.status, 0, checkRes.stdout + checkRes.stderr);
    assert.match(checkRes.stdout, /OK: markets/);

    const trustAtlas = spawnSync(
      process.execPath,
      ["cli/pack.ts", "trust", "covel.atlas", "--packs", pluginsDir, "--games", profileDb],
      { cwd: covelDir, encoding: "utf8", input: "yes\n" },
    );
    assert.equal(trustAtlas.status, 0, trustAtlas.stdout + trustAtlas.stderr);

    const loadedZh = await loadWorld(packs.worlds.get("mistport").folder, "zh", [atlasDir, marketsDir], packs);
    const startZh = applyGameplaySelection(loadedZh.start, packs);
    const store1 = storageSqlite(profileDb);
    const requests = [];
    const { plugins: profilePlugins, texts: profileTexts } = await loadPlugins(packs, profileDb);
    const host1 = createKernel({ plugins: [store1, modelDemo((r) => requests.push(r)), ...profilePlugins], texts: profileTexts });
    startZh.settings[startZh.main].openings = [{ id: "start", text: "雾气漫过中港栈桥。" }];
    const game1 = await host1.create({ id: "mistport-zh-trader", ...startZh });
    assert.ok((await game1.resume()).ok);
    for (const option of ["apprentice", "noticing", "dark"]) assert.ok((await game1.call("character@1/choose", { option })).ok);
    assert.ok((await game1.call("character@1/describe", { skip: true })).ok);

    const zhViews1 = (await game1.views()).filter((v) => v.plugin === "covel.markets").map((v) => game1.render(v, "zh"));
    assert.match(zhViews1[0].title, /商市 · 中港栈桥 · 40 港市商票/);
    assert.ok(zhViews1[0].rows.some((r) => /封潮关与褪水阶/.test(r.name)));
    assert.ok(zhViews1[0].rows.some((r) => /上城潮汐钟塔/.test(r.name)));

    const buyZh = zhViews1.flatMap((b) => b.type === "choices" ? b.options : []).find((o) => o.call === "markets@1/buy" && o.input.good === "sea-salt");
    assert.ok(buyZh && /干海盐/.test(buyZh.label));
    assert.ok((await game1.call(buyZh.call, buyZh.input)).ok);

    const zhViewsAfterBuy = (await game1.views()).filter((v) => v.plugin === "covel.markets").map((v) => game1.render(v, "zh"));
    const caravanOpts = zhViewsAfterBuy.flatMap((b) => b.type === "choices" ? b.options : []).filter((o) => o.call === "markets@1/dispatch");
    assert.ok(caravanOpts.some((o) => /验潮师公会护运/.test(o.label) && /封潮关与褪水阶/.test(o.label)));
    assert.ok(caravanOpts.some((o) => /盐牙会快运/.test(o.label) && /盐牙会态度/.test(o.description)));
    assert.ok(caravanOpts.some((o) => /雾港议会/.test(o.description)));

    await store1.close();
    const store2 = storageSqlite(profileDb);
    try {
      const host2 = createKernel({ plugins: [store2, modelDemo((r) => requests.push(r)), ...profilePlugins], texts: profileTexts });
      const game2 = await host2.open("mistport-zh-trader");
      assert.equal((await game2.call("items@1/list", null)).value.find((i) => i.name === "干海盐")?.count, 1);
      const zhViews2 = (await game2.views()).filter((v) => v.plugin === "covel.markets").map((v) => game2.render(v, "zh"));
      assert.match(zhViews2[0].title, new RegExp(`商市 · 中港栈桥 · ${40 - buyZh.input.quote} 港市商票`));
      assert.equal(requests.length, 0);
    } finally {
      await store2.close();
    }
  } finally {
    rmSync(profileDir, { recursive: true, force: true });
  }
});

test("Edge invariants: batch cap (20), name-only cargo match, wallet cap, same-shift dispatch order, and overflow/clipping forecasts", async () => {
  const standalone = {
    main: silent.id,
    plugins: [silent.id, "official.scene", "official.time", "official.items", "official.sheet", "covel.markets", testClock.id],
    settings: {
      "official.scene": {
        places: [{ id: "dock", name: "Dock" }, { id: "cove", name: "Cove" }, { id: "hill", name: "Hill" }],
        start: { place: "dock" },
      },
      "official.time": { clock: { parts: ["Dawn", "Dusk"] } },
      "official.sheet": {
        values: [{ id: "coins", name: "Coins", start: 40, min: 0, max: 75, rule: "Managed by markets." }],
      },
      // Unrelated item shares id "oil" with the commodity, plus 25 real crates of Lamp Oil.
      "official.items": {
        start: [
          { id: "oil", name: "Ancient Relic Lamp", count: 3 },
          { id: "cargo-real", name: "Lamp Oil", count: 25 },
        ],
      },
      "covel.markets": {
        currencyValue: "coins",
        currencyName: "Coins",
        recoveryShifts: 10,
        maxActiveCaravans: 3,
        goods: [{ id: "oil", name: "Lamp Oil", base: 14 }],
        markets: [
          { place: "dock", name: "Dock", listings: [{ good: "oil", stock: 5, target: 5, cap: 40, demand: -25 }] },
          { place: "cove", name: "Cove", listings: [{ good: "oil", stock: 5, target: 5, cap: 40, demand: -25 }] },
          { place: "hill", name: "Hill", listings: [{ good: "oil", stock: 1, target: 3, cap: 5, demand: 40 }] },
        ],
        routes: [
          { id: "dock-hill", from: "dock", to: "hill", name: "Dock to Hill", parts: 2, maxCargo: 3, guildFee: 2, smuggleFee: 1, reliefFee: 1 },
          { id: "cove-hill", from: "cove", to: "hill", name: "Cove to Hill", parts: 1, maxCargo: 3, guildFee: 2, smuggleFee: 1, reliefFee: 1 },
        ],
      },
    },
  };

  const { game, call, views, sheetValue, findOpt, requests } = await createSession(standalone, { extraPlugins: [silent, testClock] });

  // 1. findCargo matches by name only (25 Lamp Oil, never the 3 Ancient Relic Lamps with id "oil").
  const [card0] = await views("covel.markets");
  assert.ok(card0.rows.some((r) => r.name === "Lamp Oil (carrying 25)"));

  // 2. sellBatch caps at wallet room and MAX_TRADE_QTY (<= 20) even though stall room is 35 and held is 25.
  const batchOpt = await findOpt("covel.markets", (o) => o.call === "markets@1/sell" && o.input.qty > 1);
  assert.ok(batchOpt && batchOpt.input.qty <= 20);
  assert.ok(40 + batchOpt.input.quote <= 75);

  // Selling batchOpt brings wallet near cap (75); selling 1 more crate with its exact live bid is rejected with walletFull (not_allowed), then undo.
  await call(batchOpt.call, batchOpt.input);
  const [cardNearCap] = await views("covel.markets");
  const liveBid = Number(cardNearCap.rows.find((r) => r.name.startsWith("Lamp Oil")).value.match(/Sell (\d+)/)[1]);
  assert.equal(await findOpt("covel.markets", (o) => o.call === "markets@1/sell"), undefined);
  assert.partialDeepStrictEqual(
    await game.call("markets@1/sell", { good: "oil", qty: 1, at: 0, place: "dock", quote: liveBid }),
    { ok: false, error: { code: "not_allowed" } },
  );
  await call(kernel.name + "/undo");
  assert.equal(await sheetValue("Coins"), 40);

  // Also test MAX_TRADE_QTY=20 cap directly with high wallet ceiling (fallback state.funds).
  const highWallet = structuredClone(standalone);
  highWallet.plugins = highWallet.plugins.filter((p) => p !== "official.sheet");
  delete highWallet.settings["official.sheet"];
  delete highWallet.settings["covel.markets"].currencyValue;
  highWallet.settings["covel.markets"].startingFunds = 40;
  const hw = await createSession(highWallet, { extraPlugins: [silent, testClock] });
  const hwBatch = await hw.findOpt("covel.markets", (o) => o.call === "markets@1/sell" && o.input.qty > 1);
  assert.equal(hwBatch.input.qty, 20);
  await hw.call(hwBatch.call, hwBatch.input);
  assert.equal((await hw.call("items@1/list")).find((i) => i.name === "Lamp Oil")?.count, 5);
  assert.equal((await hw.call("items@1/list")).find((i) => i.name === "Ancient Relic Lamp")?.count, 3);

  // Verify name-only findCargo refuses to sell Ancient Relic Lamp when Lamp Oil is absent.
  await hw.call("items@1/drop", { id: "cargo-real", count: 5 });
  assert.equal((await hw.call("items@1/list")).find((i) => i.name === "Ancient Relic Lamp")?.count, 3);
  assert.equal(await hw.findOpt("covel.markets", (o) => o.call === "markets@1/sell"), undefined);
  assert.partialDeepStrictEqual(
    await hw.game.call("markets@1/sell", { good: "oil", qty: 1, at: 0, place: "dock", quote: 5 }),
    { ok: false, error: { code: "not_allowed" } },
  );

  // 3. Same-shift arrival dispatch ordering + stall overflow + wallet ceiling clipping (forecast === actual).
  // Hill has stock 1, cap 5 (room = 4). Dispatch caravan 1 (3 crates, arrives elapsed 2) from Dock.
  const c1 = await findOpt("covel.markets", (o) => o.call === "markets@1/dispatch" && o.input.route === "dock-hill" && o.input.plan === "smuggle");
  assert.ok(c1 && c1.input.qty === 3 && c1.input.arriveAt === 2);
  await call(c1.call, c1.input);

  // Advance 1 shift to elapsed 1 and move to Cove; dispatch caravan 2 (3 crates, arrives elapsed 2, same shift!).
  await call("test-clock@1/skip", { parts: 1 });
  await call("scene@1/move", { place: "cove" });
  const c2 = await findOpt("covel.markets", (o) => o.call === "markets@1/dispatch" && o.input.route === "cove-hill" && o.input.plan === "smuggle");
  assert.ok(c2 && c2.input.qty === 3 && c2.input.arriveAt === 2);
  // Forecast for c2 must account for c1 (seq 1) taking 3 of Hill's 4 slots -> c2 has 2 turned away + wallet cap clipping!
  assert.match(c2.description, /2 turned away at full stall/);
  assert.match(c2.description, /lost at wallet cap/);
  const forecastPayout = Number(c2.description.match(/Est\. (\d+) Coins/)[1]);
  assert.equal(forecastPayout, 0);

  await call(c2.call, c2.input);
  await call("test-clock@1/skip", { parts: 1 });
  assert.equal(await sheetValue("Coins"), 75);

  const arrivalCard = game.steps().at(-1).shows.find((s) => s.plugin === "covel.markets" && s.block.type === "card");
  assert.ok(arrivalCard);
  const renderedArrival = game.render(arrivalCard);
  assert.equal(renderedArrival.rows.length, 2);
  // Row 0 = c1 (delivered 3/3, wallet clipped to 75), Row 1 = c2 (delivered 1/3, 2 overflow, 0 credited at wallet cap).
  assert.match(renderedArrival.rows[0].value, /3\/3/);
  assert.match(renderedArrival.rows[0].value, /lost at wallet cap/);
  assert.match(renderedArrival.rows[1].value, /1\/3/);
  assert.match(renderedArrival.rows[1].value, /2 turned away at full stall/);
  assert.match(renderedArrival.rows[1].value, /for 0 Coins/);
  assert.equal(requests.length, 0);
});
