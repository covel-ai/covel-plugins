import { z } from "zod";
import { definePlugin, every, view, type Text } from "#kernel";
import { after } from "#contracts/after";
import { agent, clipText, MAX_CONTEXT, MAX_INPUT } from "#contracts/agent";

const MAX_GOAL = 400;
const MAX_CHOICES = 8;
const MAX_CHOICE_LEN = 80;

const settings = z.object({
  goal: z
    .string()
    .default("")
    .describe("Optional recommendation focus. Leave blank to follow the latest scene and player intent.")
    .meta({ player: true }),
});

const recommendationSchema = z.object({
  choice: z.string(),
  reason: z.string(),
  candidates: z.array(z.string()),
});

function labelOf(text: Text): string {
  const raw = typeof text === "string" ? text : text.key;
  return raw.replace(/\s+/g, " ").trim();
}

/**
 * Advisory choice ranker demonstrating agent@1/judge + after@1 + view@1 inside the sandbox.
 * Never chooses or submits a player action on its own.
 */
export default definePlugin({
  id: "covel.jev-choice-demo",
  settings,
  uses: { agents: every(agent), views: every(view) },
  state: { recommendation: recommendationSchema.nullable().default(null) },
})
  .provide(after, {
    async after({ before, news, story }, ctx) {
      const judge = ctx.use.agents[0];
      if (!judge) {
        await ctx.state.set("recommendation", null);
        return null;
      }
      const seen = (await Promise.all(ctx.use.views.map((v) => v.show(null)))).flat();
      const labels: string[] = [];
      const unique = new Set<string>();
      for (const item of seen) {
        if (item.place !== "ideas" || item.block.type !== "choices") continue;
        for (const option of item.block.options) {
          const text = clipText(labelOf(option.label), MAX_CHOICE_LEN);
          if (!text || unique.has(text)) continue;
          unique.add(text);
          labels.push(text);
          if (labels.length >= MAX_CHOICES) break;
        }
        if (labels.length >= MAX_CHOICES) break;
      }
      if (labels.length < 2) {
        await ctx.state.set("recommendation", null);
        return null;
      }
      const goal = clipText(ctx.settings.goal.trim(), MAX_GOAL);
      const role = goal ? ctx.t("role_with_goal", { goal }) : ctx.t("role_default");
      const context = clipText([before, story].filter(Boolean).join("\n\n"), MAX_CONTEXT);
      const input = news.startsWith("[player]") ? clipText(news.slice("[player]".length).trim(), MAX_INPUT) : undefined;
      try {
        const [verdict] = await judge.judge({
          role,
          evidence: { context, ...(input ? { input } : {}) },
          questions: [{ id: "pick", question: ctx.t("question"), choices: labels }],
          purpose: "judge",
        });
        if (!verdict?.choice || !labels.includes(verdict.choice)) {
          await ctx.state.set("recommendation", null);
          return null;
        }
        await ctx.state.set("recommendation", {
          choice: verdict.choice,
          reason: verdict.reason.trim(),
          candidates: labels,
        });
      } catch (error) {
        if (ctx.signal.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
        await ctx.state.set("recommendation", null);
      }
      return null;
    },
  })
  .provide(view, {
    async show(_, ctx) {
      const rec = await ctx.state.get("recommendation");
      if (!rec) return [];
      return [
        {
          place: "panel" as const,
          block: {
            type: "card" as const,
            title: { key: "card_title" },
            text: rec.reason || { key: "no_reason" },
            rows: [
              { name: { key: "recommended_label" }, value: rec.choice },
              { name: { key: "candidates_label" }, value: String(rec.candidates.length) },
            ],
          },
        },
      ];
    },
  });
