/**
 * no-auto-split.test.ts — 原稿の 1 枚は、いつも資料の 1 枚（オーナー決定 2026-12-28）。
 *
 * 本文が枠に入りきらなくても、スライドを勝手に増やさない。文字は 1 つも消さず、「収まらない」を警告で知らせる。
 * 分けるのは、書く人が `---` を書いたときと、AI が split_overflowing_slides を自分で呼んだときだけ。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import * as S from "../src/mcp/session";
import { parseMd } from "../src/engine/md-parser";
import { generatePptx } from "../src/engine/placeholder-filler";
import { issuesByPhase, reviseDiagnostics, tidyManuscript } from "../src/components/useDeckRevise";
import type { DeckIR } from "../src/engine/slide-schema";

const TEMPLATE = resolve(__dirname, "../public/templates/slide/技術報告_スタンダード水色_TemplateOnly.pptx");
const ITEMS = Array.from({ length: 60 }, (_, i) => `項目${i + 1}番の説明文をそれなりの長さで書いて枠からあふれさせる`);
const MD = `# 表紙\n\n---\n\n# 詰め込み\n\n${ITEMS.map((t) => `- ${t}`).join("\n")}\n\n---\n\n# 次のページ\n\n- 短い`;
const text = (deck: DeckIR, i: number) => deck.slides[i].placeholders.flatMap((p) => p.paragraphs).map((p) => p.segments.map((s) => s.text).join(""));

let bytes: Uint8Array;
beforeAll(() => { bytes = new Uint8Array(readFileSync(TEMPLATE)); });

async function opened() {
  const s = S.createSession(null);
  const r = await S.newProject(s, bytes, MD);
  return { s, r };
}

describe("入りきらない本文でも、スライドは増えない", () => {
  it("AI の new_project: 枚数は原稿のまま・全項目が残る・警告が付く", async () => {
    const { s, r } = await opened();
    expect(r.slideCount).toBe(3);
    expect(text(s.deck!, 1)).toEqual(expect.arrayContaining(ITEMS));
    expect(S.getDeckMarkdown(s)).not.toContain("（続き）");
    expect(r.diagnostics.filter((d) => d.id === "body-overflow").map((d) => [d.slideIndex, d.level])).toEqual([[1, "warn"]]);
  });

  it("画面が読む資料（parseMd）と AI の new_project が同じ資料になる", async () => {
    const { s } = await opened();
    expect(s.deck).toEqual(parseMd(MD, s.catalog));
  });

  it("「原稿を整形」: 枚数も項目も変わらない", async () => {
    const { s } = await opened();
    const tidied = parseMd(await tidyManuscript(MD, s.catalog, s.template!), s.catalog);
    expect(tidied.slides).toHaveLength(3);
    expect(text(tidied, 1)).toEqual(expect.arrayContaining(ITEMS));
  });

  it("PPTX: 3 枚のまま、あふれた項目の文字も全部入る", async () => {
    const { s } = await opened();
    const zip = await JSZip.loadAsync(await generatePptx(s.deck!, s.template!));
    const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    expect(slides).toHaveLength(3);
    const xml = (await Promise.all(slides.map((n) => zip.file(n)!.async("string")))).join("");
    for (const t of ITEMS) expect(xml).toContain(t);
  });

  it("AI が split_overflowing_slides を呼んだときだけ分かれる", async () => {
    const { s } = await opened();
    const r = S.distill(s);
    expect(r.after).toBeGreaterThan(3);
  });
});

describe("画面の警告", () => {
  it("「収まらない」は、原稿の画面でも編集の画面でも見える", async () => {
    const { s } = await opened();
    const phases = issuesByPhase(reviseDiagnostics(s.deck, s.catalog, s.template!));
    for (const list of [phases.init, phases.edit]) expect(list.some((d) => d.id === "body-overflow" && d.slideIndex === 1)).toBe(true);
  });
});

describe("書き出しは、1 つの項目も落とさない", () => {
  // 2 列に分けると入るかどうかを、文字を小さくした後の枠でもう一度決めると、答えが変わって後半の列が消えた。
  it("エグゼクティブ: 分け方の境目になる分量でも、PPTX に全項目が入る", async () => {
    const template = readFileSync(resolve(__dirname, "../public/templates/slide/エグゼクティブ_Executive_TemplateOnly.pptx"));
    const counts = Array.from({ length: 16 }, (_, i) => i + 14);
    const list = (n: number) => Array.from({ length: n }, (_, i) => `- 項目${i + 1}番の短い説明`).join("\n");
    for (const tail of ["", "\n\nSource: 出典の説明"]) {
      const s = S.createSession(null);
      await S.newProject(s, new Uint8Array(template), counts.map((n) => `# 本文${n}\n\n${list(n)}${tail}`).join("\n\n---\n\n"));
      const zip = await JSZip.loadAsync(await generatePptx(s.deck!, s.template!));
      const drawn = await Promise.all(counts.map(async (_, i) => ((await zip.file(`ppt/slides/slide${i + 1}.xml`)!.async("string")).match(/項目\d+番/g) ?? []).length));
      expect(drawn).toEqual(counts);
    }
  });
});
