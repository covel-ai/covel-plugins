import { z } from "zod";
import { defineContract, definePlugin, every, fail, view, type BlockInput } from "#kernel";
import { activity, requireUnlocked } from "#contracts/activity";
import { changes } from "#contracts/changes";
import { time } from "#contracts/time";
import { advance, distance } from "./schedule.ts";

const alarms = defineContract("shift-bell@1", {
  methods: {
    set: {
      input: z.strictObject({
        label: z.string().trim().min(1).max(64), parts: z.int().min(1).max(90),
        repeat: z.enum(["once", "repeat"]),
      }),
      effect: "write", callers: ["player"], output: z.null(),
    },
    cancel: {
      input: z.strictObject({ id: z.string() }), effect: "write", callers: ["player"], output: z.null(),
    },
    wait: {
      input: z.strictObject({ to: z.string(), at: z.int() }), effect: "write", callers: ["player"], output: z.null(),
    },
  },
});

const alarm = z.strictObject({ id: z.string(), label: z.string(), due: z.int(), interval: z.int() });

export default definePlugin({
  id: "covel.shift-bell",
  uses: { time, locks: every(activity) },
  settings: z.strictObject({ allowWait: z.boolean().default(true) }),
  state: { alarms: z.array(alarm).default([]) },
})
  .provide(alarms, {
    async set({ label, parts, repeat }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const current = await ctx.state.get("alarms");
      if (current.length >= 12) throw fail("not_allowed", ctx.t("full"));
      if (current.some((a) => a.label === label)) throw fail("conflict", ctx.t("duplicate"));
      const due = (await ctx.use.time.now(null)).elapsed + parts;
      await ctx.state.set("alarms", [...current, {
        id: ctx.id("bell", (id) => current.some((a) => a.id === id)), label, due, interval: repeat === "once" ? 0 : parts,
      }]);
      await ctx.show({ type: "text", text: { key: "set", values: { label, parts } } });
      return null;
    },
    async cancel({ id }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const current = await ctx.state.get("alarms");
      const target = current.find((a) => a.id === id);
      if (!target) throw fail("not_found", ctx.t("gone"));
      await ctx.state.set("alarms", current.filter((a) => a.id !== id));
      await ctx.show({ type: "text", text: { key: "removed", values: { label: target.label } } });
      return null;
    },
    async wait({ to, at }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const now = await ctx.use.time.now(null);
      if (!ctx.settings.allowWait || now.elapsed !== at || !distance(now.parts, now.part, to))
        throw fail("not_allowed", ctx.t("stale"));
      return ctx.use.time.skip({ to });
    },
  })
  .provide(changes, {
    async changed({ id, now }, ctx) {
      if (id !== "elapsed" || typeof now !== "number") return null;
      const { ring, pending } = advance(await ctx.state.get("alarms"), now);
      if (ring.length) {
        await ctx.state.set("alarms", pending);
        await ctx.show({ type: "card", title: { key: "ring" }, rows: ring.map(({ label, times }) => ({
          name: label, value: { key: times > 1 ? "several" : "due", values: { times } },
        })) });
      }
      return null;
    },
  })
  .provide(view, {
    async show(_, ctx) {
      const { part, parts, elapsed } = await ctx.use.time.now(null);
      const current = (await ctx.state.get("alarms")).sort((a, b) => a.due - b.due);
      const panels: BlockInput[] = [{
        type: "card", title: { key: "title" }, text: { key: "tip" },
        rows: current.map(({ label, due, interval }) => ({
          name: label, value: { key: interval ? "again" : "left", values: { count: due - elapsed, interval } },
        })),
      }];
      if (current.length) panels.push({
        type: "choices", options: current.map(({ label, id }) => ({
          label: { key: "cancel", values: { label } }, call: "shift-bell@1/cancel", input: { id },
        })),
      });
      if (current.length < 12) panels.push({
        type: "form", title: { key: "new" }, submit: { key: "add" }, call: "shift-bell@1/set", fields: [
          { kind: "text", name: "label", label: { key: "name" }, value: "", placeholder: { key: "example" } },
          { kind: "number", name: "parts", label: { key: "parts" }, min: 1, max: 90, value: 1 },
          { kind: "select", name: "repeat", label: { key: "mode" }, value: "once", options: [
            { value: "once", label: { key: "once" } }, { value: "repeat", label: { key: "repeat" } },
          ] },
        ],
      });
      if (ctx.settings.allowWait) {
        const next = parts.indexOf(part) + 1;
        const choices = [...parts.slice(next), ...parts.slice(0, next)];
        for (let i = 0; i < choices.length; i += 100) panels.push({
          type: "form", title: { key: "waitTip" }, submit: { key: "wait" }, call: "shift-bell@1/wait", input: { at: elapsed },
          fields: [{ kind: "select", name: "to", label: { key: "to" }, value: choices[i]!,
            options: choices.slice(i, i + 100).map((value) => ({
              value, label: { key: "eta", values: { part: value, count: distance(parts, part, value) } },
            })) }],
        });
      }
      return panels.map((block) => ({ place: "panel" as const, block }));
    },
  });
