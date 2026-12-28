import { z } from "zod";
import { appendOnly, defineContract, definePlugin, every, fail, view, type Text } from "#kernel";

const MAX_INPUT = 4000;
const MAX_OUTPUT = 8000;
const MAX_VISIBLE = 20;
const MAX_VIEW_CHARS = 40_000;

export const noteFormat = defineContract("note-format@1", {
  methods: {
    describe: {
      description: "Describe a note formatter for discovery.",
      input: z.null(),
      output: z.object({ id: z.string(), name: z.string(), summary: z.string() }),
      effect: "read",
      callers: ["plugin"],
    },
    format: {
      description: "Format plain note text deterministically.",
      input: z.object({ text: z.string() }),
      output: z.object({ text: z.string() }),
      effect: "read",
      callers: ["plugin"],
    },
  },
});

export const notesWorkbench = defineContract("notes-workbench@1", {
  methods: {
    save: {
      description: "Save a note, optionally formatting it through a selected note-format@1 provider.",
      input: z.object({
        text: z.string(),
        formatter: z.string().default("raw"),
      }),
      output: z.object({
        id: z.string(),
        text: z.string(),
        formatter: z.string().nullable(),
      }),
      effect: "write",
      callers: ["player", "plugin"],
    },
  },
});

const noteRecord = z.object({
  id: z.string(),
  text: z.string(),
  formatter: z.string().nullable(),
});

/** Composable notes workbench: discovers note-format@1 plugins and persists notes atomically in append-only state. */
export default definePlugin({
  id: "covel.notes-workbench",
  uses: { formatters: every(noteFormat) },
  state: { notes: appendOnly(noteRecord) },
})
  .provide(notesWorkbench, {
    async save({ text, formatter }, ctx) {
      if (text.length > MAX_INPUT) throw fail("invalid_input", "Note exceeds maximum length");
      const raw = text.trim();
      if (!raw) throw fail("invalid_input", "Note text must not be blank");
      const selected = formatter.trim();
      let savedText = raw;
      let providerId: string | null = null;
      if (selected && selected !== "raw") {
        let matched: (typeof ctx.use.formatters)[number] | undefined;
        for (const candidate of ctx.use.formatters) {
          const info = await candidate.describe(null);
          if (info.id === selected) {
            matched = candidate;
            break;
          }
        }
        if (!matched) throw fail("not_found", `Formatter ${selected} is not active`);
        const formatted = await matched.format({ text });
        const cleaned = formatted.text.trim();
        if (!cleaned || cleaned.length > MAX_OUTPUT) {
          throw fail("invalid_input", "Formatter returned invalid note text");
        }
        savedText = cleaned;
        providerId = selected;
      }
      // O(1) length read keeps saving bounded regardless of session history size.
      const id = `note-${(await ctx.state.len("notes")) + 1}`;
      await ctx.state.append("notes", { id, text: savedText, formatter: providerId });
      return { id, text: savedText, formatter: providerId };
    },
  })
  .provide(view, {
    async show(_, ctx) {
      const options: { value: string; label: Text }[] = [{ value: "raw", label: { key: "raw_option" } }];
      const seen = new Set<string>(["raw"]);
      for (const candidate of ctx.use.formatters) {
        try {
          const info = await candidate.describe(null);
          if (!info.id || seen.has(info.id)) continue;
          seen.add(info.id);
          options.push({ value: info.id, label: info.summary ? `${info.name} — ${info.summary}` : info.name });
        } catch {
          // Ignore broken formatter descriptors so saving raw notes stays usable.
        }
      }
      const blocks: Array<{ place: "panel"; block: any }> = [
        {
          place: "panel",
          block: {
            type: "form",
            title: { key: "form_title" },
            submit: { key: "save_button" },
            call: "notes-workbench@1/save",
            input: {},
            fields: [
              {
                kind: "text",
                name: "text",
                label: { key: "note_label" },
                value: "",
                placeholder: { key: "note_placeholder" },
              },
              {
                kind: "select",
                name: "formatter",
                label: { key: "formatter_label" },
                value: "raw",
                options: options.slice(0, 100),
              },
            ],
          },
        },
      ];
      const total = await ctx.state.len("notes");
      if (total > 0) {
        const recent = (await ctx.state.slice("notes", -MAX_VISIBLE)).toReversed();
        const rows: { name: Text; value: string }[] = [];
        let chars = 0;
        for (const item of recent) {
          if (rows.length > 0 && chars + item.text.length > MAX_VIEW_CHARS) break;
          chars += item.text.length;
          rows.push({
            name: item.formatter ? { key: "row_formatted", values: { provider: item.formatter } } : { key: "row_raw" },
            value: item.text,
          });
        }
        blocks.push({
          place: "panel",
          block: {
            type: "card",
            title: { key: "saved_title", values: { count: total } },
            rows,
          },
        });
      }
      return blocks;
    },
  });
