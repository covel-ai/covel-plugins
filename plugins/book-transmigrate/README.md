# Chapter Compass

**English** · [简体中文](README.zh-CN.md)

Step into a book and keep track of the plot you change. The compass shows your current chapter, hides spoilers until you ask and keeps the last 12 changes you record.

## Try it

Use a Covel checkout with `import-book` and `narration@1`. Review the plugin and its permissions before granting trust. From the Covel checkout, import a book you have permission to use.

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/book-transmigrate
node cli/pack.ts trust covel.book-transmigrate
node cli/pack.ts import-book ./island.epub --id island --transmigrate
node cli/play.ts --new --world island --demo
```

The importer also reads UTF-8 TXT and Markdown. It keeps short extracts, with 24 chapters by default and up to 60 with `--chapters 60`. Use the same `--packs` and `--games` paths for all commands if you override them.

1. Choose **Reveal original plot** to read the current chapter outline. Hide it again at any time. Visibility is saved per chapter.
2. Choose **Next chapter** to move the compass without generating a scene. Use **Butterfly effect** to record a change such as “I repaired the hull before the storm.”
3. Pick a **Chapter** and choose **Go to chapter**. The default **Locate silently** moves the compass without calling a model. If a narrator is available, choose **Open scene with narration** to generate a passage. This may incur model charges outside demo mode. Undo reverses the jump and passage together.

Jumping changes which chapter the narrator focuses on. It leaves the current scene and quest milestones intact.

## Configure a world

Add `covel.book-transmigrate` to `plugins` and put this object under `settings["covel.book-transmigrate"]` in `world.json`.

```json
{
  "bookTitle": "The Island",
  "chapters": [
    { "id": "pier", "title": "The Pier", "summary": "The ferry sinks.", "keyEvents": ["The storm breaks."] },
    { "id": "beacon", "title": "The Beacon", "summary": "The light goes dark.", "spoiler": "The keeper took the lamp." }
  ]
}
```

Give 1–60 chapters in reading order with unique IDs up to 64 characters. Book and chapter titles take up to 160 characters. Each summary and optional spoiler takes up to 600. Each chapter can have up to five optional key events of 240 characters each. Players can record a change of up to 240 characters.

The player contract `book-transmigrate@1` exposes `peek(null)`, `advance(null)` and `diverge({note})` without model calls. The change form includes `at` to reject submissions from another chapter. The chapter picker uses `jump({id, mode})` with `"silent"` or `"narrate"`. Direct calls to `jump({id})` ask the optional `narration@1/continue` provider for a passage when available. You can also pass `narrate: false` for a silent jump. Chapter selection preserves the clock and inventory.

The only declared dependency is `narration@1`. The QuickJS plugin has no network access. `facts@1/tell` gives the narrator the current original outline and your changes, even when spoilers are hidden on the card. `after@1` clears the scene request after narration. Configured models can see that context, and saves contain the chapter settings.

From the plugin repository, run `COVEL_DIR=/path/to/covel pnpm test:book-transmigrate` to test a 60-chapter import, jumps, undo and restore in QuickJS with the offline model.
