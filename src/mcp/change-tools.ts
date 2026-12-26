/**
 * change-tools.ts — ADR-0042 D4: GUI が AI の変更を一覧で見て、1 件（または AI の 1 回の作業ぶん）ずつ戻す口。
 * すべて GUI 専用（collab-gui）— AI が自分の変更の記録を書き換えたり、利用者の採否を代行したりする経路を作らない。
 *
 * 戻すのは通常の確定（commitMutation）として行うので、ホストの undo 履歴に 1 手として積まれ（戻したこと自体も
 * undo できる）、rev が進み、deckChanged が全接続に届く（単一管制・ADR-0033）。記録と戻し方は host-changes.ts。
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { commitMutation, type HostContext } from "./host-core";
import type { ChangeLog } from "./host-changes";
import type { DeckIR, SlideIR } from "../engine/slide-schema";
import type { Session } from "./session";
import { slideToMarkdown } from "./session";
import { GuardError } from "./guard-errors";
import { run } from "./tool-result";

type ChangeHost = Pick<HostContext, "registry" | "onMutated" | "sharing"> & { changes?: ChangeLog };

/** deck の中の 1 枚を Markdown に（差分表示用）。deck に無ければ空。 */
function mdOf(s: Session, deck: DeckIR, slide: SlideIR | undefined): string {
  const i = slide ? deck.slides.indexOf(slide) : -1;
  return i >= 0 ? slideToMarkdown(deck, i, s.catalog, s.template?.layouts) : "";
}

export function registerChangeTools(tool: McpServer["registerTool"], host: ChangeHost): void {
  const log = (): ChangeLog => {
    if (!host.changes) throw new GuardError("この接続には AI の変更の記録がありません（協働ホストでのみ使えます）。", "host-mode-required");
    return host.changes;
  };

  tool(
    "list_ai_changes",
    { description: "（GUI 専用）AI の変更の一覧（起きた順・batchId＝AI の 1 回の作業・by・今の位置・status・canRevert）", inputSchema: { docId: z.string() } },
    (a) => run(() => ({ ok: true as const, changes: log().list(a.docId, host.registry.get(a.docId).session.deck, host.sharing && ((by) => host.sharing?.labelOf(by))) })),
  );

  tool(
    "get_ai_change",
    { description: "（GUI 専用）AI の変更 1 件の変更前後の Markdown（スライドごと）", inputSchema: { changeId: z.string() } },
    (a) =>
      run(() => {
        const d = log().detail(a.changeId);
        if (!d) return { ok: false as const, reason: "change-not-found" as const };
        const s = host.registry.get(d.record.docId).session;
        if (d.record.kind === "replace") {
          const all = (deck: DeckIR) => deck.slides.map((_, i) => slideToMarkdown(deck, i, s.catalog, s.template?.layouts)).join("\n\n---\n\n");
          return { ok: true as const, kind: d.record.kind, tool: d.record.tool, slides: [{ beforeMd: all(d.before), afterMd: all(d.after) }] };
        }
        const slides = d.pairs.map((p) => ({ beforeMd: mdOf(s, d.before, p.before), afterMd: mdOf(s, d.after, p.after) }));
        return { ok: true as const, kind: d.record.kind, tool: d.record.tool, slides };
      }),
  );

  tool(
    "revert_ai_change",
    {
      description: "（GUI 専用）AI の変更を戻す。changeId＝その 1 件、batchId＝その作業ぶんを新しい順に全部（戻せないものがあれば何も変えない）",
      inputSchema: { changeId: z.string().optional(), batchId: z.string().optional(), opId: z.string().optional() },
    },
    (a) =>
      run(async () => {
        const changes = log();
        if (!a.changeId === !a.batchId) throw new GuardError("changeId か batchId のどちらか一方を指定してください。", "invalid-argument");
        const docId = a.changeId ? changes.docOf(a.changeId) : changes.docOfBatch(a.batchId as string);
        if (!docId || !host.registry.has(docId)) return { ok: false as const, reason: "change-not-found" as const };
        const entry = host.registry.get(docId);
        let reverted: string[] = [];
        const res = await commitMutation(entry, (s) => {
          if (!s.deck) return { ok: false as const, reason: "no-deck" as const };
          const r = a.changeId ? changes.revert(a.changeId, s.deck) : changes.revertBatch(a.batchId as string, s.deck);
          if (!r.ok) return r;
          s.deck = r.deck;
          s.dirty = true;
          reverted = r.changeIds;
          return { ok: true as const, changed: true as const };
        });
        if (!res.changed) return res.result;
        host.onMutated?.(entry, "revert_ai_change", a.opId, undefined);
        return { ok: true as const, docId, rev: res.rev, reverted };
      }),
  );
}
