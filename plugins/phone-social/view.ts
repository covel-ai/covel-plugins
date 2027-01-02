import type { BlockInput, Text } from "#kernel";
import {
  CONTACT_META,
  MAX_PRIVATE_NOTES,
  TIMING,
  archiveWindowMissed,
  availableActions,
  isArcResolved,
  outcomeKey,
  partLabelAt,
  publicBoardPosts,
  showHarukaClosing,
  unlockedContacts,
  type ActionId,
  type ContactId,
  type EpistemicTag,
  type StorySnapshot,
} from "./story.ts";

export interface ViewInput {
  clock: { part: string; parts: readonly string[]; elapsed: number };
  snap: StorySnapshot;
  presentIds: ReadonlySet<string>;
  allowWait: boolean;
  t: (key: string, values?: Record<string, string | number>) => string;
}

export const tagKey = (tag: EpistemicTag): string => `tag_${tag}`;

function threadRowName(
  t: ViewInput["t"],
  contact: ContactId,
  presentIds: ReadonlySet<string>,
  tag: EpistemicTag,
  period: string,
): Text {
  return {
    key: "dm_row_name",
    values: {
      sender: t(CONTACT_META[contact].nameKey),
      presence: t(presentIds.has(contact) ? "presence_here" : "presence_away"),
      period,
      tag: t(tagKey(tag)),
    },
  };
}

function kahoBodyKey(snap: StorySnapshot): string {
  if (snap.kahoChoice === "pending") return "dm_kaho_body";
  if (snap.kahoChoice === "private") return "dm_kaho_replied_private";
  if (snap.kahoChoice === "private_after_verified") return "dm_kaho_replied_after_verified";
  if (snap.rumorRetracted) return "dm_kaho_retracted";
  if (snap.verificationChoice === "published") return "dm_kaho_refuted_by_ledger";
  return "dm_kaho_published";
}

function akaneBodyKey(snap: StorySnapshot): string {
  if (snap.archiveVerified) {
    if (snap.verificationChoice === "published") return "dm_akane_published";
    if (snap.verificationChoice === "private") return "dm_akane_kept_private";
    return "dm_akane_verified";
  }
  return archiveWindowMissed(snap) ? "dm_akane_missed" : "dm_akane_body";
}

function mioBodyKey(snap: StorySnapshot): string {
  if (snap.mioChoice === "pending") return "dm_mio_body";
  if (snap.mioChoice === "private") return "dm_mio_replied_private";
  return `dm_mio_${snap.mioChoice}`;
}

function choiceMeta(snap: StorySnapshot, action: ActionId, nextPart: string): { label: Text; description: Text } {
  if (action === "wait_next_period") {
    return {
      label: { key: "choice_wait_label", values: { part: nextPart } },
      description: { key: "choice_wait_desc" },
    };
  }
  if (action === "reply_kaho_private" && snap.archiveVerified) {
    return {
      label: { key: "choice_reply_kaho_after_verified_label" },
      description: { key: "choice_reply_kaho_after_verified_desc" },
    };
  }
  return {
    label: { key: `choice_${action}_label` },
    description: { key: `choice_${action}_desc` },
  };
}

