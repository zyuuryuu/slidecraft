/**
 * doc-tools.ts — which document a connection works on: list / select / close_document (split out of server.ts, R1).
 * An AI on the collab host is never shown a list of what is open (ADR-0047 D2): it names a document by the docId it was
 * given, and close_document only gives that permission back (host-core.closeDocument).
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Session } from "./session";
import { closeDocument, listingOf, type HostContext } from "./host-core";
import { run } from "./tool-result";

export function registerDocTools(tool: McpServer["registerTool"], host: HostContext, safeContract: (s: Session) => object | undefined, freshSession: () => Session): void {
  tool("list_documents", { description: "資料の状態（題名・枚数・rev・contract）。AI は docId で示した資料だけ（ほかの資料は出ない＝使うには request_document）", inputSchema: { docId: z.string().optional() } }, (a, extra) =>
    run(() => {
      const rows = a.docId !== undefined ? [listingOf(host.registry.get(a.docId))] : host.registry.list();
      const documents = rows.map((d) => {
        if (host.sharedOnly) return d; // an AI got the contract with its docId; this read is for the state (ADR-0051)
        const c = safeContract(host.registry.get(d.docId).session); // so the list→operate flow carries the contract
        return c ? { ...d, contract: c } : d;
      });
      if (host.sharedOnly && a.docId === undefined) return { documents, hint: "自分の資料は docId を渡して確かめる。利用者が開いている資料は request_document で頼む" };
      return { documents, activeDocId: host.active(extra) ?? null };
    }),
  );
  tool("select_document", { description: "このコネクションの対象ドキュメントを切り替える（AI 版 switchDoc。deck は変えない）", inputSchema: { docId: z.string() } }, ({ docId }, extra) =>
    run(() => {
      const e = host.registry.get(docId);
      host.setActive(extra, docId);
      // The AI may enter a doc via select — carry the contract here too (also on open/new + list_documents).
      const c = safeContract(e.session);
      return { docId: e.docId, slideCount: e.session.deck?.slides.length ?? 0, rev: e.rev, ...(c ? { contract: c } : {}) };
    }),
  );
  tool("close_document", { description: "ドキュメントを閉じる（dirty は force 必須＝never-silent）。協働中の AI では、資料を使う許可を返すだけ（資料は利用者に残る）", inputSchema: { docId: z.string(), force: z.boolean().optional() } }, ({ docId, force }) =>
    run(() => closeDocument(host, docId, force, freshSession)), // solo: back to one empty doc (#728)
  );
}
