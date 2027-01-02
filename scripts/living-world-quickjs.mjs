import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyGameplaySelection, covel, createKernel, finishMistportSetup, gameControls, kernel, loadExtension, loadWorld,
  modelDemo, setupShowcase, storageMemory,
} from "./quickjs-harness.mjs";

const { packs, plugins, texts, extension, play } = await setupShowcase(["covel.factions", "covel.rumors", "covel.shift-bell", "covel.atlas", "covel.markets"]);
const writeExtra = (tag, payload) => extension("mistport", tag, payload);

// Loads the shipped Mistport factions & rumors extensions directly; only adds shift-bell to advance time offline.
async function loadMistport(language = "en", { includeFactions = true, includeRumors = true, extra } = {}, tag = "shipped") {
  const folders = [];
  if (includeFactions) folders.push(packs.plugins.get("covel.factions").folder);
  if (includeRumors) folders.push(packs.plugins.get("covel.rumors").folder);
  const shiftBell = writeExtra(`bell-${language}-${tag}`, {
    plugins: ["covel.shift-bell"],
    ...(extra ?? {}),
  });
  folders.push(shiftBell);
  const { start } = await loadWorld(packs.worlds.get("mistport").folder, language, folders, packs);
  return applyGameplaySelection(start, packs);
}

async function startSession(start, opening, id = "mistport-live") {
  const session = await play(start, opening, { id });
  const { call } = session;
  const waitOne = async () => {
    const now = await call("time@1/now");
    const nextPart = now.parts[(now.parts.indexOf(now.part) + 1) % now.parts.length];
    await call("shift-bell@1/wait", { to: nextPart, at: now.elapsed });
  };

  await finishMistportSetup(call);
  return { ...session, waitOne };
}

