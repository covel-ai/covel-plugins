import assert from "node:assert/strict";
import { test } from "node:test";
import { applyGameplaySelection, emptySheet, kernel, loadWorld, setupShowcase } from "./quickjs-harness.mjs";

const PLUGIN_ID = "covel.phone-social";
const { packs, play } = await setupShowcase([PLUGIN_ID, "covel.schedules", "covel.shift-bell"]);

async function startHaruka(language = "en", extensionIds = [PLUGIN_ID], extraPlugins = [], mutateStart) {
  const extensions = extensionIds.map((id) => packs.plugins.get(id).folder);
  const { start } = await loadWorld(packs.worlds.get("haruka-academy").folder, language, extensions, packs);
  const selected = applyGameplaySelection(
    start,
    packs,
    extraPlugins.length ? { plugins: [...new Set([...start.plugins, ...extraPlugins])] } : {},
  );
  const options = mutateStart?.(selected);
  const session = await play(selected, "Homeroom bell echoes in Class 2-B.", options);
  const phoneViews = (lang) => session.views(PLUGIN_ID, lang);
  const sheetValues = async () => {
    const cards = await session.views("official.sheet");
    return new Map(cards.flatMap((card) => (card.rows ?? []).map((r) => [r.name, r.value])));
  };
  return { ...session, phoneViews, sheetValues };
}

