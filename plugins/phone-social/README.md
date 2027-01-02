# Campus Line & Rumor Wall

**English** · [简体中文](README.zh-CN.md)

An optional Haruka Academy extension pairing **private classmate direct messages** with the school's **public Fact-or-Rumor Wall** across the opening day of Sea Breeze Culture Festival preparation.

Absent classmates can text you from across campus even when they are not in your current scene. Decide whether to reply privately, verify a primary Student Council repair requisition before Dusk, retract an unverified post, or publish a verified correction and volunteer call—with reversible consequences for relationships, campus rumor heat, festival readiness, and Literature Club review support.

The plugin runs deterministically inside Covel's zero-network QuickJS sandbox with **no model calls**, **no external network**, and **no fake social service**.

## Set up with Haruka Academy

From Covel, install the package, review its code and declared contracts, and grant consent:

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/phone-social
node cli/pack.ts trust covel.phone-social
```

Select **Haruka Academy: Sea Breeze Festival** (`haruka-academy`), then enable **Customize gameplay & plugins → Extensions → Sea Breeze Line & Rumor Wall** (or run `node cli/play.ts --demo --new --world haruka-academy --with phone-social --language en`).

It works both **with** [NPC Timetables](../schedules/README.md) (`covel.schedules`)—reacting as Mio and other characters enter or leave your room on schedule—and **without** it.

## How it plays

- **Private Direct Messages (`Phone · Direct Messages (Private)`)**:
  - **Morning**: **Kaho Shiina** (Away, Old Club Wing) texts a private *Belief* about a moving dolly outside the annex and asks you to keep Light Music Club off the board.
  - **Lunch through Club Hours (timed window)**: **Akane Toujou** (Away, School Library) texts privately offering a first-hand look at the seven-year-old *Spring Mint* founding charter and Haruka Mikoeda's repair requisition—reply before Dusk or the closed cabinet locks for the day.
  - **After School**: **Mio Kamishiro** texts privately about corridor whispers and asks whether to shrink *Spring Mint* before **Yuma Shiraishi**'s Dusk *Sea Breeze Post* broadcast.
  - **Quick Private Check-In Form**: Send short private notes to unlocked classmates and receive presence-aware replies (`Away` vs `Here`).
- **Public School Board (`Haruka Campus Board (Public)`)**:
  - Clearly distinguishes **First-hand fact**, **Belief**, **Rumor**, **Refuted rumor**, and **Retracted** posts.
  - Publishing a verified repair-ledger correction cools `rumor_heat`, boosts `asakura-rin`, `mikoeda-haruka`, `festival_readiness`, and `club_review`, and unlocks a stronger Dusk broadcast volunteer call.
  - Publishing an unverified rumor raises `rumor_heat` and strains trust, but stays reversible either by **retracting** in-story or via Covel's built-in **Undo**.

## Privacy & epistemic boundaries

- **In-world / fictional privacy**: Private direct messages, private replies, private archive verification details, and custom private notes appear only on the player's private phone card.
- `facts@1/tell`, `facts@1/check`, and `relations@1` export **only** public campus board entries (explicitly labeled Fact, Belief, or Rumor) plus the epistemic/privacy rule. Private phone content never enters general public facts or offscreen actors.
- **Common story log / novel export**: Private actions emit only minimal status notices in `ctx.show` (such as `"You replied privately to Kaho Shiina."` or `"Private text sent to ..."`) without copying private message bodies, archive details, or charter contents into the shared story log.
- **Local save storage**: This is fictional story privacy, not encryption or device secrecy—all plugin state, including private DMs and custom notes, is stored in your local Covel save log (`games.db`) so undo, branching, and reload work deterministically. Do not enter real-world secrets or sensitive personal data into quick private notes.

## Contracts, settings & limitations

- **Uses**: `time@1`, `scene@1`, `activity@1`, `sheet@1`, `values@1`, `relations@1`.
- **Provides**: `phone-social@1` (`act`, `sendNote`), `changes@1`, `facts@1`, `view@1`.
- **Player settings**:
  - `allowWait` (default `true`): shows a **Wait until next period** choice in the phone panel so players can finish the Day 1 arc offline without extra clock plugins; turn it off if you prefer pure narration or [Shift Bell](../../examples/shift-bell/README.md) pacing.
- **Limitations**: Authored specifically as a compact Day 1 Haruka Academy story arc rather than a generic multi-world rumor engine; quick check-in notes are capped at 12 per session; works best on `haruka-academy` (optional sheet and relation updates gracefully no-op if those plugins are disabled).

## License

[MIT](LICENSE)
