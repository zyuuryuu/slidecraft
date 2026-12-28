/**
 * drawn-output.test.tsx — 同梱テンプレート 6 種で、書き出した PPTX とプレビューが同じ文字・同じ面・同じ書体を描く（R8）。
 *
 *  - 改行: 題名と短い本文は文節で折れ、PPTX は `<a:br/>`、プレビューは同じ場所で折る。社外のテンプレートでは入れない。
 *  - 太字: 太字の字形を持たない Yu Gothic Medium のまま太字にしない（スライド・レイアウト・表・グラフ）。
 *  - 本文は、内容の量によらず同じ高さから始まる。
 */
import React from "react";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTemplate, type PlaceholderInfo, type PlaceholderStyle } from "../src/engine/template-loader";
import { drawnText } from "../src/engine/drawn-text";
import { parseMd } from "../src/engine/md-parser";
import { slideRoleContent } from "../src/engine/title-fit";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { paragraphWidthIn } from "../src/engine/text-fit";
import type { Paragraph } from "../src/engine/slide-schema";
import { boldFace, withRealBold } from "../src/engine/real-bold";
import { SlideCard } from "../src/components/SlidePreview";
import * as S from "../src/mcp/session";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const wrap = (body: string) => `# 表紙\n\n---\n\n${body}\n\n---\n\n# 次\n\n- 終わり`;

async function exported(bytes: Uint8Array, md: string) {
  const s = S.createSession(null);
  await S.newProject(s, bytes, wrap(md));
  const zip = await JSZip.loadAsync((await S.exportPptxBytes(s, "skip")).bytes);
  return { zip, xml: await zip.file("ppt/slides/slide2.xml")!.async("string"), slide: S.getDeck(s).slides[1] };
}
/** 枠の文字。改行は "\n"、段落の境目は "¶"。 */
const textIn = (xml: string, name: string) => {
  const sp = xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g)!.find((x) => x.includes(`name="${name}"`))!;
  return (sp.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? []).map((p) => (p.match(/<a:br\b|<a:t>[^<]*/g) ?? []).map((t) => (t.startsWith("<a:br") ? "\n" : t.slice(5))).join("")).join("¶");
};
const themeOf = async (b: Uint8Array) => /<a:majorFont>[\s\S]*?<\/a:majorFont>/.exec(await (await JSZip.loadAsync(b)).file("ppt/theme/theme1.xml")!.async("string"))![0];
const TITLE = "画面と会計システムのやり取りを見直して入力の回数を減らす取り組み";
const COLS = `<!-- slide: Column.3Body.Equal -->\n# 三つの柱\n\n${["入力は一度だけで済むようにする", "承認の代理を決めておくようにする", "状況を画面で確かめられるようにする"].map((t) => `<!-- col -->\n- ${t}`).join("\n\n")}`;

