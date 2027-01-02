import { z } from "zod";
import { defineContract, definePlugin, every, fail, view, type Ctx } from "#kernel";
import { activity, requireUnlocked } from "#contracts/activity";
import { changes } from "#contracts/changes";
import { facts } from "#contracts/facts";
import { relations } from "#contracts/relations";
import { scene } from "#contracts/scene";
import { sheet } from "#contracts/sheet";
import { time } from "#contracts/time";
import { readValues, values } from "#contracts/values";
import {
  CONTACT_META,
  MAX_PRIVATE_NOTES,
  TIMING,
  actionIdSchema,
  checkAction,
  contactIdSchema,
  isArcResolved,
  kahoChoiceSchema,
  mioChoiceSchema,
  privateNoteSchema,
  publicBoardPosts,
  resolveAction,
  unlockedContacts,
  verificationChoiceSchema,
  type ActionOutcome,
  type StorySnapshot,
} from "./story.ts";
import { renderPhoneView, tagKey } from "./view.ts";

const phoneSocial = defineContract("phone-social@1", {
  methods: {
    act: {
      input: z.strictObject({ action: actionIdSchema, at: z.int().min(0) }),
      output: z.null(),
      effect: "write",
      callers: ["player"],
    },
    sendNote: {
      input: z.strictObject({ to: contactIdSchema, note: z.string().trim().min(1).max(140), at: z.int().min(0) }),
      output: z.null(),
      effect: "write",
      callers: ["player"],
    },
  },
});

const settings = z.strictObject({
  allowWait: z.boolean().default(true).meta({ player: true }),
});

const uses = {
  time,
  scenes: every(scene),
  locks: every(activity),
  sheets: every(sheet),
  valueProviders: every(values),
  graph: every(relations),
};

const state = {
  kahoChoice: kahoChoiceSchema.default("pending"),
  rumorRetracted: z.boolean().default(false),
  archiveVerified: z.boolean().default(false),
  verificationChoice: verificationChoiceSchema.default("pending"),
  mioChoice: mioChoiceSchema.default("pending"),
  privateNotes: z.array(privateNoteSchema).default([]),
};

type C = Ctx<typeof uses, typeof state, typeof settings>;

async function loadSnapshot(ctx: C) {
  const [clock, kahoChoice, rumorRetracted, archiveVerified, verificationChoice, mioChoice, privateNotes, currentScene] =
    await Promise.all([
      ctx.use.time.now(null),
      ctx.state.get("kahoChoice"),
      ctx.state.get("rumorRetracted"),
      ctx.state.get("archiveVerified"),
      ctx.state.get("verificationChoice"),
      ctx.state.get("mioChoice"),
      ctx.state.get("privateNotes"),
      ctx.use.scenes[0] ? ctx.use.scenes[0].current(null) : Promise.resolve(null),
    ]);
  const presentIds = new Set((currentScene?.present ?? []).map((p) => p.id.toLowerCase()));
  const snap: StorySnapshot = {
    elapsed: clock.elapsed,
    kahoChoice,
    rumorRetracted,
    archiveVerified,
    verificationChoice,
    mioChoice,
    privateNotes,
  };
  return { clock, snap, presentIds };
}

async function applyOutcome(ctx: C, outcome: ActionOutcome) {
  const { patch, deltas, stages, relations: rels, showKey } = outcome;
  if (patch.kahoChoice !== undefined) await ctx.state.set("kahoChoice", patch.kahoChoice);
  if (patch.rumorRetracted !== undefined) await ctx.state.set("rumorRetracted", patch.rumorRetracted);
  if (patch.archiveVerified !== undefined) await ctx.state.set("archiveVerified", patch.archiveVerified);
  if (patch.verificationChoice !== undefined) await ctx.state.set("verificationChoice", patch.verificationChoice);
  if (patch.mioChoice !== undefined) await ctx.state.set("mioChoice", patch.mioChoice);

  if (ctx.use.sheets.length && (deltas.length || stages.length)) {
    const sheets = await Promise.all(ctx.use.sheets.map(async (client) => ({ client, writable: await client.writable(null) })));
    const ownerOf = (id: string) => sheets.find((s) => Object.hasOwn(s.writable, id));
    for (const { id, by } of deltas) {
      const owner = ownerOf(id);
      const def = owner?.writable[id];
      if (owner && def?.kind === "number" && by !== 0 && (!def.forward || by > 0)) await owner.client.change({ id, by });
    }
    if (stages.length) {
      const current = await readValues(ctx.use.valueProviders);
      for (const { id, step } of stages) {
        const owner = ownerOf(id);
        const def = owner?.writable[id];
        const nowStage = current.get(id);
        if (!owner || def?.kind !== "stage" || step === 0 || typeof nowStage !== "string") continue;
        const idx = def.stages.indexOf(nowStage);
        if (idx < 0) continue;
        const nextIdx = Math.min(def.stages.length - 1, Math.max(0, idx + step));
        if (nextIdx !== idx && !(def.forward && nextIdx < idx)) await owner.client.move({ id, to: def.stages[nextIdx]! });
      }
    }
  }

  const graph = ctx.use.graph[0];
  if (graph) {
    for (const rel of rels) {
      await graph.set({
        from: rel.from,
        to: rel.to,
        label: ctx.t(rel.labelKey),
        attitude: rel.attitude,
        mutual: true,
        note: ctx.t(rel.noteKey),
      });
    }
  }

  await ctx.show({ type: "text", text: { key: showKey } });
}

