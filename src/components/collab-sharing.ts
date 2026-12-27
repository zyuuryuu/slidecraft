/**
 * collab-sharing.ts — ADR-0047 D2/D5: putting ONE document on the collab host and taking it back, without React. It goes up
 * as exact .scft bytes (no lossy Markdown round-trip); ending asks the host for the final content and removes it there in one
 * step, so the tab keeps every change an AI made up to that moment.
 */
import { bundleProject, openProject } from "../engine/project-io";
import type { SharingView } from "../mcp/host-sharing";
import type { DocSummary } from "../ipc/collab-projection";
import { bytesToBase64 } from "./collab-seed";
import { savedByHost } from "./unsaved";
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

type HostState = { dirty: boolean; rev: number; templateRev: number };

/** What the host has, with what the tab needs to tell saved from unsaved (#1033). `ours`: the human shared it. */
async function contentOf(dataBase64: string, docId: string, h: HostState, ours: boolean): Promise<SharedContent> {
  const c = await readShared(dataBase64);
  const saved = savedByHost({ docId, dirty: h.dirty, rev: h.rev }, ours ? docId : undefined);
  return { ...c, sameTemplate: h.templateRev === 0, ...(saved ? { savedDeck: c.deck } : {}) };
}

/** Take a document off the host; returns its final content. `ifUnused`: null when someone can use it (again). */
export async function takeBack(callTool: CallTool, docId: string, ifUnused = false, ours = false): Promise<SharedContent | null> {
  const r = await callTool<{ ok?: boolean; reason?: string; dataBase64?: string; error?: string } & HostState>("end_document_sharing", { docId, ...(ifUnused ? { ifUnused } : {}) });
  if (ifUnused && r?.reason === "in-use") return null;
  if (!r?.dataBase64) throw new Error(r?.error ?? "end_document_sharing returned no content");
  return contentOf(r.dataBase64, docId, r, ours);
}

/** The document as it is on the host now; it stays shared (#1033: asked before the window closes). */
export async function readNow(callTool: CallTool, docId: string, ours: boolean): Promise<SharedContent> {
  const state = async () => {
    const d = (await callTool<{ documents: DocSummary[] }>("list_documents")).documents.find((x) => x.docId === docId);
    if (!d) throw new Error("not on the host");
    return d;
  };
  for (;;) {
    const before = await state();
    const { dataBase64 } = await callTool<{ dataBase64: string }>("save_project", { docId }); // the GUI's save_project is a read
    const now = await state();
    if (now.rev !== before.rev) continue; // an edit landed while the file was built → read it again
    return contentOf(dataBase64, docId, { dirty: now.dirty, rev: now.rev, templateRev: now.templateRev ?? 0 }, ours);
  }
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