describe.each(FILES)("%s", (file) => {
  const bytes = new Uint8Array(readFileSync(resolve(DIR, file)));

  it("題名と短い本文の改行が、PPTX とプレビューで同じ", async () => {
    const t = await loadTemplate(bytes);
    for (const md of [`<!-- slide: Content.1Body.Single -->\n# ${TITLE}\n\n- 本文`, COLS]) {
      const { xml, slide } = await exported(bytes, md);
      const name = md === COLS ? "Column.3Body.Equal" : "Content.1Body.Single";
      const layout = findSlideLayout(t, slide, name)!;
      const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={1} totalSlides={3} layout={layout} scale={72} exportMode />);
      const names = md === COLS ? ["Body1.Left", "Body2.Center", "Body3.Right"] : ["SlideTitle.Header"];
      const drawn = names.map((n) => textIn(xml, n));
      for (const d of drawn) expect(html, d).toContain(d);
      expect(drawn.join("").replace(/\n/g, "")).toContain(md === COLS ? "入力は一度だけで済むようにする" : TITLE);
      if (md !== COLS && /Pitch|マガジン/.test(file)) expect(drawn[0]).toContain("\n"); // 左の帯の題名は必ず折れる
    }
  });

  it("太字を、太字の字形を持たない書体で書かない", async () => {
    const { zip } = await exported(bytes, "<!-- slide: Content.1Body.Single -->\n# 表\n\n- **太字**の本文\n\n| 項目 | 額 |\n|---|---|\n| **合計** | 1 |");
    const names = Object.keys(zip.files).filter((n) => /^ppt\/(slides|slideLayouts|charts)\/[^/]+\.xml$/.test(n));
    const theme = await zip.file("ppt/theme/theme1.xml")!.async("string");
    const minor = /<a:minorFont>[\s\S]*?<a:ea typeface="([^"]*)"/.exec(theme)![1];
    expect(minor).toBe("Yu Gothic Medium");
    let bold = 0;
    for (const n of names) for (const run of (await zip.file(n)!.async("string")).match(/<a:(rPr|defRPr)\b(?=[^>]*\sb="1")[^>]*?(?:\/>|>[\s\S]*?<\/a:\1>)/g) ?? []) {
      expect(run, n).not.toMatch(/typeface="[^"]*Medium"|typeface="\+mn-ea"/);
      bold++;
    }
    expect(bold).toBeGreaterThan(5);
  });

  it("本文は、量によらず同じ高さから始まる", async () => {
    const at = async (n: number) => {
      const { xml } = await exported(bytes, `<!-- slide: Content.1Body.Single -->\n# 要点\n\n${Array.from({ length: n }, (_, i) => `- 項目${i}`).join("\n")}`);
      const sp = xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g)!.find((x) => x.includes('name="Body.Center"'))!;
      const own = /<a:off x="\d+" y="(\d+)"/.exec(sp);
      return own ? Number(own[1]) : Math.round((await loadTemplate(bytes)).layouts.find((l) => l.name === "Content.1Body.Single")!.placeholders.find((p) => p.name === "Body.Center")!.style.y * 914400);
    };
    const [a, b, c] = [await at(2), await at(4), await at(8)];
    expect(Math.abs(a - b)).toBeLessThan(10);
    expect(Math.abs(a - c)).toBeLessThan(10);
  });

  it("ページ番号の枠はスライドの内側にあり、右端が本文の右端とそろう", async () => {
    const t = await loadTemplate(bytes);
    const right = (p?: PlaceholderInfo) => (p ? p.style.x + p.style.w : NaN);
    const rights = t.layouts.map((l) => right(l.placeholders.find((p) => p.type === "sldNum"))).filter((r) => !Number.isNaN(r));
    expect(rights.length).toBeGreaterThan(5);
    const body = t.layouts.find((l) => l.name === "Content.1Body.Single")!;
    const edge = Math.max(right(body.placeholders.find((p) => p.name === "Body.Center")), ...(body.decorations ?? []).filter((d) => d.panelXml).map((d) => d.x + d.w));
    for (const r of rights) { expect(r).toBeLessThanOrEqual(13.333 - 0.4); expect(Math.abs(r - edge)).toBeLessThan(0.25); }
  });

  it("比較・カード・数値・手順の面は同じ高さから始まり、本文域の 7 割以上を占める", async () => {
    const t = await loadTemplate(bytes);
    const panels = ["Compare.2Option.Versus", "KPI.3Value.Equal", "Summary.3Block.Equal", "Process.3Step.Sequential"]
      .map((n) => t.layouts.find((l) => l.name === n)).filter((l) => l !== undefined)
      .map((l) => ({ name: l.name, panel: l.decorations!.find((d) => d.panelXml)! }));
    expect(panels.length).toBeGreaterThan(2);
    for (const { name, panel } of panels) {
      expect(panel.y, name).toBeCloseTo(panels[0].panel.y, 2);
      if (!name.startsWith("Summary")) expect(panel.h, name).toBeGreaterThan(4.1); // カードの下には結論の帯が入る
    }
  });

  it("数値の「−」は半角の幅の書体で書き、プレビューも同じ書体で描く", async () => {
    const { xml, slide } = await exported(bytes, "<!-- slide: KPI.3Value.Equal -->\n# 効果\n\n<!-- kpi -->\n### 削減\n- 384 時間\n\n<!-- kpi -->\n### 承認\n- 1 日\n\n<!-- kpi -->\n### 差し戻し\n- −75%");
    const run = xml.match(/<a:r>(?:(?!<\/a:r>)[\s\S])*?−(?:(?!<\/a:r>)[\s\S])*?<\/a:r>/)![0];
    const theme = await loadTemplate(bytes);
    const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={1} totalSlides={3} layout={findSlideLayout(theme, slide, "KPI.3Value.Equal")!} scale={72} exportMode />);
    const face = /<a:ea typeface="([^"]*)"/.exec(run)?.[1];
    if (/<a:latin typeface="(?:Yu|游)/.test(await themeOf(bytes))) expect(face).toBe(file.includes("Campaign") ? "Cambria" : "Arial"); // 明朝の見出しには、線の形が合う明朝系の書体
    if (face === "Arial" || face === "Cambria") expect(html).toMatch(new RegExp(`font-family:[^"]*${face}[^"]*"[^>]*>−<`));
  });
});

