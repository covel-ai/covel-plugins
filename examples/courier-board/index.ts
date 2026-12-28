import { z } from "zod";
import { defineContract, definePlugin, every, fail, view, type BlockInput, type Ctx } from "#kernel";
import { activity, requireUnlocked } from "#contracts/activity";
import { changes } from "#contracts/changes";
import { facts } from "#contracts/facts";
import { items } from "#contracts/items";
import { relations } from "#contracts/relations";
import { scene } from "#contracts/scene";
import { time } from "#contracts/time";
import { values } from "#contracts/values";
import { status } from "./status.ts";

const job = z.strictObject({
  id: z.string().min(1).max(64), title: z.string().min(1).max(80),
  place: z.string().min(1), destination: z.string().min(1).max(60),
  person: z.string().min(1), recipient: z.string().min(1).max(60),
  item: z.string().min(1), cargo: z.string().min(1).max(60), count: z.int().min(1).max(9999),
  reward: z.string().min(1).max(60), amount: z.int().min(1).max(9999),
  deadline: z.int().min(0), after: z.string().min(1).optional(),
});

const localJobs = defineContract("local-jobs@1", {
  methods: {
    list: { input: z.null(), output: z.array(job), effect: "read", callers: ["plugin"] },
  },
});

const board = defineContract("courier-board@1", {
  methods: {
    act: {
      input: z.strictObject({ action: z.enum(["accept", "deliver", "travel"]), id: z.string(), at: z.int() }),
      output: z.null(), effect: "write", callers: ["player"],
    },
  },
});

const uses = { items, time, scene, locks: every(activity), graph: every(relations), listeners: every(changes), boards: every(localJobs) };
const settings = z.strictObject({
  jobs: z.array(job).max(30).default([]).meta({ grows: true }),
  stops: z.array(z.strictObject({
    place: z.string().min(1), name: z.string().min(1), present: z.array(z.string()).max(12),
  })).max(12).default([]),
});
const state = { accepted: z.array(z.string()).default([]), done: z.array(z.string()).default([]) };
type C = Ctx<typeof uses, typeof state, typeof settings>;

async function listings(ctx: C) {
  const jobs = [...ctx.settings.jobs];
  for (const board of ctx.use.boards) jobs.push(...await board.list(null));
  if (jobs.length > 30 || new Set(jobs.map((j) => j.id)).size !== jobs.length) throw fail("invalid_input", ctx.t("bad"));
  const clock = await ctx.use.time.now(null);
  const scene = await ctx.use.scene.current(null);
  const bag = await ctx.use.items.list(null);
  const progress = { elapsed: clock.elapsed, accepted: await ctx.state.get("accepted"), done: await ctx.state.get("done") };
  const offers = jobs.map((job) => ({ job, phase: status(job, progress, scene, bag) })).filter((o) => o.phase !== "hidden");
  return { offers, clock, scene, ...progress };
}

export default definePlugin({ id: "covel.courier-board", uses, settings, state })
  .provide(board, {
    async act({ id, action, at }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const { offers, clock, scene, accepted, done } = await listings(ctx);
      if (clock.elapsed !== at) throw fail("conflict", ctx.t("refresh"));
      if (action === "travel") {
        // Only a world's explicit stops enable travel. A job provider cannot add a shortcut.
        const stop = ctx.settings.stops.find((s) => s.place === id);
        if (!stop || stop.place === scene.place) throw fail("not_allowed", ctx.t("refresh"));
        await ctx.use.time.skip({ to: clock.parts[(clock.parts.indexOf(clock.part) + 1) % clock.parts.length]! });
        await ctx.use.scene.move({ place: stop.place, present: stop.present });
        await ctx.show({ type: "text", text: { key: "arrived", values: { name: stop.name } } });
        return null;
      }
      const offer = offers.find((o) => o.job.id === id);
      if (!offer || offer.phase !== (action === "accept" ? "open" : "ready")) throw fail("conflict", ctx.t("refresh"));
      const j = offer.job;
      if (action === "accept") {
        await ctx.state.set("accepted", [...accepted, id]);
        await ctx.show({ type: "text", text: { key: "signed", values: { title: j.title } } });
        return null;
      }
      await ctx.state.set("done", [...done, id]);
      await ctx.use.items.lose({ id: j.item, count: j.count });
      await ctx.use.items.gain({ name: j.reward, count: j.amount });
      await ctx.use.graph[0]?.set({
        from: ctx.t("courier"), to: j.recipient, label: ctx.t("trusted"), attitude: "friendly", mutual: true, note: j.title,
      });
      for (const l of ctx.use.listeners) await l.changed({ id: "courierDone", before: done.length, now: done.length + 1 });
      await ctx.show({ type: "text", text: { key: "paid", values: { title: j.title, name: j.recipient } } });
      return null;
    },
  })
  .provide(values, { values: async (_, ctx) => ({ courierDone: (await ctx.state.get("done")).length }) })
  .provide(facts, {
    async tell(_, ctx) {
      const { offers } = await listings(ctx);
      const records: Record<string, string> = {};
      for (const { job, phase } of offers) records["courier-board/" + job.id] = job.title + " · " + ctx.t(phase);
      return records;
    },
    async check(_, ctx) { return ctx.t("rule"); },
  })
  .provide(view, {
    async show(_, ctx) {
      const { offers, elapsed: at, done, scene } = await listings(ctx);
      const panels: BlockInput[] = [{
        type: "card", title: { key: "title", values: { count: done.length } }, text: { key: offers.length ? "tip" : "empty" },
        rows: offers.map(({ job: j, phase }) => ({
          name: j.title, value: phase === "done" || phase === "late" ? { key: phase } : {
            key: "job", values: { cargo: j.cargo, count: j.count, place: j.destination, name: j.recipient, reward: j.reward,
              amount: j.amount, left: j.deadline - at, status: ctx.t(phase) },
          },
        })),
      }];
      const options: Extract<BlockInput, { type: "choices" }>["options"] = [];
      for (const { job: j, phase } of offers) {
        if (phase !== "open" && phase !== "ready") continue;
        const action = phase === "open" ? "accept" : "deliver";
        options.push({ label: { key: action, values: { title: j.title } }, call: "courier-board@1/act", input: { action, id: j.id, at } });
      }
      for (const stop of ctx.settings.stops) if (stop.place !== scene.place) options.push({
        label: { key: "travel", values: { name: stop.name } }, call: "courier-board@1/act", input: { action: "travel", id: stop.place, at },
      });
      if (options.length) panels.push({ type: "choices", options });
      return panels.map((block) => ({ place: "panel" as const, block }));
    },
  });