test("Shipped Mistport loop: Tide-Seal Crisis quest, watches, rumor attribution & no leaks, undo, branch and restore", async () => {
  const start = await loadMistport("en", {}, "main");
  const { host, game, call, views, waitOne, requests } = await startSession(start, "The fourth tide-bell echoes across Mid-Harbor Piers.");

  const rumorTexts = async () => (await views("covel.rumors"))[0].rows.map((r) => r.value).join("\n");
  const factionRows = async () => (await views("covel.factions"))[0].rows;
  const activeWatches = async () => call("watch@1/list", {});
  const questStatus = async () => (await call("plot@1/search", { query: "Tide-Seal Crisis" }))[0].status;

  // Elapsed 0 at mid-harbor: only mid-harbor's own rumor is visible; unreached rumors never leak.
  assert.match(await rumorTexts(), /fourth tide-bell/);
  assert.doesNotMatch(await rumorTexts(), /blue fog-lamps|Stilltide|Grey Falcon/);
  assert.partialDeepStrictEqual(
    await game.call("rumors@1/quash", { id: "asylum-lights", at: 0 }),
    { ok: false, error: { code: "not_found" } },
  );
  assert.equal(await questStatus(), "open");
  assert.equal(requests.length, 0);

  // Elapsed 1: council-lockdown hits decree (1/3) and publishes managed watch;
  // council-decree-word at clocktower (hop 0) and asylum-lights at stilltide-asylum (hop 0) have not reached mid-harbor.
  await waitOne();
  assert.equal((await call("time@1/now")).elapsed, 1);
  assert.match((await factionRows())[0].value, /1\/3 · Harbor Patrols Posted/);
  const w1 = await activeWatches();
  assert.equal(w1.filter((w) => w.id === "faction-council-lockdown").length, 1);
  assert.equal(w1.find((w) => w.id === "faction-council-lockdown").managed, true);
  assert.doesNotMatch(await rumorTexts(), /sealed orders|blue fog-lamps|Stilltide/);
  assert.equal(requests.length, 0);

  // Elapsed 2: council-lockdown hits inspections (2/3), salt-fangs-smuggle hits runners (1/3).
  // council-decree-word spreads 1 hop clocktower -> mid-harbor; asylum-lights is at clocktower (hop 1), still unreached here!
  await waitOne();
  assert.equal((await call("time@1/now")).elapsed, 2);
  assert.match((await factionRows())[0].value, /2\/3 · Gate Cordoned/);
  assert.match((await factionRows())[1].value, /1\/3 · Night Runners Active/);
  assert.match((await views("covel.rumors"))[0].text, /hearsay, not confirmed truth/i);
  assert.match(await rumorTexts(), /sealed orders to drop the Tide-Seal Gate portcullis/);
  assert.doesNotMatch(await rumorTexts(), /blue fog-lamps|chanted the ebb count/);
  assert.equal(requests.length, 0);

  // Verify narrator & bookkeeper facts@1: reached rumor is attributed as unverified hearsay; unreached rumor never leaks.
  await call("main@1/respond", { text: "Listen to the dockhands by the lanterns." });
  const narrateBlob = requests.findLast((r) => r.purpose === "narrate").messages.map((m) => m.text).join("\n");
  const judgeBlob = requests.findLast((r) => r.purpose === "judge").messages.map((m) => m.text).join("\n");
  assert.match(narrateBlob, /Unverified report at Mid-Harbor Piers/);
  assert.match(narrateBlob, /Upper City runners/);
  assert.match(narrateBlob, /never as confirmed ground truth/);
  assert.doesNotMatch(narrateBlob, /blue fog-lamps|chanted the ebb count|Stilltide/);
  assert.doesNotMatch(judgeBlob, /blue fog-lamps|chanted the ebb count|Stilltide/);

  // Undo narration turn to return to silent elapsed=2 before branching.
  await call(kernel.name + "/undo");
  const reqCountBeforeBranch = requests.length;

  // Outcome A (non-intervention): elapsed=3 seals Tide-Seal Gate -> shipped Tide-Seal Crisis expires (missed)
  // and asylum-lights reaches mid-harbor at hop 2 in its distorted version!
  await waitOne();
  assert.equal((await call("time@1/now")).elapsed, 3);
  assert.match((await factionRows())[0].value, /3\/3 · Completed \(Gate Sealed\)/);
  assert.equal(await questStatus(), "missed");
  assert.match((await activeWatches()).find((w) => w.id === "faction-council-lockdown").state, /sealed under the Tide-Seal Decree/i);
  assert.match(await rumorTexts(), /chanted the ebb count/);
  assert.equal(requests.length, reqCountBeforeBranch);

  // Undo back to elapsed=2: watch, shipped quest, and local rumors revert cleanly.
  await call(kernel.name + "/undo");
  assert.equal((await call("time@1/now")).elapsed, 2);
  assert.match((await factionRows())[0].value, /2\/3 · Gate Cordoned/);
  assert.equal(await questStatus(), "open");
  assert.doesNotMatch(await rumorTexts(), /chanted the ebb count/);

  // Outcome B (player intervenes at Tide-Seal Gate): jam the winch!
  await call("scene@1/move", { place: "tide-seal-gate" });
  const sabotage = (await views("covel.factions")).find((b) => b.type === "choices").options.find((o) => o.input.id === "sabotage-seal");
  assert.ok(sabotage, "Expected sabotage-seal action at tide-seal-gate");
  await call(sabotage.call, sabotage.input);

  // Sabotage spent 1 shift (elapsed=3): council-lockdown foiled, Council watch replaced by winch-jammed watch,
  // salt-fangs-smuggle pushed to 2/3, shipped Tide-Seal Crisis DONE!
  assert.equal((await call("time@1/now")).elapsed, 3);
  assert.match((await factionRows())[0].value, /2\/3 · Foiled/);
  assert.match((await factionRows())[1].value, /2\/3 · Black-Market Premium/);
  assert.equal(await questStatus(), "done");
  const wAfter = await activeWatches();
  assert.ok(!wAfter.some((w) => w.id === "faction-council-lockdown"));
  assert.ok(wAfter.some((w) => w.id === "faction-winch-jammed"));

  // Back at mid-harbor: winch-jammed-talk spread 1 hop here; council-gate-sealed never fired.
  await call("scene@1/move", { place: "mid-harbor" });
  assert.match(await rumorTexts(), /wedged iron spikes into the Tide-Seal Gate winch/);
  assert.doesNotMatch(await rumorTexts(), /barred all civilian entry/);

  // Challenge (quash) winch-jammed-talk at mid-harbor: marked disputed locally and frozen from reaching hop 2 (clocktower).
  const quashWinch = (await views("covel.rumors")).find((b) => b.type === "choices").options.find((o) => o.input.id === "winch-jammed-talk");
  await call(quashWinch.call, quashWinch.input);
  assert.match((await views("covel.rumors"))[0].rows.find((r) => /wedged iron spikes/.test(r.value)).name, /disputed/);

  await waitOne(); // elapsed=4 -> salt-fangs-smuggle reaches hatch-open (3/3)
  assert.equal((await call("time@1/now")).elapsed, 4);
  assert.match((await factionRows())[1].value, /3\/3 · Completed \(Pier Hatch Open\)/);
  await call("scene@1/move", { place: "clocktower" });
  assert.doesNotMatch(await rumorTexts(), /wedged iron spikes|shattered the whole Tide-Seal Gate gear-box/);

  // Save & restore yields identical views with zero model calls.
  const saved = await host.save(game.id);
  const restored = await host.restore("mistport-restored", saved);
  assert.deepEqual(
    (await restored.views()).filter((v) => v.plugin === "covel.factions").map((v) => restored.render(v)),
    await views("covel.factions"),
  );
  assert.deepEqual(
    (await restored.views()).filter((v) => v.plugin === "covel.rumors").map((v) => restored.render(v)),
    await views("covel.rumors"),
  );
  assert.equal(requests.length, reqCountBeforeBranch);
});