it("社外のテンプレートでは、題名も本文も、語の途中か 1〜2 文字で折れるときだけ文節で折る", async () => {
  const zip = await JSZip.loadAsync(readFileSync(resolve(DIR, FILES.find((f) => f.includes("Pitch"))!)));
  zip.file("docProps/core.xml", (await zip.file("docProps/core.xml")!.async("string")).replace("SlideCraft</dc:creator>", "ACME</dc:creator>"));
  const acme = await zip.generateAsync({ type: "uint8array" });
  const body = async (text: string) => textIn((await exported(acme, `<!-- slide: Column.3Body.Equal -->\n# ${TITLE}\n\n<!-- col -->\n- ${text}\n\n<!-- col -->\n- 短い\n\n<!-- col -->\n- 短い`)).xml, "Body1.Left");
  const { xml } = await exported(acme, `<!-- slide: Content.1Body.Single -->\n# ${TITLE}\n\n- 本文`);
  expect(textIn(xml, "SlideTitle.Header")).toBe("画面と会計システムの\nやり取りを見直して\n入力の回数を\n減らす取り組み"); // そのままでは「システ／ム」と折れる
  const t = await loadTemplate(acme);
  const { style } = t.layouts.find((l) => l.name === "Column.3Body.Equal")!.placeholders.find((p) => p.name === "Body1.Left")!;
  const chars = Math.floor((paragraphWidthIn({ segments: [], bullet: true } as unknown as Paragraph, style) * 72) / style.fontSize);
  const filler = "確認と承認と転記と点検と集計と".slice(0, chars - 1); // 「問い合わせ」の途中で折れる長さ
  const broken = await body(`${filler}問い合わせも少なくなる`);
  expect(broken).toContain("\n");
  for (const line of broken.split("\n").slice(1)) expect(line).not.toMatch(/^(い合わせ|合わせ|わせ|せ|る|くなる|なる)/);
  expect(await body("短い文")).toBe("短い文");
});

it("社外のテンプレートの題名: 「テンプレー／ト」「入ってい／る」とは折らず、1 行に入る題名はそのまま", () => {
  const drawn = (text: string, style: { w: number; h: number; fontSize: number }) => {
    const { slides } = parseMd(`# ${text}\n\n- 本文`);
    const content = slideRoleContent(slides[0], "title")!;
    return drawnText(slides[0], content, { style: { x: 0, y: 0, ...style } as PlaceholderStyle }).paragraphs[0].segments.map((s) => s.text).join("");
  };
  const cover = { w: 10, h: 2.61, fontSize: 60 }, page = { w: 11.5, h: 1.45, fontSize: 44 }; // Office の標準のテンプレート
  expect(drawn("日本語の標準テンプレート", cover)).toBe("日本語の\n標準テンプレート");
  expect(drawn("1. 箇条書きがスライドの幅いっぱいに入っている", page)).toBe("1. 箇条書きがスライドの\n幅いっぱいに入っている");
  expect(drawn("まとめ", page)).toBe("まとめ");
});

describe("real-bold", () => {
  it("太字の字形が別の名前にある書体だけを替える", () => {
    expect(["Yu Gothic Medium", "游ゴシック Medium", "Yu Gothic", "Meiryo"].map(boldFace)).toEqual(["Yu Gothic", "游ゴシック", "Yu Gothic", "Meiryo"]);
  });
  it("太字の文字だけを替え、太字でない文字と他の書体は変えない", () => {
    const run = (b: string, face: string) => `<a:rPr${b}><a:latin typeface="${face}"/><a:ea typeface="${face}"/></a:rPr>`;
    expect(withRealBold(run(' b="1"', "Yu Gothic Medium"))).toBe(run(' b="1"', "Yu Gothic"));
    for (const same of [run("", "Yu Gothic Medium"), run(' b="0"', "Yu Gothic Medium"), run(' b="1"', "Meiryo")]) expect(withRealBold(same)).toBe(same);
    const medium = { latin: "Arial", ea: "Yu Gothic Medium" };
    expect(withRealBold('<a:rPr b="1"><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/></a:rPr>', medium)).toBe('<a:rPr b="1"><a:latin typeface="+mn-lt"/><a:ea typeface="Yu Gothic"/></a:rPr>');
  });
});