test("Haruka Academy without schedules: absent texts, stale choice rejection, verified path, and strict privacy", async () => {
  const { game, call, phoneViews, sheetValues, requests } = await startHaruka("en", [PLUGIN_ID], [], (start) => {
    start.plugins.unshift(emptySheet.id);
    return { extraPlugins: [emptySheet] };
  });

  // Morning (elapsed = 0): Kaho is absent from Class 2-B yet her DM arrives cleanly.
  const scene0 = await call("scene@1/current");
  assert.ok(!scene0.present.some((p) => p.id === "shiina-kaho"), "Kaho must start absent from Class 2-B");
  const [dm0, board0, choices0, form0] = await phoneViews();
  assert.equal(dm0.type, "card");
  assert.match(dm0.rows[0].name, /Kaho Shiina.*Away.*Belief/);
  assert.equal(board0.type, "card");
  assert.ok(board0.rows.some((r) => r.name.startsWith("[First-hand fact]")));
  assert.ok(board0.rows.some((r) => r.name.startsWith("[Belief]")));
  assert.ok(board0.rows.some((r) => r.name.startsWith("[Rumor]")));
  assert.equal(form0.type, "form");
  assert.equal(form0.call, "phone-social@1/sendNote");

  // Send a private check-in text containing a unique sentinel to an absent character.
  const sentinel = "PRIVATE_SENTINEL_KAHO_913";
  await call("phone-social@1/sendNote", { to: "shiina-kaho", note: sentinel, at: 0 });
  const [dmAfterNote, boardAfterNote] = await phoneViews();
  assert.ok(dmAfterNote.rows.some((r) => r.value.includes(sentinel) && r.name.includes("Away")));
  assert.ok(!JSON.stringify(boardAfterNote).includes(sentinel), "private note must never enter public board");
  assert.ok(!JSON.stringify(await call("relations@1/list")).includes(sentinel), "private note must never enter relations");
  const noteLog = game.steps().at(-1).shows.filter((s) => s.plugin === PLUGIN_ID).map((s) => game.render(s).text).join("\n");
  assert.ok(!noteLog.includes(sentinel), "private note must never enter step.shows common log");

  // Early action before unlock fails cleanly.
  assert.partialDeepStrictEqual(
    await game.call("phone-social@1/act", { action: "verify_akane_ledger", at: 0 }),
    { ok: false, error: { code: "not_allowed" } },
  );

  // Reply privately to Kaho -> raises Kaho affinity, keeps rumor heat untouched.
  const replyKaho = choices0.options.find((o) => o.input.action === "reply_kaho_private");
  await call(replyKaho.call, replyKaho.input);
  assert.partialDeepStrictEqual(
    await game.call("phone-social@1/act", { action: "publish_kaho_rumor", at: 0 }),
    { ok: false, error: { code: "conflict" } },
  );

  // Advance to Lunch (elapsed = 1): stale choices from elapsed = 0 must fail with conflict.
  await call("phone-social@1/act", { action: "wait_next_period", at: 0 });
  assert.equal((await call("time@1/now")).elapsed, 1);
  assert.partialDeepStrictEqual(
    await game.call("phone-social@1/act", { action: "verify_akane_ledger", at: 0 }),
    { ok: false, error: { code: "conflict" } },
  );
  assert.partialDeepStrictEqual(
    await game.call("phone-social@1/sendNote", { to: "shiina-kaho", note: "stale", at: 0 }),
    { ok: false, error: { code: "conflict" } },
  );

  // Akane's timed archive DM arrived while she is absent from Class 2-B.
  const [dm1] = await phoneViews();
  assert.ok(dm1.rows.some((r) => /Akane Toujou.*Away.*First-hand fact/.test(r.name)));

  // Verify ledger privately, then publish verified correction on the Campus Board.
  await call("phone-social@1/act", { action: "verify_akane_ledger", at: 1 });
  await call("phone-social@1/act", { action: "publish_verified_fact", at: 1 });

  const valsAfterVerify = await sheetValues();
  assert.equal(valsAfterVerify.get("Campus Rumor Heat"), "Calm");
  assert.equal(valsAfterVerify.get("Literature Club Review"), "Building Case");
  assert.equal(valsAfterVerify.get("Festival Readiness"), "18/100");
  assert.ok(
    (await call("relations@1/list")).edges.some(
      (e) => e.attitude === "friendly" && [e.from, e.to].sort().join(",") === "literature-club,newspaper-club",
    ),
  );

  // Advance to After School (elapsed = 2) and post the volunteer call while Dusk broadcast is open.
  await call("phone-social@1/act", { action: "wait_next_period", at: 1 });
  await call("phone-social@1/act", { action: "post_volunteer_call", at: 2 });

  const valsResolved = await sheetValues();
  assert.equal(valsResolved.get("Literature Club Review"), "Supported");
  assert.equal(valsResolved.get("Festival Readiness"), "28/100");
  const [dmResolved, boardResolved] = await phoneViews();
  assert.ok(dmResolved.rows.some((r) => /Haruka Mikoeda/.test(r.name) && /Verified & Supported/.test(r.value)));
  assert.ok(boardResolved.rows.some((r) => r.name.includes("[Refuted rumor]")));
  assert.ok(boardResolved.rows.some((r) => r.name.includes("[First-hand fact] Verified Repair-Ledger Bulletin")));
  assert.equal(requests.length, 0, "phone/board loop must make zero model calls");

  // Trigger one narrated turn and audit narrator + bookkeeper prompts for zero private data leakage.
  await call("main@1/respond", { text: "Check the hallway board before club rehearsal." });
  const narrateReq = requests.findLast((r) => r.purpose === "narrate");
  const judgeReq = requests.findLast((r) => r.purpose === "judge");
  assert.ok(narrateReq && judgeReq, "Expected narrator and bookkeeper prompts on demo respond");
  const combinedPrompts = [
    ...narrateReq.messages.map((m) => m.text),
    ...judgeReq.messages.map((m) => m.text),
  ].join("\n");
  assert.match(combinedPrompts, /First-hand fact/);
  assert.match(combinedPrompts, /Belief/);
  assert.match(combinedPrompts, /Refuted rumor/);
  assert.ok(!combinedPrompts.includes(sentinel), "private quick note leaked into narrator/bookkeeper prompts");
  assert.ok(!combinedPrompts.includes("keep Light Music Club off the board"), "Kaho private DM leaked into public facts");
  assert.ok(!combinedPrompts.includes("Keeping my own tie off"), "Akane private DM leaked into public facts");
  assert.ok(!combinedPrompts.includes("Verified & Supported"), "Haruka private outcome DM leaked into public facts");
});

