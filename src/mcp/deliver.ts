/**
 * deliver.ts — ADR-0051 stage 3: a finished file is not put into an AI's conversation unasked. As base64 a deck costs
 * tens of thousands of tokens, most clients cut the answer, and an AI in a chat has nowhere to write it anyway.
 *
 *  - `--root` (ADR-0035): the file is written, the answer is its path. Nothing changes here;
 *  - otherwise an AI's call is refused BEFORE anything is generated, and told the ways that do give the user a file;
 *  - `includeBase64:true` (an AI that can write files itself), and the GUI's connection, get the bytes as before.
 */
import { z } from "zod";
import { GuardError } from "./guard-errors";
import { isLean } from "./lean-results";
import type { Session } from "./session";

/** Explained once, on export_pptx; the other three say "the same as export_pptx". */
export const inline = { includeBase64: z.boolean().optional() };
export const inlineExplained = { includeBase64: z.boolean().optional().describe("中身を応答に載せる（数万トークン。自分でファイルに書けるとき）") };

export type AssertDeliverable = (s: Session, asked: { filename?: string; includeBase64?: boolean }) => void;

export const deliverable = (host: { solo?: boolean; sharedOnly: boolean }): AssertDeliverable => (s, asked) => {
  if (s.root || asked.includeBase64 || !isLean(host)) return;
  const how = host.solo
    ? "利用者に、保存先のフォルダを --root で指定して SlideCraft の MCP を起動し直してもらう（登録の引数に --root <フォルダ> を足す）"
    : "資料は SlideCraft の画面にあるので、利用者に「📁 ファイル」から保存・書き出しをしてもらう";
  throw new GuardError(`ファイルはまだ作っていません（保存先のフォルダが決まっていないため）。${how}か、自分でファイルに書けるなら includeBase64:true で中身を受け取ってください（数万トークン）。`, asked.filename !== undefined ? "scope-not-configured" : "no-output-folder");
};
