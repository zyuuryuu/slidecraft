/**
 * collab-sharing.ts — ADR-0047 D2/D5: putting ONE document on the collab host and taking it back, without React. It goes up
 * as exact .scft bytes (no lossy Markdown round-trip); ending asks the host for the final content and removes it there in one
 * step, so the tab keeps every change an AI made up to that moment.
 */
import { bundleProject, openProject } from "../engine/project-io";
import type { SharingView } from "../mcp/host-sharing";
import { bytesToBase64 } from "./collab-seed";
import type { SharedContent } from "./useDocumentStore";

type CallTool = <T = unknown>(name: string, args?: Record<string, unknown>) => Promise<T>;

export async function readShared(dataBase64: string): Promise<SharedContent> {
  const { deck, template, meta } = await openProject(Uint8Array.from(atob(dataBase64), (c) => c.charCodeAt(0)));
  return { deck, template, templateName: meta.templateName ?? "" };
}

/** Put a document on the host; returns its docId there. Nobody can reach it until a permission is given. */
export async function putOnHost(callTool: CallTool, doc: SharedContent): Promise<string> {
  const bytes = await bundleProject(doc.deck, doc.template, { templateName: doc.templateName, savedAt: new Date().toISOString() });
  const r = await callTool<{ docId?: string; error?: string }>("open_project", { dataBase64: bytesToBase64(bytes) });
  if (!r?.docId) throw new Error(r?.error ?? "open_project returned no docId");
  return r.docId;
}

/** Take a document off the host; returns its final content. `ifUnused`: null when someone can use it (again). */
export async function takeBack(callTool: CallTool, docId: string, ifUnused = false): Promise<SharedContent | null> {
  const r = await callTool<{ ok?: boolean; reason?: string; dataBase64?: string; error?: string }>("end_document_sharing", { docId, ...(ifUnused ? { ifUnused } : {}) });
  if (ifUnused && r?.reason === "in-use") return null;
  if (!r?.dataBase64) throw new Error(r?.error ?? "end_document_sharing returned no content");
  return readShared(r.dataBase64);
}

/** The documents to take back by themselves: an AI could use them, and now nobody can (every permission ended, no share
 *  code or answer left to pick up). One that was never given to anybody yet is not among them. */
export function unusedDocs(wasUsed: Set<string>, view: SharingView): string[] {
  const free: string[] = [];
  for (const d of view.documents) {
    if (d.permissions.length > 0 || d.reserved > 0) wasUsed.add(d.docId);
    else if (wasUsed.has(d.docId)) free.push(d.docId);
  }
  return free;
}
