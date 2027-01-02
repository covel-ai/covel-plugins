import { z } from "zod";

export const CONTACT_IDS = [
  "shiina-kaho",
  "asakura-rin",
  "kamishiro-mio",
  "toujou-akane",
  "mikoeda-haruka",
  "shiraishi-yuma",
] as const;

export const contactIdSchema = z.enum(CONTACT_IDS);
export type ContactId = z.infer<typeof contactIdSchema>;

export const ACTION_IDS = [
  "reply_kaho_private",
  "publish_kaho_rumor",
  "retract_rumor",
  "verify_akane_ledger",
  "publish_verified_fact",
  "share_charter_private",
  "reply_mio_private",
  "post_volunteer_call",
  "wait_next_period",
] as const;

export const actionIdSchema = z.enum(ACTION_IDS);
export type ActionId = z.infer<typeof actionIdSchema>;

export const kahoChoiceSchema = z.enum(["pending", "private", "private_after_verified", "published"]);
export const verificationChoiceSchema = z.enum(["pending", "published", "private"]);
export const mioChoiceSchema = z.enum(["pending", "private", "posted_strong", "posted_cautious", "posted_late"]);

export type KahoChoice = z.infer<typeof kahoChoiceSchema>;
export type VerificationChoice = z.infer<typeof verificationChoiceSchema>;
export type MioChoice = z.infer<typeof mioChoiceSchema>;
export type EpistemicTag = "fact" | "belief" | "rumor" | "refuted" | "retracted";

export const privateNoteSchema = z.strictObject({
  to: contactIdSchema,
  note: z.string().trim().min(1).max(140),
  elapsed: z.int().min(0),
  part: z.string().min(1),
  away: z.boolean(),
  replyKey: z.string().min(1),
});
export type PrivateNote = z.infer<typeof privateNoteSchema>;

export interface StorySnapshot {
  elapsed: number;
  kahoChoice: KahoChoice;
  rumorRetracted: boolean;
  archiveVerified: boolean;
  verificationChoice: VerificationChoice;
  mioChoice: MioChoice;
  privateNotes: readonly PrivateNote[];
}

export const TIMING = {
  kahoArrives: 0,
  akaneArrives: 1,
  akaneDeadline: 3, // Open through 4th elapsed slot (Club Hours on default clock); closes at elapsed >= 4.
  mioArrives: 2,
  duskBroadcastDeadline: 4, // Open through elapsed 4 (Dusk on default clock); missed at elapsed >= 5.
  harukaDuskCheck: 4,
} as const;

export const MAX_PRIVATE_NOTES = 12;

export const CONTACT_META: Record<ContactId, { nameKey: string; unlockAt: number; replyAwayKey: string; replyHereKey: string }> = {
  "shiina-kaho": { nameKey: "contact_kaho", unlockAt: 0, replyAwayKey: "note_reply_kaho_away", replyHereKey: "note_reply_kaho_here" },
  "asakura-rin": { nameKey: "contact_rin", unlockAt: 0, replyAwayKey: "note_reply_rin_away", replyHereKey: "note_reply_rin_here" },
  "kamishiro-mio": { nameKey: "contact_mio", unlockAt: 0, replyAwayKey: "note_reply_mio_away", replyHereKey: "note_reply_mio_here" },
  "toujou-akane": { nameKey: "contact_akane", unlockAt: TIMING.akaneArrives, replyAwayKey: "note_reply_akane_away", replyHereKey: "note_reply_akane_here" },
  "mikoeda-haruka": { nameKey: "contact_haruka", unlockAt: TIMING.mioArrives, replyAwayKey: "note_reply_haruka_away", replyHereKey: "note_reply_haruka_here" },
  "shiraishi-yuma": { nameKey: "contact_yuma", unlockAt: TIMING.mioArrives, replyAwayKey: "note_reply_yuma_away", replyHereKey: "note_reply_yuma_here" },
};

