/**
 * prompts.ts — #847（ADR-0042 D3「定型の依頼」）: AI アプリで選べる定型の依頼を MCP プロンプトとして出す
 * （Copilot in PowerPoint の Skills に当たる）。本文は AI アプリが利用者の発話として会話に入れるので、
 * 利用者の一人称で書き、手順はツール名で示す（名指しするツールの実在は tests/mcp-user-focus-847.test.ts が検査）。
 *
 * 全プロファイルに出す（solo の Claude Desktop でも使える）。fix_selected_slides の get_user_focus は協働のみの
 * ツールなので、使えないときはスライドを聞くよう本文に書いておく。依頼メモ（#862・list/resolve_request_memo）も協働のみなので
 * 「使えなければ飛ばす」と添える。
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";

type Msg = { messages: Array<{ role: "user"; content: { type: "text"; text: string } }> };
const say = (lines: string[]): Msg => ({ messages: [{ role: "user", content: { type: "text", text: lines.join("\n") } }] });
const orAsk = (v: string | undefined, fallback: string): string => (v && v.trim() ? v.trim() : fallback);

export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "make_deck",
    { title: "原稿からデッキを作る", description: "依頼や原稿から、会社テンプレに沿ったデッキを作る（章立てを先に確認）", argsSchema: { request: z.string().optional().describe("何を作るか（例: CRM 移行の進捗報告・10 枚程度）") } },
    (a) =>
      say([
        `SlideCraft でスライドを作ってください。依頼：${orAsk(a.request, "（このあと私が伝えます。まず何を作るか聞いてください）")}`,
        "手順：",
        "1. bootstrap で書き方・テンプレ・図の種類を確かめる。",
        "2. 作る前に、章立て（スライドごとのタイトルと要点 1 行）を示して、私の了承を待つ。",
        "3. 了承を得たら set_deck_markdown で作る。",
        "4. get_deck_issues で課題を確かめて直す。1 枚に収まらないスライドは、短くする・配置を変える・自分で 2 枚に分ける、から内容に合うものを選ぶ。",
        "5. get_deck_image で見た目を確かめ、直したことをスライドごとに短く報告する。",
      ]),
  );
  server.registerPrompt(
    "fix_selected_slides",
    { title: "選んだスライドを直す", description: "SlideCraft の画面で選んでいるスライドを、指示どおりに直す", argsSchema: { instruction: z.string().optional().describe("どう直すか（例: もっと短く・図にする）") } },
    (a) =>
      say([
        `SlideCraft で私が選んでいるスライドを直してください。指示：${orAsk(a.instruction, "（読みやすく整える。迷ったら私に聞く）")}`,
        "手順：",
        "1. この会話でまだ資料（docId）を受け取っていなければ、request_document で頼む。続けて get_user_focus に docId を渡し、選んでいるスライド（indices）を確かめる。使えない・focus が null のときは、どのスライドか私に聞く。",
        "2. list_request_memos で、そのスライドに私が付けた依頼メモがあれば読み、指示と合わせて直す（使えなければ飛ばす）。",
        "3. スライドごとに get_slide_fix_request で今の内容と制約を読み、set_slide_markdown で直す（docId を渡す）。",
        "4. get_slide_image で見た目を確かめ、変えたことを短く報告する。片付けた依頼メモは resolve_request_memo で完了にする。",
      ]),
  );
  server.registerPrompt(
    "review_deck",
    { title: "全体を見直して直す", description: "デッキ全体の課題を洗い出し、直せるものを直して報告する" },
    () =>
      say([
        "SlideCraft で開いているデッキ全体を見直して、直してください。この会話でまだ資料（docId）を受け取っていなければ、先に request_document で頼んでください（使えなければ飛ばす）。",
        "手順：",
        "1. get_deck_issues で課題を一覧にする。list_request_memos で私の依頼メモも読み、課題と一緒に片付ける（使えなければ飛ばす）。",
        "2. 「項目: 値」の並びは convert_bullets_to_table で表にする。1 枚に収まらないスライドは、短くする・配置を変える・分ける、から内容に合うものを選ぶ。枚数を増やしたら報告に書く。",
        "3. 残った課題は get_slide_fix_request を読んで set_slide_markdown で直す。事実や数字は削らない。",
        "4. get_deck_image で全体を確かめ、直したこと・直せなかったことをスライドごとに報告する。片付けた依頼メモは resolve_request_memo で完了にする。",
      ]),
  );
}