test("First elapsed jump with fixed opening (no prior facts.tell) seeds from before without losing ticks, plus clean TTL expiry", async () => {
  const start = await loadMistport("en", {}, "skip");
  const { game, call, views, requests } = await startSession(start, "Fog thickens over Mid-Harbor Piers.", "mistport-skip");

  // Skipping the first decree still leaves the order in circulation during inspections.
  const opening = game.steps().at(-1).seq;
  await call("shift-bell@1/wait", { to: "Rising Tide (06:00)", at: 0 });
  assert.equal((await call("time@1/now")).elapsed, 2);
  await call("scene@1/move", { place: "clocktower" });
  assert.match(JSON.stringify(await views("covel.rumors")), /sealed orders to drop the Tide-Seal Gate portcullis/);
  await call(kernel.name + "/goto", { step: opening });

  // Jump straight 0 -> 3 on the very first action (no prior facts.tell!): must NOT lose the jump!
  const beforeSteps = game.steps().length;
  await call("shift-bell@1/wait", { to: "High Tide (12:00)", at: 0 });
  assert.equal((await call("time@1/now")).elapsed, 3);
  const factionShows = game.steps()[beforeSteps].shows.filter((s) => s.plugin === "covel.factions").map((s) => game.render(s));
  assert.equal(factionShows.length, 1);
  assert.equal(factionShows[0].rows.length, 4); // council: 3 milestones + salt-fangs: 1 milestone, zero duplicates

  // Shipped Tide-Seal Crisis deadline settles to missed and single managed watch reflects sealed stage.
  assert.equal((await call("plot@1/search", { query: "Tide-Seal Crisis" }))[0].status, "missed");
  const watches = await call("watch@1/list", {});
  assert.equal(watches.filter((w) => w.id === "faction-council-lockdown").length, 1);
  assert.match(watches.find((w) => w.id === "faction-council-lockdown").state, /sealed under the Tide-Seal Decree/i);
  assert.match((await views("covel.rumors"))[0].rows.map((r) => r.value).join("\n"), /chanted the ebb count/);

  // Jump to elapsed=11 (old rumors expire, salt-fangs-smuggle hatch rumor is active), then 15 (idle & all expired).
  await call("shift-bell@1/wait", { to: "High Tide (12:00)", at: 3 }); // 3 -> 7
  await call("shift-bell@1/wait", { to: "High Tide (12:00)", at: 7 }); // 7 -> 11
  assert.equal((await views("covel.rumors"))[0].rows.length, 1);
  assert.match((await views("covel.rumors"))[0].rows[0].value, /flooded pier hatch/);

  const silentBefore = game.steps().length;
  await call("shift-bell@1/wait", { to: "High Tide (12:00)", at: 11 }); // 11 -> 15
  assert.equal(game.steps()[silentBefore].shows.filter((s) => s.plugin === "covel.factions").length, 0);
  assert.equal((await views("covel.rumors"))[0].rows.length, 0);
  assert.equal(requests.length, 0);
});