export function unlockedContacts(elapsed: number): ContactId[] {
  return CONTACT_IDS.filter((id) => elapsed >= CONTACT_META[id].unlockAt);
}

export function archiveWindowMissed(snap: StorySnapshot): boolean {
  return !snap.archiveVerified && snap.elapsed > TIMING.akaneDeadline;
}

export function isArcResolved(snap: StorySnapshot): boolean {
  const kahoDone = snap.kahoChoice !== "pending";
  const archiveDone = snap.verificationChoice !== "pending" || archiveWindowMissed(snap);
  const mioDone = snap.mioChoice !== "pending";
  return kahoDone && archiveDone && mioDone;
}

export function showHarukaClosing(snap: StorySnapshot): boolean {
  return snap.elapsed >= TIMING.harukaDuskCheck || isArcResolved(snap);
}

export function outcomeKey(snap: StorySnapshot): string {
  if (snap.verificationChoice === "published" && snap.mioChoice === "posted_strong") return "outcome_verified_supported";
  if (snap.verificationChoice === "published") return "outcome_verified_calm";
  if (snap.kahoChoice === "published" && !snap.rumorRetracted) return "outcome_rumor_heated";
  if (snap.verificationChoice === "private") return "outcome_quiet_private";
  if (archiveWindowMissed(snap)) return "outcome_missed_window";
  return "outcome_in_progress";
}

export type Eligibility =
  | { ok: true }
  | { ok: false; code: "conflict" | "not_allowed"; key: string };

const ALLOW: Eligibility = { ok: true };
const deny = (code: "conflict" | "not_allowed", key: string): Eligibility => ({ ok: false, code, key });

// Single source of truth shared by view@1/show choices and phone-social@1/act handler.
export function checkAction(snap: StorySnapshot, action: ActionId, allowWait: boolean): Eligibility {
  switch (action) {
    case "wait_next_period":
      return allowWait ? ALLOW : deny("not_allowed", "err_wait_disabled");
    case "reply_kaho_private":
      return snap.kahoChoice === "pending" ? ALLOW : deny("conflict", "err_already_done");
    case "publish_kaho_rumor":
      if (snap.kahoChoice !== "pending") return deny("conflict", "err_already_done");
      // Once the repair ledger has been verified first-hand, posting the debunked dolly rumor is contradictory.
      if (snap.archiveVerified) return deny("conflict", "err_already_verified");
      return ALLOW;
    case "retract_rumor":
      if (snap.kahoChoice !== "published") return deny("not_allowed", "err_not_available");
      if (snap.rumorRetracted || snap.verificationChoice === "published") return deny("conflict", "err_already_done");
      return ALLOW;
    case "verify_akane_ledger":
      if (snap.archiveVerified) return deny("conflict", "err_already_done");
      if (snap.elapsed < TIMING.akaneArrives) return deny("not_allowed", "err_not_available");
      if (snap.elapsed > TIMING.akaneDeadline) return deny("not_allowed", "err_window_closed");
      return ALLOW;
    case "publish_verified_fact":
    case "share_charter_private":
      if (!snap.archiveVerified) return deny("not_allowed", "err_not_available");
      if (snap.verificationChoice !== "pending") return deny("conflict", "err_already_done");
      return ALLOW;
    case "reply_mio_private":
    case "post_volunteer_call":
      if (snap.elapsed < TIMING.mioArrives) return deny("not_allowed", "err_not_available");
      if (snap.mioChoice !== "pending") return deny("conflict", "err_already_done");
      return ALLOW;
  }
}

export function availableActions(snap: StorySnapshot, allowWait: boolean): ActionId[] {
  return ACTION_IDS.filter((action) => checkAction(snap, action, allowWait).ok);
}

export interface StatePatch {
  kahoChoice?: KahoChoice;
  rumorRetracted?: boolean;
  archiveVerified?: boolean;
  verificationChoice?: VerificationChoice;
  mioChoice?: MioChoice;
}

