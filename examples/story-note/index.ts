import { z } from "zod";
import { definePlugin } from "#kernel";
import { facts } from "#contracts/facts";

const MAX_NOTE_LENGTH = 400;

const settings = z.object({
  note: z
    .string()
    .default("")
    .refine((value) => value.trim().length <= MAX_NOTE_LENGTH, `Story note must be at most ${MAX_NOTE_LENGTH} characters`)
    .describe("Optional narrator guidance note (up to 400 characters). Leave blank to use the localized default.")
    .meta({ player: true }),
});

/** Minimal sandboxed plugin that supplies a single narrator-facing pacing note via facts@1. */
export default definePlugin({
  id: "covel.story-note",
  settings,
}).provide(facts, {
  async tell(_, ctx) {
    const custom = ctx.settings.note.trim();
    return { "story-note/guidance": custom || ctx.t("default_note") };
  },
  async check() {
    return "";
  },
});