test("Divergent paths, in-story retraction, kernel undo, quiet private path, and timed window expiry", async () => {
  const { game, call, phoneViews, sheetValues, requests } = await startHaruka("en", [PLUGIN_ID]);

  // Path 1: Publish Kaho's sighting as an unverified public rumor -> rumor heat rises.
  await call("phone-social@1/act", { action: "publish_kaho_rumor", at: 0 });
  assert.equal((await sheetValues()).get("Campus Rumor Heat"), "Spreading");
  const [, boardRumor] = await phoneViews();
  assert.ok(boardRumor.rows.some((r) => r.name.includes("[Rumor] Old Club Wing Moving-Dolly Post")));

  // In-story reversible correction: retract the unverified post.
  await call("phone-social@1/act", { action: "retract_rumor", at: 0 });
  assert.equal((await sheetValues()).get("Campus Rumor Heat"), "Whispers");
  const [, boardRetracted] = await phoneViews();
  assert.ok(boardRetracted.rows.some((r) => r.name.includes("[Retracted] Old Club Wing Moving-Dolly Post")));

  // Kernel undo reverses both retraction and rumor publication completely.
  await call(`${kernel.name}/undo`);
  await call(`${kernel.name}/undo`);
  assert.equal((await sheetValues()).get("Campus Rumor Heat"), "Whispers");
  const [, boardUndone] = await phoneViews();
  assert.ok(!boardUndone.rows.some((r) => r.name.includes("Moving-Dolly Post")));

  // Path 2: Quiet Private Path -> keeps archive verification and encouragement strictly private.
  await call("phone-social@1/act", { action: "reply_kaho_private", at: 0 });
  await call("phone-social@1/act", { action: "wait_next_period", at: 0 }); // elapsed = 1 (Lunch)
  await call("phone-social@1/act", { action: "verify_akane_ledger", at: 1 });
  await call("phone-social@1/act", { action: "share_charter_private", at: 1 });
  await call("phone-social@1/act", { action: "wait_next_period", at: 1 }); // elapsed = 2 (After School)
  await call("phone-social@1/act", { action: "reply_mio_private", at: 2 });

  const [dmQuiet, boardQuiet] = await phoneViews();
  assert.ok(dmQuiet.rows.some((r) => /Quiet Confidence/.test(r.value)));
  assert.equal((await sheetValues()).get("Campus Rumor Heat"), "Whispers");
  assert.equal(boardQuiet.rows.length, 4, "quiet private path must not add posts to the public board");

  // Undo back to Lunch (elapsed = 1) before Akane verification to test timed window expiration.
  for (let i = 0; i < 4; i++) await call(`${kernel.name}/undo`);
  assert.equal((await call("time@1/now")).elapsed, 1);

  // Advance past Club Hours to Dusk (elapsed = 4) without verifying Akane's ledger.
  await call("phone-social@1/act", { action: "wait_next_period", at: 1 }); // 2
  await call("phone-social@1/act", { action: "wait_next_period", at: 2 }); // 3
  await call("phone-social@1/act", { action: "wait_next_period", at: 3 }); // 4 (Dusk)
  assert.partialDeepStrictEqual(
    await game.call("phone-social@1/act", { action: "verify_akane_ledger", at: 4 }),
    { ok: false, error: { code: "not_allowed" } },
  );
  const [dmExpired] = await phoneViews();
  assert.ok(dmExpired.rows.some((r) => /Timed window missed/.test(r.value)));
  assert.ok(dmExpired.rows.some((r) => /Missed Archive Window/.test(r.value)));

  // Cautious Dusk volunteer post vs late After Closing post via undo.
  await call("phone-social@1/act", { action: "post_volunteer_call", at: 4 });
  assert.equal((await sheetValues()).get("Festival Readiness"), "14/100");
  await call(`${kernel.name}/undo`);
  await call("phone-social@1/act", { action: "wait_next_period", at: 4 }); // 5 (After Closing)
  await call("phone-social@1/act", { action: "post_volunteer_call", at: 5 });
  assert.equal((await sheetValues()).get("Festival Readiness"), "13/100");
  assert.equal(requests.length, 0);
});

test("Haruka Academy with covel.schedules in Simplified Chinese: schedule-driven absence and localized stages", async () => {
  const { call, phoneViews, sheetValues, requests } = await startHaruka("zh", ["covel.schedules", PLUGIN_ID]);

  // Morning (elapsed = 0): Mio is present in Class 2-B while Kaho is away.
  const [dmZh0, boardZh0] = await phoneViews("zh");
  assert.match(dmZh0.title, /同学私信.*早读/);
  assert.match(dmZh0.rows[0].name, /椎名果穗.*不在场.*个人推测/);
  assert.ok(boardZh0.rows.some((r) => r.name.includes("【一手事实】")));
  assert.ok(boardZh0.rows.some((r) => r.name.includes("【个人推测】")));
  assert.ok(boardZh0.rows.some((r) => r.name.includes("【未证实流言】")));

  // Advance to Lunch (elapsed = 1) and After School (elapsed = 2) while staying in Class 2-B:
  // covel.schedules moves Mio out to the Literature Clubroom, so Mio texts while absent!
  await call("phone-social@1/act", { action: "wait_next_period", at: 0 });
  await call("phone-social@1/act", { action: "wait_next_period", at: 1 });
  const sceneAfterSchool = await call("scene@1/current");
  assert.ok(!sceneAfterSchool.present.some((p) => p.id === "kamishiro-mio"), "schedules must move Mio away by After School");

  const [dmZh2] = await phoneViews("zh");
  assert.ok(dmZh2.rows.some((r) => /神代澪.*不在场/.test(r.name)), "absent Mio should text with 不在场 badge");

  // Moving to Literature Clubroom brings Mio back into present and flips her badge to 在场.
  await call("scene@1/move", { place: "literature-clubroom" });
  const sceneClubroom = await call("scene@1/current");
  assert.ok(sceneClubroom.present.some((p) => p.id === "kamishiro-mio"));
  const [dmZhClub] = await phoneViews("zh");
  assert.ok(dmZhClub.rows.some((r) => /神代澪.*在场/.test(r.name)), "present Mio should show 在场 badge");

  // Verify localized stage transitions work in Chinese (窃窃私语 -> 平静, 面临合并 -> 收集材料).
  await call("phone-social@1/act", { action: "verify_akane_ledger", at: 2 });
  await call("phone-social@1/act", { action: "publish_verified_fact", at: 2 });
  const valsZh = await sheetValues();
  assert.equal(valsZh.get("校园流言热度"), "平静");
  assert.equal(valsZh.get("文学部审查进度"), "收集材料");
  assert.equal(requests.length, 0);
});

