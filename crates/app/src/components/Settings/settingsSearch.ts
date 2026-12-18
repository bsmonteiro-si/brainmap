import { SETTINGS, SETTINGS_SECTIONS, type SettingEntry } from "./settingsRegistry";

/** Lower case without diacritics, so "cor" finds "Côr" and "Color" finds "color". */
function fold(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

const SECTION_LABELS = new Map(SETTINGS_SECTIONS.map((s) => [s.id, s.label]));

/**
 * 0 = label starts with the query, 1 = label contains it, 2 = every word of
 * the query is in the label, card, section, hint or keywords (so "sticky color"
 * finds Color in the Sticky notes card).
 */
function rank(entry: SettingEntry, q: string): number | null {
  const label = fold(entry.label);
  if (label.startsWith(q)) return 0;
  if (label.includes(q)) return 1;
  const fields = [entry.label, entry.card, SECTION_LABELS.get(entry.section) ?? "", entry.hint ?? "", ...(entry.keywords ?? [])].map(fold);
  const words = q.split(/\s+/);
  if (words.every((w) => fields.some((f) => f.includes(w)))) return 2;
  return null;
}

/**
 * Settings that match `query`, best first. Ties keep registry order, which is
 * the order of the rows on screen. An empty or blank query matches nothing.
 */
export function searchSettings(query: string): SettingEntry[] {
  const q = fold(query.trim());
  if (!q) return [];
  const hits: { entry: SettingEntry; rank: number; index: number }[] = [];
  SETTINGS.forEach((entry, index) => {
    const r = rank(entry, q);
    if (r !== null) hits.push({ entry, rank: r, index });
  });
  hits.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return hits.map((h) => h.entry);
}
