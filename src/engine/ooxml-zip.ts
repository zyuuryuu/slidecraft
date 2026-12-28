/**
 * ooxml-zip.ts — PPTX / XLSX の ZIP をバイト列にする唯一の出口（#1199）。
 *
 * JSZip の `zip.file("a/b.xml", …)` は既定で親フォルダの項目（`a/`）も作り、開いた ZIP に元からある項目も引き継ぐ。
 * Office が作るファイルにはこの項目が無いので、書く直前にまとめて除く。書く場所ごとに `createFolders: false` を
 * 付ける方法は、1 か所忘れると戻る。ここ以外での generateAsync は tests/office-zip-1199.test.ts が見張る。
 *
 * Pure logic (R2).
 */
import type JSZip from "jszip";

/** ファイルの中身と並び順は変えない。`zip.remove` は中のファイルごと消すので、項目だけを一覧から外す。 */
export async function ooxmlBytes(zip: JSZip, compression: "DEFLATE" | "STORE" = "DEFLATE"): Promise<Uint8Array> {
  for (const [name, entry] of Object.entries(zip.files)) if (entry.dir) delete zip.files[name];
  return zip.generateAsync({ type: "uint8array", compression });
}