test("allowWait disabled + Shift Bell time progress, note validation, and quiet-path privacy", async () => {
  const { game, call, phoneViews, requests } = await startHaruka("en", [PLUGIN_ID], ["covel.shift-bell"]);
  await call(`${kernel.name}/change`, { set: { [PLUGIN_ID]: { allowWait: false } } });

  // wait_next_period is hidden and rejected when allowWait is false.
  const choices0 = (await phoneViews()).find((b) => b.type === "choices");
  assert.ok(!choices0.options.some((o) => o.input.action === "wait_next_period"));
  assert.partialDeepStrictEqual(
    await game.call("phone-social@1/act", { action: "wait_next_period", at: 0 }),
    { ok: false, error: { code: "not_allowed" } },
  );

  // Locked contact and blank note are rejected cleanly.
  assert.partialDeepStrictEqual(
    await game.call("phone-social@1/sendNote", { to: "toujou-akane", note: "Early ping", at: 0 }),
    { ok: false, error: { code: "not_allowed" } },
  );
  assert.partialDeepStrictEqual(
    await game.call("phone-social@1/sendNote", { to: "shiina-kaho", note: "   ", at: 0 }),
    { ok: false, error: { code: "invalid_input" } },
  );

  // External clock advancement via Shift Bell triggers changes@1 notices and unlocks Akane/Mio DMs.
  await call("phone-social@1/act", { action: "reply_kaho_private", at: 0 });
  await call("shift-bell@1/wait", { to: "Lunch", at: 0 });
  const lunchShows = game.steps().at(-1).shows.filter((s) => s.plugin === PLUGIN_ID).map((s) => game.render(s).text);
  assert.ok(lunchShows.some((t) => /Akane Toujou/.test(t)));

  await call("phone-social@1/act", { action: "verify_akane_ledger", at: 1 });
  await call("phone-social@1/act", { action: "share_charter_private", at: 1 });
  await call("shift-bell@1/wait", { to: "After School", at: 1 });
  await call("phone-social@1/act", { action: "reply_mio_private", at: 2 });
  assert.equal(requests.length, 0);

  // Quiet private resolution must keep private charter verification and private replies out of narrator/bookkeeper facts
  // AND out of player-visible common log (step.shows used by novel export).
  const exportedLog = game
    .steps()
    .flatMap((step) => step.shows.filter((s) => s.plugin === PLUGIN_ID).map((s) => game.render(s).text))
    .join("\n");
  for (const forbidden of ["repair requisition", "Spring Mint charter", "charter summary", "Light Music Club", "closed archive cabinet"]) {
    assert.ok(!exportedLog.includes(forbidden), `private detail "${forbidden}" leaked into step.shows common log`);
  }

  await call("main@1/respond", { text: "Walk past the corridor bulletin board." });
  const promptDump = requests.flatMap((r) => r.messages.map((m) => m.text)).join("\n");
  assert.match(promptDump, /Anonymous corridor card/);
  assert.ok(!promptDump.includes("music storage closet"), "private archive verification leaked without publishing");
  assert.ok(!promptDump.includes("shrink the festival issue"), "Mio private DM leaked into public facts");
  assert.ok(!promptDump.includes("Quiet Confidence"), "Haruka private closing DM leaked into public facts");
});

