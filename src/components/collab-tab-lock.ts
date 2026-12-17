/**
 * collab-tab-lock.ts — #774 (裁定 A): the PER-TAB collaboration edit lock. Only a tab that mirrors a host doc (hostDocId)
 * is the deck shared with the AI; any other tab (a file opened, a new deck from the draft) is local and stays editable
 * while collaborating (ADR-0033 holds: nothing local writes a host doc; ADR-0040: the host doc stays locked until 停止).
 * "Collaborating" itself is collab-lock.ts collabEditLocked — kept in its own module (e2e specs stub that one).
 */

/** #774: is THIS tab locked? A host-doc tab while collaborating — and, while the seed is still being loaded, the
 *  active tab (it becomes the seed's host doc when the seed resolves; editing it meanwhile would be lost). */
export function docLocked(
  s: { collaborating: boolean; seedPending: boolean },
  doc: { hostDocId?: string } | undefined,
  isActive: boolean,
): boolean {
  if (!s.collaborating) return false;
  return doc?.hostDocId !== undefined || (s.seedPending && isActive);
}
