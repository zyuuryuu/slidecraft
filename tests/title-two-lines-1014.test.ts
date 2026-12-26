/**
 * title-two-lines-1014.test.ts — #1014: 同梱テンプレの本文スライドで、2 行になる長いタイトルが枠に収まる。
 *
 *  (a) 受け入れ: Issue の原稿（43 字のタイトル）に、同梱 6 種のどれでも title-overflow が出ない。
 *  (b) タイトル枠を持つ本文・締めの全レイアウトで、下限の文字の大きさなら 2 行入る（title-fit の見積もりで）。
 *  (c) 見出しどうし（キッカー・タイトル・副題）と本文の枠が重ならず、スライドの外へ出ない。
 *  (d) 1 行のタイトルは従来どおり副題のすぐ上に付く（下寄せ）。書き出しとプレビューが同じ寄せ方で描く。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import * as S from "../src/mcp/session";
import { fitTitle } from "../src/engine/title-fit";
import { loadTemplate } from "../src/engine/template-loader";
import { slideIdxRole } from "../src/engine/template-catalog";
import { preparedDeck, renderSlideBody } from "../src/mcp/slide-raster";

const DIR = resolve(__dirname, "../public/templates/slide");
const TEMPLATES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const TITLE = "現場の確認作業を減らしながら品質を保つために三つの部署が共同で手順を見直した結果の報告";
const MD = `# 表紙\n\n---\n# ${TITLE}\n\n- 一つ目\n- 二つ目\n\n---\n# 終わり\n`;
const paras = (text: string) => [{ segments: [{ text }] }];

describe.each(TEMPLATES)("#1014 %s", (file) => {
  const bytes = readFileSync(resolve(DIR, file));

  it("(a) 43 字のタイトルが枠に収まる", async () => {
    const s = S.createSession(null);
    await S.newProject(s, bytes, MD);
    expect(S.getDiagnostics(s).issues.filter((i) => i.id === "title-overflow")).toEqual([]);
  });

  it("(b) 本文・締めのどのレイアウトでも、下限の大きさで 2 行のタイトルが入る", async () => {
    const tpl = await loadTemplate(bytes);
    let checked = 0;
    for (const l of tpl.layouts) {
      const title = l.placeholders.find((p) => p.idx === "15");
      // 本文を持たない（ステートメント・章扉・全面画像の題名）は対象外
      if (!title || !l.placeholders.some((p) => slideIdxRole(p.idx, false) === "body") || /^(Section|Statement)/.test(l.name)) continue;
      const { w, fontSize } = title.style!;
      const floor = Math.ceil(fontSize * 0.7);
      // 2 行ぶんの全角文字（1 行に入る字数の 1.7 倍）
      const n = Math.floor((((w - 0.2) * 72) / floor) * 1.7);
      expect({ l: l.name, fits: fitTitle(paras("あ".repeat(n)), title.style!).fits }).toEqual({ l: l.name, fits: true });
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("(c) 見出しの枠どうし・本文の枠は重ならず、スライドの中に収まる", async () => {
    const tpl = await loadTemplate(bytes);
    for (const l of tpl.layouts) {
      const title = l.placeholders.find((p) => p.name === "SlideTitle.Header" || p.name === "Title.Left");
      if (!title || title.idx !== "15") continue;
      const t = title.style!;
      expect({ l: l.name, inside: t.y >= 0.04 && t.y + t.h <= 7.5 }).toEqual({ l: l.name, inside: true });
      for (const p of l.placeholders.filter((q) => q !== title)) {
        const b = p.style!;
        const overlap = b.x < t.x + t.w - 0.001 && t.x < b.x + b.w - 0.001 && b.y < t.y + t.h - 0.001 && t.y < b.y + b.h - 0.001;
        expect({ l: l.name, p: p.name, overlap }).toEqual({ l: l.name, p: p.name, overlap: false });
      }
    }
  });

  it("(d) タイトルの寄せ方が書き出しとプレビューで一致する（R8）", async () => {
    const s = S.createSession(null);
    await S.newProject(s, bytes, MD);
    const { template } = S.requireLoaded(s);
    const zip = await JSZip.loadAsync((await S.exportPptxBytes(s)).bytes);
    const xml = await zip.file("ppt/slides/slide2.xml")!.async("string");
    const sp = xml.match(/<p:sp>(?:(?!<\/p:sp>).)*?idx="15"[\s\S]*?<\/p:sp>/)![0];
    const bottom = /<a:bodyPr[^>]*\banchor="b"/.test(sp);
    const layout = template.layouts.find((l) => l.name === "Content.1Body.Single")!;
    expect(layout.placeholders.find((p) => p.idx === "15")!.anchorBottom ?? false).toBe(bottom);
    const html = renderSlideBody(preparedDeck(s), 1);
    expect(/justify-content:flex-end/.test(html)).toBe(bottom);
    // 帯の中に見出しを置く型（Pitch・マガジン）は従来どおり上寄せ
    expect(bottom).toBe(!/Pitch|マガジン/.test(file.normalize("NFC")));
  });
});