test("Bilingual zh Mistport shipped data and tip-council alternate branch", async () => {
  const startZh = await loadMistport("zh", {}, "zh-branch");
  const { call, views, waitOne, requests } = await startSession(startZh, "第四声潮钟在中港栈桥回荡。", "mistport-zh");

  assert.equal((await call("plot@1/search", { query: "封潮关危机" }))[0].status, "open");
  await waitOne();
  await waitOne();
  assert.equal((await call("time@1/now")).elapsed, 2);

  // Verify canonical Mistport Chinese terminology & no unreached Stilltide Asylum leak.
  const zhRumors = (await views("covel.rumors"))[0];
  assert.match(zhRumors.title, /当地传闻/);
  assert.match(zhRumors.text, /并非确证事实/);
  const zhText = zhRumors.rows.map((r) => r.value).join("\n");
  assert.match(zhText, /封潮关铁闸/);
  assert.doesNotMatch(zhText, /静潮病院/);

  // Side with Mistport Council at Upper City Tide Clocktower (tip-council).
  await call("scene@1/move", { place: "clocktower" });
  const tip = (await views("covel.factions")).find((b) => b.type === "choices").options.find((o) => o.input.id === "tip-council");
  assert.ok(tip, "Expected tip-council choice at clocktower");
  await call(tip.call, tip.input);

  const zhFactions = (await views("covel.factions"))[0].rows;
  assert.match(zhFactions[0].value, /3\/3 · 已达成（封潮关落闸封锁）/);
  assert.match(zhFactions[1].value, /1\/3 · 已受挫/);
  assert.equal((await call("plot@1/search", { query: "封潮关危机" }))[0].status, "missed");
  assert.match((await views("covel.rumors"))[0].rows.map((r) => r.value).join("\n"), /无声栈后巷/);
  assert.equal(requests.length, 0);
});

