import { z } from "zod";
import { defineContract, definePlugin, fail } from "#kernel";
import { outlineNote } from "./format.ts";

const MAX_INPUT = 4000;
const MAX_OUTPUT = 8000;

export const noteFormat = defineContract("note-format@1", {
  methods: {
    describe: {
      description: "Describe this note formatter for discovery by workbench plugins.",
      input: z.null(),
      output: z.object({ id: z.string(), name: z.string(), summary: z.string() }),
      effect: "read",
      callers: ["plugin"],
    },
    format: {
      description: "Format plain note text as a bullet list.",
      input: z.object({ text: z.string() }),
      output: z.object({ text: z.string() }),
      effect: "read",
      callers: ["plugin"],
    },
  },
});

export default definePlugin({ id: "covel.note-format-outline" }).provide(noteFormat, {
  async describe(_, ctx) {
    return {
      id: "covel.note-format-outline",
      name: ctx.t("name"),
      summary: ctx.t("summary"),
    };
  },
  async format({ text }) {
    if (text.length > MAX_INPUT) throw fail("invalid_input", "Note exceeds maximum length");
    const formatted = outlineNote(text);
    if (!formatted) throw fail("invalid_input", "Note text must not be blank");
    if (formatted.length > MAX_OUTPUT) throw fail("invalid_input", "Formatted note exceeds maximum length");
    return { text: formatted };
  },
});