export interface RelationUpdate {
  from: string;
  to: string;
  labelKey: string;
  attitude: "ally" | "friendly" | "neutral" | "tense" | "hostile";
  noteKey: string;
}

export interface ActionOutcome {
  patch: StatePatch;
  deltas: readonly { id: string; by: number }[];
  stages: readonly { id: string; step: number }[];
  relations: readonly RelationUpdate[];
  showKey: string;
}

export function resolveAction(snap: StorySnapshot, action: Exclude<ActionId, "wait_next_period">): ActionOutcome {
  switch (action) {
    case "reply_kaho_private":
      return {
        patch: { kahoChoice: snap.archiveVerified ? "private_after_verified" : "private" },
        deltas: [{ id: "shiina-kaho", by: 4 }],
        stages: [],
        relations: [],
        showKey: "show_kaho_private",
      };
    case "publish_kaho_rumor":
      return {
        patch: { kahoChoice: "published" },
        deltas: [{ id: "shiina-kaho", by: -4 }, { id: "asakura-rin", by: -4 }, { id: "mikoeda-haruka", by: -3 }],
        stages: [{ id: "rumor_heat", step: 1 }],
        relations: [{ from: "student-council", to: "literature-club", labelKey: "rel_rumor_label", attitude: "tense", noteKey: "rel_rumor_note" }],
        showKey: "show_kaho_published",
      };
    case "retract_rumor":
      return {
        patch: { rumorRetracted: true },
        deltas: [{ id: "shiina-kaho", by: 2 }, { id: "asakura-rin", by: 2 }, { id: "mikoeda-haruka", by: 1 }],
        stages: [{ id: "rumor_heat", step: -1 }],
        relations: [{ from: "student-council", to: "literature-club", labelKey: "rel_retracted_label", attitude: "neutral", noteKey: "rel_retracted_note" }],
        showKey: "show_rumor_retracted",
      };
    case "verify_akane_ledger":
      return {
        patch: { archiveVerified: true },
        deltas: [{ id: "toujou-akane", by: 5 }, { id: "mikoeda-haruka", by: 3 }],
        stages: [],
        relations: [],
        showKey: "show_akane_verified",
      };
    case "publish_verified_fact": {
      const relations: RelationUpdate[] = [
        { from: "newspaper-club", to: "literature-club", labelKey: "rel_verified_label", attitude: "friendly", noteKey: "rel_verified_note" },
      ];
      // Clear lingering council-vs-club rumor friction if an unverified dolly post was still up.
      if (snap.kahoChoice === "published" && !snap.rumorRetracted) {
        relations.push({
          from: "student-council", to: "literature-club", labelKey: "rel_cleared_label", attitude: "neutral", noteKey: "rel_cleared_note",
        });
      }
      return {
        patch: { verificationChoice: "published" },
        deltas: [{ id: "asakura-rin", by: 6 }, { id: "mikoeda-haruka", by: 5 }, { id: "festival_readiness", by: 8 }],
        stages: [{ id: "rumor_heat", step: -2 }, { id: "club_review", step: 1 }],
        relations,
        showKey: "show_verified_published",
      };
    }
    case "share_charter_private":
      return {
        patch: { verificationChoice: "private" },
        deltas: [{ id: "kamishiro-mio", by: 6 }, { id: "toujou-akane", by: 4 }],
        stages: [],
        relations: [],
        showKey: "show_charter_private",
      };
    case "reply_mio_private":
      return {
        patch: { mioChoice: "private" },
        deltas: [{ id: "kamishiro-mio", by: 5 }],
        stages: [],
        relations: [],
        showKey: "show_mio_private",
      };
    case "post_volunteer_call": {
      if (snap.elapsed > TIMING.duskBroadcastDeadline) {
        return {
          patch: { mioChoice: "posted_late" },
          deltas: [{ id: "kamishiro-mio", by: 3 }, { id: "festival_readiness", by: 3 }],
          stages: [],
          relations: [],
          showKey: "show_volunteer_late",
        };
      }
      if (snap.verificationChoice === "published") {
        return {
          patch: { mioChoice: "posted_strong" },
          deltas: [{ id: "kamishiro-mio", by: 6 }, { id: "shiraishi-yuma", by: 4 }, { id: "festival_readiness", by: 10 }],
          stages: [{ id: "club_review", step: 1 }],
          relations: [{ from: "student-council", to: "literature-club", labelKey: "rel_supported_label", attitude: "friendly", noteKey: "rel_supported_note" }],
          showKey: "show_volunteer_strong",
        };
      }
      return {
        patch: { mioChoice: "posted_cautious" },
        deltas: [{ id: "kamishiro-mio", by: 4 }, { id: "shiraishi-yuma", by: 2 }, { id: "festival_readiness", by: 4 }],
        stages: [],
        relations: [],
        showKey: "show_volunteer_cautious",
      };
    }
  }
}

