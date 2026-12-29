import { z } from "zod";
import { CovelError, definePlugin, every, view, type Ctx, type Text } from "#kernel";
import { changes } from "#contracts/changes";
import { facts } from "#contracts/facts";
import { scene } from "#contracts/scene";
import { time } from "#contracts/time";

const label = z.string().trim().min(1).max(100);
const slot = z.strictObject({
  part: label, place: label, activity: label.optional(),
  days: z.array(z.int().min(1).max(7)).min(1).max(7).optional(),
});
const entry = z.strictObject({
  person: label, slots: z.array(slot).min(1).max(64), stayWhileEngaged: z.boolean().default(true),
});
const settings = z.strictObject({
  entries: z.array(entry).max(12).default([]).meta({ grows: true }),
}).refine(({ entries }) => new Set(entries.map(e => e.person.toLowerCase())).size === entries.length,
  "Each person needs a single timetable");
const uses = { clocks: every(time), scenes: every(scene) };
const state = {
  last: z.object({ elapsed: z.int(), place: z.string(), leaving: z.array(z.string()) }).nullable().default(null),
};
type C = Ctx<typeof uses, typeof state, typeof settings>;
type Slot = z.infer<typeof slot>;
type Clock = z.infer<typeof time.methods.now.output>;

// Elapsed days keep the seven-day cycle intact across month and year boundaries.
const matches = (slot: Slot, days: number) => !slot.days || slot.days.includes(days % 7 + 1);

function upcoming(slots: Slot[], clock: Clock) {
  const index = clock.parts.indexOf(clock.part);
  let next: { slot: Slot; days: number; position: number } | undefined;
  for (const slot of slots) {
    const part = clock.parts.indexOf(slot.part);
    if (part < 0) continue;
    let days = part > index ? 0 : 1;
    while (!matches(slot, clock.days + days)) days++;
    const position = days * clock.parts.length + part;
    if (!next || position < next.position) next = { slot, days, position };
  }
  return next;
}

async function timetable(ctx: C) {
  const clock = ctx.use.clocks[0], stage = ctx.use.scenes[0];
  if (!clock || !stage || !ctx.settings.entries.length) return;
  const now = await clock.now(null);
  const here = await stage.current(null);
  if (!here.place) return;
  const last = await ctx.state.get("last");
  const synced = last?.elapsed === now.elapsed && last.place === here.place;
  const local = (place?: string) => place !== undefined && (place === here.place || place === here.placeName);
  const people = ctx.settings.entries.map(({ person, slots, stayWhileEngaged }) => {
    const key = person.toLowerCase();
    const present = here.present.find(p => p.id.toLowerCase() === key)
      ?? here.present.find(p => p.name.toLowerCase() === key || p.aliases.some(alias => alias.toLowerCase() === key));
    const current = slots.find(s => s.part === now.part && matches(s, now.days));
    const leaving = Boolean(present && synced && last.leaving.includes(present.id));
    return { person, slots, stayWhileEngaged, present, current, leaving };
  });
  return { now, stage, place: here.place, local, last, synced, people };
}
type Table = NonNullable<Awaited<ReturnType<typeof timetable>>>;

async function sync(ctx: C, table: Table, before?: number) {
  const { now, stage, place, local, last, people } = table;
  if (table.synced) return;
  // Only a single-shift, same-day clock step gives someone one shift to say goodbye.
  const grace = before !== undefined && now.elapsed - before === 1 && before === (last?.elapsed ?? 0) && (!last || last.place === place)
    && now.parts.indexOf(now.part) > 0;
  const leaving: string[] = [];
  for (const { person, present, current, stayWhileEngaged } of people) {
    if (local(current?.place) === Boolean(present)) continue;
    if (present && grace && stayWhileEngaged && !last?.leaving.includes(present.id)) {
      leaving.push(present.id);
      continue;
    }
    // Isolate each edit so a watch absence or unknown character cannot veto the whole shift.
    try {
      await stage.cast(present ? { leave: [present.id] } : { enter: [person] });
    } catch (error) {
      if (!(error instanceof CovelError) || !["not_allowed", "invalid_input", "not_found"].includes(error.code)) throw error;
    }
  }
  await ctx.state.set("last", { elapsed: now.elapsed, place, leaving });
}

function location(slot?: Slot, leaving = false): Exclude<Text, string> {
  if (!slot) return { key: leaving ? "goodbye" : "free" };
  const place = slot.place;
  if (leaving) return { key: "leaving", values: { place } };
  if (slot.activity) return { key: "activity", values: { place, activity: slot.activity } };
  return { key: "at", values: { place } };
}

export default definePlugin({ id: "covel.schedules", uses, settings, state })
  .provide(changes, {
    async changed({ id, before, now }, ctx) {
      // official.time sends elapsed exactly once per move, even when day and part both change.
      if (id !== "elapsed" && id !== "place") return null;
      const table = await timetable(ctx);
      if (!table || now !== (id === "elapsed" ? table.now.elapsed : table.place)) return null;
      await sync(ctx, table, id === "elapsed" && typeof before === "number" ? before : undefined);
      return null;
    },
  })
  .provide(facts, {
    async tell(_, ctx) {
      const records: Record<string, string> = {};
      let table = await timetable(ctx);
      if (table && !table.synced) {
        // First use or re-enabled after a jump. Read back the cast that scene actually admitted.
        await sync(ctx, table);
        table = await timetable(ctx);
      }
      if (!table) return records;
      for (const { person, present, current, slots, leaving } of table.people) {
        const next = upcoming(slots, table.now);
        if (!present && !table.local(next?.slot.place)) continue;
        const name = present?.name ?? person;
        const id = "schedules/" + person;
        if (present && (leaving || table.local(current?.place))) {
          const text = location(current, leaving);
          records[id] = ctx.t("fact", { name, detail: ctx.t(text.key, text.values) });
        }
        if (next) {
          const text = location(next.slot);
          records[id + "/next"] = ctx.t("plan", { name, days: next.days, part: next.slot.part, detail: ctx.t(text.key, text.values) });
        }
      }
      return records;
    },
    async check(_, ctx) {
      return ctx.settings.entries.length && ctx.use.clocks.length && ctx.use.scenes.length ? ctx.t("rule") : "";
    },
  })
  .provide(view, {
    async show(_, ctx) {
      const table = await timetable(ctx);
      if (!table) return [];
      const rows = table.people.flatMap(({ person, present, current, slots, leaving }) => {
        const next = upcoming(slots, table.now);
        const row = { name: present?.name ?? person, value: location(current, leaving) };
        if (!next) return [row];
        const name = { key: "next", values: { days: next.days, part: next.slot.part } };
        return [row, { name, value: location(next.slot) }];
      });
      return [{ place: "panel" as const, block: {
        type: "card" as const, title: { key: "title", values: { part: table.now.part } }, rows,
      } }];
    },
  });
