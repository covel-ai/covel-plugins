import { MetadataError } from "../src/github.mjs";

const LOCALE_PATTERN = /^[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-(?:[A-Z]{2}|[0-9]{3}))?$/;

export const isPlainObject = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));
export const text = (value, max = 4000) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

export function normalizeLocale(raw) {
  const tag = text(raw, 30);
  if (!tag || !LOCALE_PATTERN.test(tag)) return null;
  if (tag === "en") return "en-US";
  if (tag === "zh") return "zh-CN";
  return tag;
}

export function parseLocalizedMap(raw, label, required = false, max = 4000) {
  if (raw === undefined) {
    if (required) throw new MetadataError(`Missing ${label}`);
    return {};
  }
  if (!isPlainObject(raw)) throw new MetadataError(`Invalid ${label}`);
  const out = {};
  for (const [key, val] of Object.entries(raw)) {
    const locale = normalizeLocale(key);
    const cleaned = text(val, max);
    if (!locale || !cleaned) throw new MetadataError(`Invalid localized text in ${label}`);
    out[locale] = cleaned;
  }
  if (required && !Object.keys(out).length) throw new MetadataError(`Missing localized text in ${label}`);
  return out;
}
