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
  last: z.object({
    elapsed: z.int(),
    place: z.string(),
    leaving: z.array(z.string()),
    entries: z.array(z.string()).optional(),
    known: z.record(z.string(), z.string()).optional(),
  }).nullable().default(null),
};
type C = Ctx<typeof uses, typeof state, typeof settings>;
type Slot = z.infer<typeof slot>;
type Clock = z.infer<typeof time.methods.now.output>;
type Present = z.infer<typeof scene.methods.current.output>["present"][number];

// Elapsed days keep the seven-day cycle intact across month and year boundaries.
const matches = (slot: Slot, days: number) => !slot.days || slot.days.includes(days % 7 + 1);
const matchPresent = (list: Present[], person: string) => {
  const key = person.toLowerCase();
  return list.find(p => p.id.toLowerCase() === key)
    ?? list.find(p => p.name.toLowerCase() === key || p.aliases.some(alias => alias.toLowerCase() === key));
};
const rememberPresent = (known: Record<string, string>, list: Present[]) => {
  for (const p of list) {
    known[p.id.toLowerCase()] = p.id;
    known[p.name.toLowerCase()] = p.id;
    for (const alias of p.aliases) known[alias.toLowerCase()] = p.id;
  }
};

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

function resolveScheduled(entries: z.infer<typeof settings>["entries"], presentList: Present[], known: Record<string, string>) {
  const seenIds = new Set<string>();
  const resolved = [];
  for (const { person, slots, stayWhileEngaged } of entries) {
    const key = person.toLowerCase();
    const present = matchPresent(presentList, person);
    const canonId = present?.id ?? known[key];
    // Deduplicate entries that resolve to the same character (e.g. id plus display name/alias).
    if (canonId) {
      if (seenIds.has(canonId)) continue;
      seenIds.add(canonId);
    }
    resolved.push({ person, key, id: canonId ?? person, slots, stayWhileEngaged, present });
  }
  return resolved;
}

async function timetable(ctx: C) {
  const clock = ctx.use.clocks[0], stage = ctx.use.scenes[0];
  if (!clock || !stage || !ctx.settings.entries.length) return;
  const now = await clock.now(null);
  const here = await stage.current(null);
  if (!here.place) return;
  const last = await ctx.state.get("last");
  const known: Record<string, string> = { ...(last?.known ?? {}) };
  rememberPresent(known, here.present);
  const entryKeys = ctx.settings.entries.map(e => e.person.toLowerCase());
  const sameSlot = last?.elapsed === now.elapsed && last.place === here.place;
  const synced = sameSlot && last.entries !== undefined && entryKeys.every(k => last.entries!.includes(k));
  const local = (place?: string) => place !== undefined && (place === here.place || place === here.placeName);
  const people = resolveScheduled(ctx.settings.entries, here.present, known).map(item => ({
    ...item,
    current: item.slots.find(s => s.part === now.part && matches(s, now.days)),
    leaving: Boolean(item.present && sameSlot && last.leaving.includes(item.present.id)),
  }));
  return { now, stage, place: here.place, present: here.present, known, entryKeys, sameSlot, local, last, synced, people };
}
type Table = NonNullable<Awaited<ReturnType<typeof timetable>>>;

async function sync(ctx: C, table: Table, before?: number) {
  const { now, stage, place, entryKeys, sameSlot, local, last, people } = table;
  const entered = new Set<string>();
  if (table.synced) return { entered };
  // Only a single-shift, same-day clock step gives someone one shift to say goodbye.
  const grace = before !== undefined && now.elapsed - before === 1 && before === (last?.elapsed ?? 0) && (!last || last.place === place)
    && now.parts.indexOf(now.part) > 0;
  let livePresent = table.present;
  const known: Record<string, string> = { ...table.known };
  const priorKeys = sameSlot && last?.entries ? new Set(last.entries) : undefined;
  const leaving = sameSlot ? last!.leaving.filter(id => livePresent.some(p => p.id === id)) : [];
  const handled = new Set<string>();
  for (let i = 0; i < people.length; i++) {
    const { person, key, current, stayWhileEngaged } = people[i]!;
    const present = matchPresent(livePresent, person);
    const cid = present?.id ?? known[key];
    if (cid && handled.has(cid)) continue;
    if (priorKeys?.has(key)) {
      if (cid) handled.add(cid);
      continue;
    }
    if (present && sameSlot && leaving.includes(present.id)) {
      handled.add(present.id);
      continue;
    }
    if (local(current?.place) === Boolean(present)) {
      if (cid) handled.add(cid);
      continue;
    }
    if (present && grace && stayWhileEngaged && !last?.leaving.includes(present.id)) {
      leaving.push(present.id);
      handled.add(present.id);
      continue;
    }
    // Isolate each edit so a watch absence or unknown character cannot veto the whole shift.
    try {
      await stage.cast(present ? { leave: [present.id] } : { enter: [person] });
      if (present) {
        handled.add(present.id);
        livePresent = livePresent.filter(p => p.id !== present.id);
      } else {
        livePresent = (await stage.current(null)).present;
        rememberPresent(known, livePresent);
        const added = matchPresent(livePresent, person);
        if (added) {
          handled.add(added.id);
          // First entry wins even if the earlier alias was unresolved until this admission revealed its canonical id.
          if (people.slice(0, i).some(earlier => known[earlier.key] === added.id)) {
            await stage.cast({ leave: [added.id] });
            livePresent = livePresent.filter(p => p.id !== added.id);
          } else {
            entered.add(added.id);
          }
        }
      }
    } catch (error) {
      if (!(error instanceof CovelError) || !["not_allowed", "invalid_input", "not_found"].includes(error.code)) throw error;
    }
  }
  await ctx.state.set("last", { elapsed: now.elapsed, place, leaving, entries: entryKeys, known });
  return { entered };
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
      let entered = new Set<string>();
      if (table && !table.synced) {
        // First use or mid-game extension growth. Read back the cast that scene actually admitted.
        ({ entered } = await sync(ctx, table));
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
          const factKey = leaving ? "departing" : entered.has(present.id) ? "arrived" : "fact";
          records[id] = ctx.t(factKey, { name, detail: ctx.t(text.key, text.values) });
        }
        if (next) {
          const text = location(next.slot);
          records[id + "/next"] = ctx.t("plan", { name, days: next.days, part: next.slot.part, detail: ctx.t(text.key, text.values) });
        }
      }
      if (Object.keys(records).length) records["schedules"] = ctx.t("pacing");
      return records;
    },
    async check(_, ctx) {
      const stage = ctx.use.scenes[0];
      if (!ctx.settings.entries.length || !ctx.use.clocks.length || !stage) return "";
      const table = await timetable(ctx);
      const people = table?.people ?? await (async () => {
        const [here, last] = await Promise.all([stage.current(null), ctx.state.get("last")]);
        const known: Record<string, string> = { ...(last?.known ?? {}) };
        rememberPresent(known, here.present);
        return resolveScheduled(ctx.settings.entries, here.present, known).map(p => ({ ...p, leaving: false }));
      })();
      const scheduled = people.map(p => (p.id !== p.person ? `${p.id} (${p.person})` : p.id)).join(", ");
      const departing = people
        .filter(p => p.leaving)
        .map(p => (p.present && p.present.name !== p.id ? `${p.id} (${p.present.name})` : p.id))
        .join(", ");
      return {
        rules: ctx.t("rule", { people: scheduled }),
        current: departing ? ctx.t("check_leaving", { people: departing }) : "",
      };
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
