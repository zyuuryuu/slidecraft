/**
 * entry-mask.ts — #1008 (ADR-0047 D2/D3): a document entry as an AI connection holds it. It reads and writes the host's own
 * entry but names itself by the handle, so the real docId reaches no AI; the host gets back to its entry, and to the
 * permission the AI came through, only by the two functions below.
 */
import type { DocEntry } from "./host-core";
import type { Permission } from "./doc-access";

const REAL = new WeakMap<DocEntry, DocEntry>();
/** The host's own entry behind a masked one (itself when it is not masked) — for the GUI's events, memos, changes, metrics. */
export const realEntryOf = (entry: DocEntry): DocEntry => REAL.get(entry) ?? entry;

const PERMISSION = new WeakMap<DocEntry, Permission>();
/** The permission an AI reached the entry through; undefined for the GUI and solo. */
export const permissionOf = (entry: DocEntry): Permission | undefined => PERMISSION.get(entry);

export function mask(entry: DocEntry, handle: string, permission: Permission): DocEntry {
  const view = new Proxy(entry, { get: (t, k) => (k === "docId" ? handle : Reflect.get(t, k)), set: (t, k, v) => Reflect.set(t, k, v) });
  REAL.set(view, entry);
  PERMISSION.set(view, permission);
  return view;
}
