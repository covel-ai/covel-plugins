/** Trims whitespace on each line and collapses runs of 3+ newlines into paragraph breaks. */
export function cleanNote(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
