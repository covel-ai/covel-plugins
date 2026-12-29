import { z } from "zod";
import { defineContract, definePlugin, every, fail, view, type BlockInput, type Ctx } from "#kernel";
import { after } from "#contracts/after";
import { facts } from "#contracts/facts";
import { narration } from "#contracts/narration";

const id = z.string().trim().min(1).max(64);
const title = z.string().trim().min(1).max(160);
const note = z.string().trim().min(1).max(240);
const chapter = z.strictObject({
  id, title, summary: z.string().trim().min(1).max(600),
  keyEvents: z.array(note).max(5).optional(),
  spoiler: z.string().trim().min(1).max(600).optional(),
});
const settings = z.strictObject({
  bookTitle: title,
  chapters: z.array(chapter).min(1).max(60)
    .refine((list) => new Set(list.map((c) => c.id)).size === list.length, "Chapter ids must be unique"),
});
const uses = { narrators: every(narration) };
const maxNotes = 12;
const state = {
  current: z.int().min(0).max(59).default(0),
  peeks: z.array(id).max(60).default([]),
  divergences: z.array(z.strictObject({ chapter: id, note })).max(maxNotes).default([]),
  pendingJump: id.nullable().default(null),
};
type C = Ctx<typeof uses, typeof state, typeof settings>;

const compass = defineContract("book-transmigrate@1", {
  methods: {
    jump: {
      input: z.union([
        z.strictObject({ id, narrate: z.boolean().optional() }),
        z.strictObject({ id, mode: z.enum(["silent", "narrate"]) }),
      ]),
      output: z.null(), effect: "write", callers: ["player"],
    },
    peek: { input: z.null(), output: z.null(), effect: "write", callers: ["player"] },
    advance: { input: z.null(), output: z.null(), effect: "write", callers: ["player"] },
    diverge: {
      input: z.strictObject({ note, at: id.optional() }),
      output: z.null(), effect: "write", callers: ["player"],
    },
  },
});

async function current(ctx: C) {
  const index = await ctx.state.get("current");
  const chapter = ctx.settings.chapters[index]!;
  const outline = [chapter.summary, ...(chapter.keyEvents ?? []), chapter.spoiler].filter(Boolean).join("\n");
  return { index, chapter, outline };
}

export default definePlugin({ id: "covel.book-transmigrate", settings, uses, state })
  .provide(compass, {
    async jump(input, ctx) {
      const { id } = input;
      const narrate = "mode" in input ? input.mode === "narrate" : input.narrate;
      const index = ctx.settings.chapters.findIndex((c) => c.id === id);
      if (index < 0) throw fail("not_found", ctx.t("unknown"));
      const narrator = ctx.use.narrators[0];
      if (narrate && !narrator) throw fail("invalid_input", ctx.t("noNarrator"));
      await ctx.state.set("current", index);
      if (narrator && narrate !== false) {
        await ctx.state.set("pendingJump", id);
        await narrator.continue(null);
      }
      return null;
    },
    async peek(_, ctx) {
      const { chapter } = await current(ctx);
      const peeks = await ctx.state.get("peeks");
      await ctx.state.set("peeks", peeks.includes(chapter.id) ? peeks.filter((key) => key !== chapter.id) : [...peeks, chapter.id]);
      return null;
    },
    async advance(_, ctx) {
      const next = (await ctx.state.get("current")) + 1;
      if (next >= ctx.settings.chapters.length) throw fail("not_allowed", ctx.t("end"));
      await ctx.state.set("current", next);
      return null;
    },
    async diverge({ note, at }, ctx) {
      const { chapter } = await current(ctx);
      if (at && at !== chapter.id) throw fail("conflict", ctx.t("stale"));
      const notes = await ctx.state.get("divergences");
      await ctx.state.set("divergences", [...notes, { chapter: chapter.id, note }].slice(-maxNotes));
      return null;
    },
  })
  .provide(facts, {
    async tell(_, ctx) {
      const { chapter, outline } = await current(ctx);
      const out: Record<string, string> = {
        "book/canon": ctx.t("canon", { title: chapter.title, outline }),
      };
      const notes = await ctx.state.get("divergences");
      if (notes.length) out["book/divergences"] = ctx.t("changed", { notes: notes.map((n) => `${n.chapter}: ${n.note}`).join("\n") });
      if (await ctx.state.get("pendingJump")) out["book/jump"] = ctx.t("arrival", { title: chapter.title, step: ctx.step.seq });
      return out;
    },
    check: async () => "",
  })
  .provide(after, {
    async after(_, ctx) {
      if (await ctx.state.get("pendingJump")) await ctx.state.set("pendingJump", null);
      return null;
    },
  })
  .provide(view, {
    async show(_, ctx) {
      const { chapter, index, outline } = await current(ctx);
      const { bookTitle, chapters } = ctx.settings;
      const revealed = (await ctx.state.get("peeks")).includes(chapter.id);
      const notes = await ctx.state.get("divergences");
      const titles = new Map(chapters.map((c) => [c.id, c.title]));
      const options: Extract<BlockInput, { type: "choices" }>["options"] = [
        { label: { key: revealed ? "hide" : "peek" }, call: "book-transmigrate@1/peek", input: null },
      ];
      if (index + 1 < chapters.length) options.push({ label: { key: "next" }, call: "book-transmigrate@1/advance", input: null });
      const fields: Extract<BlockInput, { type: "form" }>["fields"] = [
        {
          kind: "select", name: "id", label: { key: "chapter" }, value: chapter.id,
          options: chapters.map((c, i) => ({ value: c.id, label: `${i + 1}. ${c.title}` })),
        },
      ];
      const canNarrate = ctx.use.narrators.length > 0;
      if (canNarrate) fields.push({
        kind: "select", name: "mode", label: { key: "mode" }, value: "silent",
        options: [
          { value: "silent", label: { key: "silent" } },
          { value: "narrate", label: { key: "openScene" } },
        ],
      });
      const panels: BlockInput[] = [
        {
          type: "card", title: { key: "title", values: { bookTitle } }, text: chapter.title,
          rows: [
            { name: { key: "progress" }, value: `${index + 1} / ${chapters.length}`, share: (index + 1) / chapters.length },
            { name: { key: "original" }, value: revealed ? outline : { key: "hidden" } },
            ...notes.map((n) => ({ name: { key: "change", values: { title: titles.get(n.chapter) ?? n.chapter } }, value: n.note })),
          ],
        },
        { type: "choices", layout: { kind: "grid", columns: 2 }, options },
        {
          type: "form", title: { key: "jumpHint" }, call: "book-transmigrate@1/jump", fields,
          input: canNarrate ? {} : { narrate: false }, submit: { key: canNarrate ? "jump" : "silent" },
        },
        {
          type: "form", title: { key: "record" }, call: "book-transmigrate@1/diverge", input: { at: chapter.id },
          fields: [{ kind: "text", name: "note", label: { key: "note" }, placeholder: { key: "example" } }],
          submit: { key: "save" },
        },
      ];
      return panels.map((block) => ({ place: "panel" as const, block }));
    },
  });
