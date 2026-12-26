/**
 * collab-tab-lock.ts — #774 (裁定 A): the PER-TAB edit lock. Only a tab whose document is shared with an AI (hostDocId) is
 * locked: the host holds its truth, so nothing local writes it (ADR-0033) until sharing ends (ADR-0047 D5). Every other tab
 * stays editable. A link exists only while the host runs (useCollab releases all of them when it stops or fails).
 */
export const docLocked = (doc: { hostDocId?: string } | undefined): boolean => doc?.hostDocId !== undefined;
