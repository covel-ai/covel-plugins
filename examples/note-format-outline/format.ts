/** Converts each nonblank line into one plain-text bullet without duplicating existing markers. */
export function outlineNote(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `- ${line.replace(/^(?:[-*+•‣◦]|\d+[.)])\s+(?=\S)/u, "")}`)
    .join("\n");
}
