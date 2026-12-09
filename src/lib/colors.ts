/** Deterministic fallback accent for anything that hasn't been given a color
 *  of its own — the same hash, and the same six colors, wherever it's used,
 *  so an un-colored category and an un-colored sub-assignment (and the PDF
 *  report's fallback for either) all agree on what color something gets. */
export const DEFAULT_ACCENTS = ["#2383e2", "#d9730d", "#448361", "#6940a5", "#c14c8a", "#0f7b6c"];

export function accentFor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return DEFAULT_ACCENTS[hash % DEFAULT_ACCENTS.length];
}
