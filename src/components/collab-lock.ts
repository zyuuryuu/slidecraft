/**
 * collab-lock.ts — #727 (ADR-0040 D1): THE derivation of the GUI's collaboration edit lock. The collab host is
 * always on while the GUI runs, so "the host is running" (status connected) must NOT lock anything: the GUI
 * edits as if there were no host until an ALLOWED AI client makes its first tool call (the host's aiActive).
 * #774 (裁定 A): the lock is PER TAB — only a tab that mirrors a host doc (hostDocId) is the deck shared with the AI;
 * any other tab (a file opened, a new deck from the draft) is local and stays editable (ADR-0033 holds: nothing
 * local writes a host doc). App reads only these two (one place — the ref-gated handlers and disabled buttons follow).
 */
import type { CollabStatus } from "../ipc/collab-projection";

/** Collaborating = an allowed AI is calling (the 協働 indicator; the host doc's lock lasts until 停止, ADR-0040). */
export function collabEditLocked(s: { status: CollabStatus; aiActive: boolean }): boolean {
  return s.status === "connected" && s.aiActive;
}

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