test("Local visibility stays hidden off-site, invalid ids/leaks fail closed, and mid-game activation seeds from current elapsed", async () => {
  // Verify schema rejects premature public watch on local clock, off-site action on local clock, and reserved ids.
  const badBase = await loadMistport("en", { includeRumors: false }, "bad");
  const badHost = createKernel({ plugins: [storageMemory(), modelDemo(), ...plugins], texts });
  const trySettings = async (cfg) => {
    const candidate = structuredClone(badBase);
    candidate.settings["covel.factions"] = cfg;
    return badHost.create({ id: `bad-${Math.random().toString(36).slice(2)}`, ...candidate });
  };
  await assert.rejects(() => trySettings({
    clocks: [{ id: "constructor", faction: "X", title: "Y", place: "mid-harbor", max: 2, milestones: [] }],
  }));
  await assert.rejects(() => trySettings({
    clocks: [{
      id: "hidden-plot", faction: "Guild", title: "Audit", place: "guild-archive", max: 2, visibility: "local",
      milestones: [{ id: "m1", at: 1, label: "Draft", summary: "Drafting.", watch: { target: "guild-archive", state: "Leaked" } }],
    }],
  }));
  await assert.rejects(() => trySettings({
    clocks: [{ id: "hidden-plot", faction: "Guild", title: "Audit", place: "guild-archive", max: 2, visibility: "local", milestones: [] }],
    actions: [{ id: "meddle", label: "Meddle", clock: "hidden-plot", place: "mid-harbor", outcome: "Done." }],
  }));

  // Valid local clock + mid-game activation: start without factions, advance to elapsed=2, then activate local clock.
  const base = await loadMistport("en", { includeFactions: false, includeRumors: false }, "midgame");
  const { call, views, waitOne, requests } = await startSession(base, "The harbor stands quiet.", "mistport-midgame");
  await waitOne();
  await waitOne();
  assert.equal((await call("time@1/now")).elapsed, 2);

  const localExt = writeExtra("local-clock-ext", {
    plugins: ["covel.factions"],
    settings: {
      "covel.factions": {
        clocks: [{
          id: "archive-audit",
          faction: "Tide-Reader Guild",
          title: "Sealed Ledger Audit",
          place: "guild-archive",
          max: 2,
          cadence: 1,
          visibility: "local",
          milestones: [
            { id: "review", at: 1, label: "Ledgers Pulled", summary: "Archivists pull Report 74." },
            { id: "sealed-audit", at: 2, label: "Audit Closed", summary: "Archive seals Report 74.", watch: { target: "guild-archive", state: "Guild archive audit closed." } },
          ],
        }],
        actions: [{
          id: "delay-audit",
          label: "Misfile the ledger slip",
          clock: "archive-audit",
          place: "guild-archive",
          minProgress: 1,
          maxProgress: 1,
          delta: -1,
          foil: true,
          outcome: "The ledger audit stalls.",
        }],
      },
    },
  });
  await call(kernel.name + "/change", await loadExtension(localExt, "en", "mistport"));

  // Advance 1 shift (2 -> 3): seeded from before=2, so progress advances to 1 (NOT 2/completed from ticks 0..2),
  // stays hidden at mid-harbor, and publishes no public watch yet.
  await waitOne();
  assert.equal((await call("time@1/now")).elapsed, 3);
  assert.equal((await views("covel.factions"))[0].rows.length, 0);
  assert.equal((await views("covel.factions")).find((b) => b.type === "choices"), undefined);
  assert.equal((await call("watch@1/list", {})).length, 0);

  // Moving to guild-archive reveals the local clock and its local action.
  await call("scene@1/move", { place: "guild-archive" });
  assert.match((await views("covel.factions"))[0].rows[0].value, /1\/2 · Ledgers Pulled/);
  assert.ok((await views("covel.factions")).find((b) => b.type === "choices").options.some((o) => o.input.id === "delay-audit"));
  assert.equal(requests.length, 0);
});

async function startTradeRun() {
  const folders = ["atlas", "rumors", "markets", "factions"].map((id) => packs.plugins.get("covel." + id).folder);
  const loaded = await loadWorld(packs.worlds.get("mistport").folder, "en", folders, packs);
  return startSession(applyGameplaySelection(loaded.start, packs), "Low clouds over the piers.");
}

test("Atlas travel settles trade and faction deadlines, closing the descent and revealing a tide-gated alternate route", async () => {
  const { game, call, views, requests, findOpt } = await startTradeRun();
  const travel = (id) => findOpt("covel.atlas", (o) => o.input.id === id);
  const take = async (option) => {
    assert.ok(option, "Expected an offered action");
    await call(option.call, option.input);
  };
  const walk = async (route) => take(await travel(route));
  assert.doesNotMatch(JSON.stringify(await views("covel.atlas")), /hatch|undertow/i);
  assert.partialDeepStrictEqual(await game.call("atlas@1/travel", { id: "hatch", at: 0 }), { ok: false, error: { code: "conflict" } });
  await take(await findOpt("covel.markets", (o) => o.call === "markets@1/buy" && o.input.good === "sea-salt"));
  await take(await findOpt("covel.markets", (o) => o.input.plan === "guild" && o.input.route === "pier-to-gate"));

  await walk("gate"); // First low tide, the descent is open.
  assert.ok(await travel("descent"));
  await walk("seawall");
  await walk("gate"); // The escort arrives as the Council drops the portcullis.
  assert.ok(game.steps().at(-1).shows.some((s) => s.plugin === "covel.markets"));
  assert.equal((await call("plot@1/search", { query: "Tide-Seal Crisis" }))[0].status, "missed");
  await walk("seawall");
  assert.doesNotMatch(JSON.stringify(await views("covel.atlas")), /hatch/i);
  await walk("gate");
  assert.equal((await call("time@1/now")).part, "Low Tide (00:00)");
  assert.equal(await travel("descent"), undefined);
  assert.partialDeepStrictEqual(await game.call("atlas@1/travel", { id: "descent", at: 5 }), { ok: false, error: { code: "not_allowed" } });

  await walk("seawall"); // The hatch now appears, but has to wait for ebb.
  assert.match(JSON.stringify(await views("covel.atlas")), /Salt Fangs hatch/);
  assert.equal(await travel("hatch"), undefined);
  await walk("inn");
  await walk("quay");
  assert.match(JSON.stringify(await views("covel.rumors")), /flooded pier hatch/);
  assert.equal(requests.length, 0);
  await walk("hatch");
  assert.equal((await call("scene@1/current")).place, "undertow");
  assert.equal(requests.filter((r) => r.purpose === "narrate").length, 1);
});

