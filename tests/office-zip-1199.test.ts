/**
 * office-zip-1199.test.ts — PPTX の ZIP に、空のフォルダの項目（`ppt/` など）を入れない（#1199）。
 * Office が作るファイルには無い項目。出口は engine/ooxml-zip.ts の 1 つで、別の出口が増えたらここで止まる。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join, relative, resolve } from "path";
import JSZip from "jszip";
import * as S from "../src/mcp/session";
import { parseMd } from "../src/engine/md-parser";
import { loadTemplate } from "../src/engine/template-loader";
import { generatePptx } from "../src/engine/placeholder-filler";
import { bundleProject } from "../src/engine/project-io";
import { ooxmlBytes } from "../src/engine/ooxml-zip";
import { folderEntries } from "./helpers/office-rules";

const SRC = resolve(__dirname, "../src");
const DIR = resolve(__dirname, "../public/templates/slide");
const TEMPLATE = resolve(DIR, readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort()[0]);
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const MD = [
  "# 表紙\n\n副題", `# 画像\n\n![写真](${PNG})\n\n<!-- note -->\nノート`,
  "# 円\n\n```diagram\ntype: pie\nnodes:\n  - { id: a, label: 自社, value: 60 }\n  - { id: b, label: 他社, value: 40 }\n```",
  "# 散布図\n\n```diagram\ntype: scatter\nnodes: []\nscatter:\n  series:\n    - points:\n        - { label: a, x: 1, y: 2 }\n        - { label: b, x: 2, y: 3 }\n```",
  "# 図\n\n```mermaid\nflowchart LR\n  A --> B\n```",
].join("\n\n---\n\n");

/** フォルダの項目を持つテンプレート（zip コマンドなどで固め直した会社のファイルにある）。 */
async function withFolders(): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(readFileSync(TEMPLATE));
  for (const f of ["ppt/", "ppt/slideLayouts/", "customXml/"]) zip.file(f, null, { dir: true });
  return zip.generateAsync({ type: "uint8array" });
}

describe("書き出した ZIP に空のフォルダの項目が無い (#1199)", () => {
  it.each(["shapes", "native"] as const)("MCP（グラフ: %s）。テンプレートに元からある項目も引き継がない", async (charts) => {
    const template = await withFolders();
    expect(await folderEntries(template)).not.toEqual([]); // 検査が見つけられる
    const s = S.createSession(null);
    await S.newProject(s, template, MD);
    expect(await folderEntries((await S.exportPptxBytes(s, "reject", charts)).bytes)).toEqual([]);
  });

  it("画面（画像の変換つき）と、保存ファイルの中のテンプレート", async () => {
    const tpl = await loadTemplate(await withFolders());
    const deck = parseMd(MD);
    const png = async () => new Uint8Array([1]);
    expect(await folderEntries(await generatePptx(deck, tpl, png, { charts: "native", imageToPng: png }))).toEqual([]);
    const project = await JSZip.loadAsync(await bundleProject(deck, tpl, { templateName: "t", savedAt: "" }));
    expect(await folderEntries(await project.file("template.pptx")!.async("uint8array"))).toEqual([]);
  });

  it("グラフのデータの表（埋め込みの .xlsx）にも無い", async () => {
    const zip = await JSZip.loadAsync(await generatePptx(parseMd(MD), await loadTemplate(new Uint8Array(readFileSync(TEMPLATE))), undefined, { charts: "native" }));
    const books = zip.file(/^ppt\/embeddings\/.*\.xlsx$/);
    expect(books.length).toBe(2);
    for (const b of books) expect(await folderEntries(await b.async("uint8array"))).toEqual([]);
  });

  it("項目だけを除き、ファイルの中身と並び順は変えない", async () => {
    const before = await JSZip.loadAsync(await withFolders());
    const files = Object.keys(before.files).filter((n) => !n.endsWith("/"));
    const after = await JSZip.loadAsync(await ooxmlBytes(await JSZip.loadAsync(await withFolders())));
    expect(Object.keys(after.files)).toEqual(files);
    for (const f of files) expect(await after.file(f)!.async("base64")).toBe(await before.file(f)!.async("base64"));
  });

  it("src の ZIP の出口は ooxml-zip だけ（PPTX でない 2 つを除く）", () => {
    // project-io ＝ .scft 本体、png-export ＝ 画像の ZIP。どちらもフォルダの無い平らな ZIP。
    const NOT_OOXML = ["engine/ooxml-zip.ts", "engine/project-io.ts", "mcp/png-export.ts"];
    const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
    const exits = files.filter((f) => /\.generateAsync\(/.test(readFileSync(join(SRC, f), "utf8")));
    expect(exits.map((f) => relative(SRC, join(SRC, f)).replace(/\\/g, "/")).sort()).toEqual(NOT_OOXML);
  });
});