test("Order coherence: rumor-then-verification refutes dolly post, and verification-first blocks debunked rumor when Kaho is answered last", async () => {
  // Ordering A: publish dolly rumor FIRST -> verify & publish ledger SECOND.
  const a = await startHaruka("en", [PLUGIN_ID]);
  await a.call("phone-social@1/act", { action: "publish_kaho_rumor", at: 0 });
  await a.call("phone-social@1/act", { action: "wait_next_period", at: 0 }); // elapsed = 1
  await a.call("phone-social@1/act", { action: "verify_akane_ledger", at: 1 });
  await a.call("phone-social@1/act", { action: "publish_verified_fact", at: 1 });

  const [dmA, boardA, choicesA] = await a.phoneViews();
  assert.ok(dmA.rows.some((r) => /Refuted by verified ledger/.test(r.value)));
  assert.ok(boardA.rows.some((r) => r.name.includes("[Refuted rumor] Old Club Wing Moving-Dolly Post")));
  assert.ok(!boardA.rows.some((r) => r.name.includes("[Rumor] Old Club Wing Moving-Dolly Post")));
  assert.ok(!choicesA.options.some((o) => o.input.action === "retract_rumor"));
  assert.partialDeepStrictEqual(
    await a.game.call("phone-social@1/act", { action: "retract_rumor", at: 1 }),
    { ok: false, error: { code: "conflict" } },
  );
  const councilEdgeA = (await a.call("relations@1/list")).edges.find(
    (e) => [e.from, e.to].sort().join(",") === "literature-club,student-council",
  );
  assert.equal(councilEdgeA.attitude, "neutral");
  assert.equal(a.requests.length, 0);

  // Ordering B: verify & publish ledger FIRST -> post volunteer call -> answer Kaho LAST.
  const b = await startHaruka("en", [PLUGIN_ID]);
  await b.call("phone-social@1/act", { action: "wait_next_period", at: 0 }); // elapsed = 1, Kaho still pending
  await b.call("phone-social@1/act", { action: "verify_akane_ledger", at: 1 });
  await b.call("phone-social@1/act", { action: "publish_verified_fact", at: 1 });

  const [, , choicesB1] = await b.phoneViews();
  assert.ok(!choicesB1.options.some((o) => o.input.action === "publish_kaho_rumor"));
  assert.partialDeepStrictEqual(
    await b.game.call("phone-social@1/act", { action: "publish_kaho_rumor", at: 1 }),
    { ok: false, error: { code: "conflict" } },
  );
  assert.ok(choicesB1.options.some((o) => o.input.action === "reply_kaho_private" && /ledger cleared/.test(o.label)));

  await b.call("phone-social@1/act", { action: "wait_next_period", at: 1 }); // elapsed = 2
  await b.call("phone-social@1/act", { action: "post_volunteer_call", at: 2 });
  // Arc stays active until Kaho is answered last.
  const [dmBeforeKaho] = await b.phoneViews();
  assert.ok(!dmBeforeKaho.rows.some((r) => /Haruka Mikoeda/.test(r.name)));

  await b.call("phone-social@1/act", { action: "reply_kaho_private", at: 2 });
  const [dmBFinal] = await b.phoneViews();
  assert.ok(dmBFinal.rows.some((r) => /Replied privately after verification/.test(r.value)));
  assert.ok(dmBFinal.rows.some((r) => /Haruka Mikoeda/.test(r.name) && /Verified & Supported/.test(r.value)));
  assert.equal(b.requests.length, 0);
});

test("Custom clock start: DM arrival periods and wait labels follow live clock.part", async () => {
  const { call, phoneViews } = await startHaruka("en", [PLUGIN_ID], [], (selected) => {
    selected.settings["official.time"].clock.start = 2; // Start at After School instead of Morning.
  });

  const [dm0, , choices0] = await phoneViews();
  assert.match(dm0.title, /After School/);
  assert.match(dm0.rows[0].name, /Kaho Shiina.*After School/);
  assert.ok(choices0.options.some((o) => o.input.action === "wait_next_period" && o.label === "Wait until Club Hours"));

  await call("phone-social@1/act", { action: "wait_next_period", at: 0 });
  const [dm1, , choices1] = await phoneViews();
  assert.match(dm1.title, /Club Hours/);
  assert.match(dm1.rows[0].name, /Kaho Shiina.*After School/);
  assert.match(dm1.rows[1].name, /Akane Toujou.*Club Hours/);
  assert.ok(choices1.options.some((o) => o.input.action === "wait_next_period" && o.label === "Wait until Dusk"));
});