test("Mistport: 60 offered actions, a fork before lockdown and a fresh-kernel restore with cargo in transit", async () => {
  const { forkGame, restore, save } = await covel("cli/program.ts");
  const original = await startTradeRun();
  const { host, requests } = original;
  let active = original;
  const choose = async (plugin, fields, session = active) => {
    const option = await session.findOpt("covel." + plugin, (o) =>
      Object.entries(fields).every(([key, val]) => o.input[key] === val));
    assert.ok(option, `No offered ${plugin} action for ${JSON.stringify(fields)}`);
    await session.call(option.call, option.input);
  };
  const walk = (id, session) => choose("atlas", { id }, session);
  const trade = async (method, good, qty = 1) => {
    const option = await active.findOpt("covel.markets", (o) =>
      o.call === "markets@1/" + method && o.input.good === good && o.input.qty === qty);
    assert.ok(option, `Missing ${method} for ${qty} × ${good}`);
    await active.call(option.call, option.input);
  };
  const quest = async (session) => (await session.call("plot@1/search", { query: "Tide-Seal Crisis" }))[0].status;
  const panels = async () => (await active.game.views()).map((view) => active.game.render(view, "en"));

  await trade("buy", "sea-salt");
  await trade("buy", "sea-salt");
  await walk("gate");
  const checkpoint = active.game.steps().at(-1).seq;
  await trade("sell", "sea-salt", 2);
  await choose("factions", { id: "sabotage-seal" });
  const other = gameControls((await forkGame(host, packs, active.game.id, { step: checkpoint })).game);
  await walk("seawall", other);
  await walk("gate", other);
  assert.equal(await quest(other), "missed");
  assert.equal(await quest(active), "done");
  await walk("seawall");
  await choose("rumors", { id: "winch-jammed-talk" });
  await trade("buy", "sea-salt");
  await choose("markets", { route: "pier-to-gate", plan: "guild" });
  for (const id of ["inn", "quay", "gate", "seawall"]) await walk(id);

  // Carry three kegs to the inn and ship just one oil barrel to keep enough cash for a valve at the tower.
  for (const [lap, plan] of ["guild", "guild", "relief", "smuggle"].entries()) {
    for (let i = 0; i < 3; i++) await trade("buy", "sea-salt");
    await walk("inn");
    await trade("sell", "sea-salt", 3);
    await trade("buy", "fog-oil");
    await choose("markets", { route: "inn-to-tower", plan });
    if (lap === 1) {
      const before = await panels();
      const saved = await save(host, active.game.id);
      const fresh = createKernel({ plugins: [storageMemory(), modelDemo((req) => requests.push(req)), ...plugins], texts });
      active = gameControls(await restore(fresh, packs, JSON.parse(JSON.stringify(saved))));
      assert.deepEqual(await panels(), before);
    }
    await walk("stairs");
    await trade("buy", "brass-valves");
    await walk("downhill");
    await trade("sell", "brass-valves");
  }
  await trade("buy", "sea-salt");
  await walk("gate");
  await trade("sell", "sea-salt");
  assert.equal(active.game.steps().filter((s) => /^(atlas|factions|rumors|markets)@1\//.test(s.call.name)).length, 60);
  assert.equal((await active.call("time@1/now")).elapsed, 24);
  assert.equal(await quest(active), "done");
  const balance = (await active.views("official.sheet")).flatMap((b) => b.rows ?? []).find((r) => r.name === "Harbor Marks");
  assert.equal(Number.parseInt(balance.value, 10), 46);
  assert.equal(requests.length, 0);
});