export interface BoardPost {
  id: string;
  epistemic: EpistemicTag;
  titleKey: string;
  bodyKey: string;
  factKey: string;
}

export function publicBoardPosts(snap: StorySnapshot): BoardPost[] {
  const verified = snap.verificationChoice === "published";
  const posts: BoardPost[] = [
    { id: "council-notice", epistemic: "fact", titleKey: "board_council_title", bodyKey: "board_council_body", factKey: "fact_board_council" },
    { id: "club-belief", epistemic: "belief", titleKey: "board_belief_title", bodyKey: "board_belief_body", factKey: "fact_board_belief" },
    {
      id: "merger-rumor",
      epistemic: verified ? "refuted" : "rumor",
      titleKey: "board_merger_title",
      bodyKey: verified ? "board_merger_refuted" : "board_merger_body",
      factKey: verified ? "fact_board_merger_refuted" : "fact_board_merger_rumor",
    },
  ];

  if (snap.kahoChoice === "published") {
    // An unverified dolly post is superseded as refuted once the verified repair ledger is published.
    const epistemic: EpistemicTag = snap.rumorRetracted ? "retracted" : verified ? "refuted" : "rumor";
    const suffix = snap.rumorRetracted ? "retracted" : verified ? "refuted" : "body";
    const factSuffix = snap.rumorRetracted ? "retracted" : verified ? "refuted" : "rumor";
    posts.push({
      id: "dolly-rumor",
      epistemic,
      titleKey: "board_dolly_title",
      bodyKey: `board_dolly_${suffix}`,
      factKey: `fact_board_dolly_${factSuffix}`,
    });
  }

  if (verified) {
    posts.push({
      id: "verified-ledger",
      epistemic: "fact",
      titleKey: "board_verified_title",
      bodyKey: "board_verified_body",
      factKey: "fact_board_verified_ledger",
    });
  }

  if (snap.mioChoice === "posted_strong" || snap.mioChoice === "posted_cautious" || snap.mioChoice === "posted_late") {
    const suffix = snap.mioChoice.slice("posted_".length);
    posts.push({
      id: "volunteer-call",
      epistemic: "fact",
      titleKey: "board_volunteer_title",
      bodyKey: `board_volunteer_${suffix}`,
      factKey: `fact_board_volunteer_${suffix}`,
    });
  }

  return posts;
}

// Compute the clock part label for any elapsed step relative to the live clock part (honoring custom clock.start).
export function partLabelAt(
  parts: readonly string[],
  currentPart: string,
  currentElapsed: number,
  targetElapsed: number,
): string {
  if (!parts.length) return String(targetElapsed);
  const currentIndex = parts.indexOf(currentPart);
  const base = currentIndex >= 0 ? currentIndex : currentElapsed % parts.length;
  const idx = (((base + (targetElapsed - currentElapsed)) % parts.length) + parts.length) % parts.length;
  return parts[idx] ?? currentPart;
}
