/**
 * useTabAi.ts — #1011 (ADR-0047 D3): for each tab, which AI touched its document last, and whether that happened while
 * the human was looking at another tab. Fed by the host's document list (useCollab.docAi); `mark` changes with every
 * AI change, so "seen" is simply the mark the tab had while it was in front.
 */
import { useMemo, useState } from "react";
import type { LastAi } from "../mcp/host-changes";
import { actorNames } from "./ai-hub-view";

export interface TabAi {
  /** The AI's name as shown (numbered when several sessions of one app are around); undefined = not known. */
  name: string | undefined;
  /** An AI changed it while another tab was in front. */
  unseen: boolean;
}

export type DocAi = Readonly<Record<string, LastAi>>;

export function useTabAi(docs: ReadonlyArray<{ id: string; hostDocId?: string }>, activeId: string, docAi: DocAi): ReadonlyMap<string, TabAi> {
  const [seen, setSeen] = useState<Readonly<Record<string, string>>>({});
  const front = docs.find((d) => d.id === activeId)?.hostDocId;
  const mark = front === undefined ? undefined : docAi[front]?.mark;
  // "Adjust state on a prop change" (during render): what is in front is seen.
  if (front !== undefined && mark !== undefined && seen[front] !== mark) setSeen({ ...seen, [front]: mark });

  return useMemo(() => {
    const nameOf = actorNames(Object.values(docAi).flatMap((a) => (a.by ? [a.by] : [])));
    const map = new Map<string, TabAi>();
    for (const d of docs) {
      const last = d.hostDocId === undefined ? undefined : docAi[d.hostDocId];
      if (last && d.hostDocId) map.set(d.id, { name: last.by && nameOf(last.by), unseen: d.id !== activeId && seen[d.hostDocId] !== last.mark });
    }
    return map;
  }, [docs, activeId, docAi, seen]);
}