export default definePlugin({ id: "covel.phone-social", uses, settings, state })
  .provide(phoneSocial, {
    async act({ action, at }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const { clock, snap } = await loadSnapshot(ctx);
      if (at !== clock.elapsed) throw fail("conflict", ctx.t("err_stale"));
      const eligible = checkAction(snap, action, ctx.settings.allowWait);
      if (!eligible.ok) throw fail(eligible.code, ctx.t(eligible.key));
      if (action === "wait_next_period") {
        await ctx.use.time.skip({ parts: 1 });
        return null;
      }
      await applyOutcome(ctx, resolveAction(snap, action));
      return null;
    },

    async sendNote({ to, note, at }, ctx) {
      await requireUnlocked(ctx.use.locks);
      const { clock, snap, presentIds } = await loadSnapshot(ctx);
      if (at !== clock.elapsed) throw fail("conflict", ctx.t("err_stale"));
      if (!unlockedContacts(snap.elapsed).includes(to)) throw fail("not_allowed", ctx.t("err_contact_locked"));
      if (snap.privateNotes.length >= MAX_PRIVATE_NOTES) throw fail("not_allowed", ctx.t("err_inbox_full"));

      const away = !presentIds.has(to);
      const meta = CONTACT_META[to];
      await ctx.state.set("privateNotes", [
        ...snap.privateNotes,
        { to, note, elapsed: clock.elapsed, part: clock.part, away, replyKey: away ? meta.replyAwayKey : meta.replyHereKey },
      ]);
      // Common log only records that a private message was sent, never its body.
      await ctx.show({ type: "text", text: { key: "show_private_note_sent", values: { name: ctx.t(meta.nameKey) } } });
      return null;
    },
  })
  .provide(changes, {
    async changed({ id, before, now }, ctx) {
      if (id !== "elapsed" || typeof before !== "number" || typeof now !== "number" || now <= before) return null;
      const { snap } = await loadSnapshot(ctx);
      const priorResolved = isArcResolved({ ...snap, elapsed: before });
      if (before < TIMING.akaneArrives && now >= TIMING.akaneArrives) {
        await ctx.show({ type: "text", text: { key: "notice_new_dm", values: { sender: ctx.t(CONTACT_META["toujou-akane"].nameKey) } } });
      }
      if (before < TIMING.mioArrives && now >= TIMING.mioArrives) {
        await ctx.show({ type: "text", text: { key: "notice_new_dm", values: { sender: ctx.t(CONTACT_META["kamishiro-mio"].nameKey) } } });
      }
      if (before <= TIMING.akaneDeadline && now > TIMING.akaneDeadline && !snap.archiveVerified) {
        await ctx.show({ type: "text", text: { key: "notice_archive_closed" } });
      }
      if (before < TIMING.harukaDuskCheck && now >= TIMING.harukaDuskCheck && !priorResolved) {
        await ctx.show({ type: "text", text: { key: "notice_new_dm", values: { sender: ctx.t(CONTACT_META["mikoeda-haruka"].nameKey) } } });
      }
      return null;
    },
  })
  .provide(facts, {
    async tell(_, ctx) {
      // Export ONLY public campus board items and epistemic/privacy rules; never private DM content.
      const { snap } = await loadSnapshot(ctx);
      const records: Record<string, string> = { "phone-social/privacy": ctx.t("fact_privacy_rule") };
      for (const post of publicBoardPosts(snap)) {
        records[`phone-social/board/${post.id}`] = ctx.t("fact_board_entry", {
          tag: ctx.t(tagKey(post.epistemic)),
          text: ctx.t(post.factKey),
        });
      }
      return records;
    },
    async check(_, ctx) {
      const { snap } = await loadSnapshot(ctx);
      const current = publicBoardPosts(snap)
        .map((post) => ctx.t("check_board_line", { tag: ctx.t(tagKey(post.epistemic)), text: ctx.t(post.factKey) }))
        .join("\n");
      return { rules: ctx.t("check_rules"), current };
    },
  })
  .provide(view, {
    async show(_, ctx) {
      const { clock, snap, presentIds } = await loadSnapshot(ctx);
      return renderPhoneView({ clock, snap, presentIds, allowWait: ctx.settings.allowWait, t: ctx.t }).map((block) => ({
        place: "panel" as const,
        block,
      }));
    },
  });