export function renderPhoneView({ clock, snap, presentIds, allowWait, t }: ViewInput): BlockInput[] {
  const partOf = (targetElapsed: number) => partLabelAt(clock.parts, clock.part, clock.elapsed, targetElapsed);
  const nextPart = partOf(clock.elapsed + 1);

  // 1. Private Direct Messages card (in-world private to the player and each sender).
  const dmRows: { name: Text; value: Text }[] = [
    {
      name: threadRowName(t, "shiina-kaho", presentIds, "belief", partOf(TIMING.kahoArrives)),
      value: { key: kahoBodyKey(snap) },
    },
  ];

  if (snap.elapsed >= TIMING.akaneArrives) {
    dmRows.push({
      name: threadRowName(t, "toujou-akane", presentIds, "fact", partOf(TIMING.akaneArrives)),
      value: { key: akaneBodyKey(snap) },
    });
  }

  if (snap.elapsed >= TIMING.mioArrives) {
    dmRows.push({
      name: threadRowName(t, "kamishiro-mio", presentIds, "belief", partOf(TIMING.mioArrives)),
      value: { key: mioBodyKey(snap) },
    });
  }

  if (showHarukaClosing(snap)) {
    dmRows.push({
      name: threadRowName(t, "mikoeda-haruka", presentIds, "fact", partOf(Math.min(clock.elapsed, TIMING.harukaDuskCheck))),
      value: { key: outcomeKey(snap) },
    });
  }

  for (const item of snap.privateNotes) {
    dmRows.push({
      name: {
        key: "dm_note_row_name",
        values: {
          contact: t(CONTACT_META[item.to].nameKey),
          presence: t(item.away ? "presence_away" : "presence_here"),
          period: item.part,
        },
      },
      value: {
        key: "dm_note_row_value",
        values: { note: item.note, reply: t(item.replyKey) },
      },
    });
  }

  // 2. Public Haruka Campus Board card (fact / belief / rumor explicitly labeled).
  const boardRows: { name: Text; value: Text }[] = publicBoardPosts(snap).map((post) => ({
    name: { key: "board_row_name", values: { tag: t(tagKey(post.epistemic)), title: t(post.titleKey) } },
    value: { key: post.bodyKey },
  }));

  const archiveWindowKey = snap.archiveVerified
    ? "window_archive_done"
    : snap.elapsed < TIMING.akaneArrives
      ? "window_archive_upcoming"
      : archiveWindowMissed(snap)
        ? "window_archive_missed"
        : "window_archive_open";

  const broadcastWindowKey =
    snap.mioChoice.startsWith("posted_")
      ? `window_broadcast_${snap.mioChoice.slice("posted_".length)}`
      : snap.elapsed > TIMING.duskBroadcastDeadline
        ? "window_broadcast_missed"
        : "window_broadcast_open";

  boardRows.push({
    name: { key: "board_status_label" },
    value: {
      key: "board_status_value",
      values: {
        archive: t(archiveWindowKey),
        broadcast: t(broadcastWindowKey),
        arc: t(isArcResolved(snap) ? "arc_complete" : "arc_active"),
      },
    },
  });

  const blocks: BlockInput[] = [
    { type: "card", title: { key: "dm_card_title", values: { part: clock.part } }, text: { key: "dm_card_subtitle" }, rows: dmRows },
    { type: "card", title: { key: "board_card_title" }, text: { key: "board_card_subtitle" }, rows: boardRows },
  ];

  // 3. Typed choices derived from the exact same checkAction eligibility as phone-social@1/act.
  const actions = availableActions(snap, allowWait);
  if (actions.length) {
    blocks.push({
      type: "choices",
      options: actions.map((action) => {
        const meta = choiceMeta(snap, action, nextPart);
        return {
          label: meta.label,
          description: meta.description,
          call: "phone-social@1/act",
          input: { action, at: clock.elapsed },
        };
      }),
    });
  }

  // 4. Typed form for sending a short private check-in text to any unlocked contact.
  const contacts = unlockedContacts(snap.elapsed);
  if (contacts.length && snap.privateNotes.length < MAX_PRIVATE_NOTES) {
    blocks.push({
      type: "form",
      title: { key: "form_title" },
      submit: { key: "form_submit" },
      call: "phone-social@1/sendNote",
      input: { at: clock.elapsed },
      fields: [
        {
          kind: "select",
          name: "to",
          label: { key: "form_to_label" },
          value: contacts[0]!,
          options: contacts.map((id) => ({
            value: id,
            label: {
              key: "form_contact_option",
              values: { name: t(CONTACT_META[id].nameKey), presence: t(presentIds.has(id) ? "presence_here" : "presence_away") },
            },
          })),
        },
        {
          kind: "text",
          name: "note",
          label: { key: "form_note_label" },
          value: "",
          placeholder: { key: "form_note_placeholder" },
        },
      ],
    });
  }

  return blocks;
}
