# NPC Timetables

**English** · [简体中文](README.zh-CN.md)

Mio spends the morning in class, reads in the library at lunch and rehearses in the literature clubroom after school. If you are still talking when the lunch bell rings, she has one period to say goodbye.

The CLI and web panel show each character's current assignment and next scheduled stop. The plugin runs offline in QuickJS and makes no model calls.

## Set up a world

From Covel, install the package, review its code and grant consent.

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/schedules
node cli/pack.ts trust covel.schedules
```

Enable `official.time`, `covel.schedules` and `official.scene`. List the timetable before the scene so the first scene description includes any arrivals. In an English copy of `haruka-academy`, add this object as `settings["covel.schedules"]` in `world.json`.

```json
{
  "entries": [
    {
      "person": "Mio Kamishiro",
      "slots": [
        { "part": "Morning", "days": [1, 2, 3, 4, 5], "place": "Class 2-B", "activity": "Class" },
        { "part": "Lunch", "place": "School Library", "activity": "Reading" },
        { "part": "After School", "place": "Literature Clubroom", "activity": "Rehearsal" }
      ]
    }
  ]
}
```

Use the world's own clock or travel controls to try it. Stay in class through lunch to see the farewell cue, then visit the clubroom after school to meet Mio again.

## Schedule rules

- Give each character one entry, up to 12 characters with 1–64 slots each. Use a unique cast ID or display name for `person` and an exact scene ID or display name for `place`. For multilingual worlds, prefer stable IDs and localize the entries file to match each language's clock labels and activities.
- Match `part` exactly. The first matching slot wins. Omit `days` for every day, or pick days 1–7 in a repeating week. Day 1 is the game's starting day, Monday in this example. Calendar month boundaries do not reset the cycle.
- A character with no matching slot is off duty. Only listed characters follow the timetable. The default `stayWhileEngaged: true` treats anyone present with the player as engaged. Set it to `false` on an entry for immediate departures.
- A goodbye lasts until the next clock change. Changing places or crossing midnight reconciles the cast immediately, even after a long skip. Existing absence restrictions still apply. The card shows plans, so an unavailable character can appear on the timetable without joining the scene.

## Contracts and saves

The plugin calls `time@1/now`, `scene@1/current` and `scene@1/cast`. It listens for `elapsed` and `place` through `changes@1`, supplies scene-relevant cues through `facts@1` and draws a read-only `view@1` card. It stays idle without entries, a clock or a current location. There are no player settings.

Re-enabling refreshes the card immediately. The next `facts@1/tell`, clock change or move syncs the cast directly to the current time. Skipped periods never replay. Undo and restore preserve pending goodbyes.
