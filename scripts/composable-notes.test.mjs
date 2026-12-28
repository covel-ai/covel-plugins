import assert from "node:assert/strict";
import test from "node:test";
import { cleanNote } from "../examples/note-format-clean/format.ts";
import { outlineNote } from "../examples/note-format-outline/format.ts";

test("cleanNote trims lines, normalizes CRLF, and collapses extra blank lines", () => {
  assert.equal(
    cleanNote("  First line  \r\n\r\n\r\n  Second line  \n   Third line  "),
    "First line\n\nSecond line\nThird line",
  );
  assert.equal(cleanNote("   \r\n  \n\t "), "");
});

test("outlineNote converts nonblank lines to deduplicated bullets", () => {
  assert.equal(
    outlineNote("  - Alpha\r\n\n  2. Beta \n* Gamma\n  Delta  "),
    "- Alpha\n- Beta\n- Gamma\n- Delta",
  );
  assert.equal(outlineNote("  \n\t\n "), "");
});
