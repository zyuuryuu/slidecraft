/**
 * deliver.ts — ADR-0051 stage 3: where the file of save_project / export_* goes. An AI is not handed the contents unasked:
 * as base64 a deck costs tens of thousands of tokens, most clients cut the answer, and an AI in a chat cannot write it.
 *
 *  - `--root` (ADR-0035): written there, the answer is `{path}`;
 *  - `includeBase64:true`, and the GUI's connection: `{dataBase64}`, as before;
 *  - any other AI's call: written into the user's SlideCraft folder (output-folder.ts), never over an existing file, and the
 *    answer is `{path, file}` — `file` is the plain path to tell the user;
 *  - no such folder (`--no-fs`): refused before anything is generated, with the ways that do give the user a file.
 */
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { deckTitle } from "../engine/md-serializer";
import { safeName } from "../shared/file-name";
import { persistScopedOrBase64, writeNewScopedFile } from "./fs-scope";
import { GuardError } from "./guard-errors";
import { isLean } from "./lean-results";
import { folderRefused } from "./output-folder";
import type { Session } from "./session";

/** Explained once, on export_pptx; the other three say "the same as export_pptx". */
export const inline = { includeBase64: z.boolean().optional() };
export const inlineExplained = { includeBase64: z.boolean().optional().describe("ファイルにせず中身を応答に載せる（数万トークン）") };

export interface Outlet {
  /** the bytes will ride in the answer (export_png refuses a ZIP too large for that) */
  inline: boolean;
  put(bytes: Uint8Array): { path: string; file?: string } | { dataBase64: string };
}
/** Called BEFORE the file is generated: it throws when the file could not be handed over. */
export type OutletOf = (s: Session, asked: { filename?: string; includeBase64?: boolean }, ext: "pptx" | "scft" | "pdf" | "zip") => Outlet;

export const outletOf = (host: { solo?: boolean; sharedOnly: boolean; outputDir?: () => string }): OutletOf => (s, asked, ext) => {
  if (s.root || asked.includeBase64 || !isLean(host)) return { inline: !s.root, put: (bytes) => persistScopedOrBase64(s, bytes, ext, asked.filename) };
  if (!host.outputDir) {
    throw new GuardError(
      "ファイルはまだ作っていません（保存先のフォルダが無いため）。利用者に --root <フォルダ> を付けて SlideCraft の MCP を起動し直してもらうか、自分でファイルに書けるなら includeBase64:true で中身を受け取ってください（数万トークン）。",
      asked.filename !== undefined ? "scope-not-configured" : "no-output-folder",
    );
  }
  const dir = host.outputDir();
  return {
    inline: false,
    put: (bytes) => {
      const name = asked.filename ?? `${safeName(deckTitle(s.deck) ?? s.meta.templateName) || "slidecraft"}.${ext}`;
      try {
        const file = writeNewScopedFile(dir, name, ext, bytes);
        return { path: pathToFileURL(file).href, file };
      } catch (e) {
        throw e instanceof GuardError ? e : folderRefused(dir, e);
      }
    },
  };
};
