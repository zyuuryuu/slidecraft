/**
 * collab-lock.ts — #727 (ADR-0040 D1): THE derivation of the GUI's collaboration edit lock. The collab host is
 * always on while the GUI runs, so "the host is running" (status connected) must NOT lock anything: the GUI
 * edits as if there were no host until an ALLOWED AI client makes its first tool call (the host's aiActive).
 * #774 (裁定 A): "collaborating" is not yet "locked" — the lock is PER TAB (collab-tab-lock.ts docLocked, built on this).
 * App reads only these (one place — the ref-gated handlers and disabled buttons follow).
 */
import type { CollabStatus } from "../ipc/collab-projection";

/** Collaborating = an allowed AI is calling (the 協働 indicator; the host doc's lock lasts until 停止, ADR-0040). */
export function collabEditLocked(s: { status: CollabStatus; aiActive: boolean }): boolean {
  return s.status === "connected" && s.aiActive;
}

