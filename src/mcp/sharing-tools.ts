/**
 * sharing-tools.ts — #1012 (ADR-0047 D4): the human ends sharing ONE document, while the AI's other documents and
 * the other AIs go on. GUI only: an AI cannot take a document out of the human's sight, nor bring one back.
 *
 * The document's final content and its removal are one step from the GUI's view: the .scft is built first and handed
 * over only if no change landed meanwhile (rev unchanged), so an AI's last edit is either in the returned file or
 * refused with `document-not-shared` — never lost in between. Starting to share needs no tool of its own: it is the
 * open_project the first seed already uses.
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { HostContext } from "./host-core";
import { saveProjectBytes } from "./session";
import { run } from "./tool-result";

const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64");

export function registerSharingTools(tool: McpServer["registerTool"], host: HostContext): void {
  tool(
    "end_document_sharing",
    { description: "（GUI 専用）この資料の AI との共有を終える。最後の内容（.scft）を返して host から外す", inputSchema: { docId: z.string() } },
    ({ docId }) =>
      run(async () => {
        for (;;) {
          const entry = host.registry.get(docId);
          const rev = entry.rev;
          const bytes = await saveProjectBytes(entry.session, false);
          if (entry.rev !== rev) continue; // an edit landed while the file was built → build it again
          host.registry.endSharing(docId);
          host.notifyClosed?.(docId);
          return { ok: true as const, docId, rev, dataBase64: b64(bytes) };
        }
      }),
  );
  tool("request_document", { description: "利用者が SlideCraft で開いている資料を使う許可を求める（画面にダイアログが出る）。許可されたら docId を返す", inputSchema: { reason: z.string().optional() } }, ({ reason }) =>
    run(async () => {
      if (!host.access || !host.who) return { ok: false as const };
      const docId = await host.access.request(host.who().app, reason, 5000);
      return docId ? { ok: true as const, docId: host.access.grant(docId, host.who()).handle } : { ok: false as const, code: "document-access-denied" };
    }));
  tool("decide_document_request", { description: "（GUI 専用）", inputSchema: { docId: z.string().nullable() } }, ({ docId }) =>
    run(() => { const all = [...(host.access?.requests.values() ?? [])]; for (const r of all) r.settle(docId); return { pending: all.map((r) => ({ app: r.app, reason: r.reason })) }; }));
  tool("revoke_document_permission", { description: "（GUI 専用）", inputSchema: { docId: z.string(), nth: z.number() } }, ({ docId, nth }) =>
    run(() => { const p = host.access?.permissionsOf(docId) ?? []; return { revoked: !!p[nth] && host.access?.revoke(p[nth].handle), left: p.length - 1 }; }));
}
