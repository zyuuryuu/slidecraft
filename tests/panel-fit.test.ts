/**
 * panel-fit.test.ts — 面（比較・カード・数値・手順の下地）が中身の高さに合い、結論は面のすぐ下の帯に載る。画像だけの
 * スライドは、画像が本文の枠まで広がる。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { loadTemplate, type LayoutInfo, type TemplateData } from "../src/engine/template-loader";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { fitPanels, slidePanelXml } from "../src/engine/panel-fit";
import { bodyTextHeightPt } from "../src/engine/text-fit";
import { parseMd } from "../src/engine/md-parser";
import * as S from "../src/mcp/session";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const bytesOf = (f: string) => new Uint8Array(readFileSync(resolve(DIR, f)));
const wrap = (body: string) => `# 表紙\n\n---\n\n${body}\n\n---\n\n# 次\n\n- 終わり`;
const slideOf = (body: string) => parseMd(wrap(body)).slides[1];
const items = (n: number) => Array.from({ length: n }, (_, i) => `- 項目${i + 1}`).join("\n");
const compare = (n: number, extra = "") => `<!-- slide: Compare.2Option.Versus -->\n# 比べる\n\n<!-- compare -->\n### 導入前\n${items(n)}\n\n<!-- compare -->\n### 導入後\n${items(2)}${extra}`;
const NAME = "Compare.2Option.Versus";
const ph = (l: LayoutInfo, name: string) => l.placeholders.find((p) => p.name === name)!;
const bottom = (b: { y: number; h: number }) => b.y + b.h;
const at = (t: TemplateData, body: string, name = NAME) => findSlideLayout(t, slideOf(body), name)!;
const panelsOf = (l: LayoutInfo) => l.decorations!.filter((d) => d.panelXml);

describe.each(FILES)("%s", (file) => {
  it("少ない箇条書きの面は低いまま、多いときは中身に合わせて伸び、文字は面の内側にある", async () => {
    const t = await loadTemplate(bytesOf(file));
    const raw = t.layouts.find((l) => l.name === NAME)!;
    const base = panelsOf(raw);
    expect(base).toHaveLength(2);
    expect(at(t, compare(2)).slidePanels).toBeUndefined();
    const many = file.includes("公文書") ? 8 : file.includes("Executive") ? 6 : 7; // 面いっぱいに近い数
    const long = at(t, compare(many));
    expect(long.slidePanels).toHaveLength(2);
    const [a, b] = long.slidePanels!;
    expect(bottom(a)).toBeCloseTo(bottom(b), 6);
    expect(bottom(a)).toBeGreaterThan(bottom(base[0]));
    for (const l of [at(t, compare(2)), long]) {
      const panel = l.slidePanels?.[0] ?? base[0];
      for (const n of ["OptionContent1.Left", "OptionContent2.Right"]) expect(bottom(ph(l, n).style)).toBeLessThan(bottom(panel));
      const body = ph(l, "OptionContent1.Left");
      const paras = parseMd(items(l === long ? many : 2)).slides[0].placeholders.find((p) => p.idx === "1")!.paragraphs;
      expect(bodyTextHeightPt(paras, body.style) / 72).toBeLessThanOrEqual(body.style.h - 0.2 + 1e-6);
    }
  });

  it("比較の見出しは、本文より大きい", async () => {
    const raw = (await loadTemplate(bytesOf(file))).layouts.find((l) => l.name === NAME)!;
    const heading = raw.placeholders.filter((p) => /^Option(Label|Name|Title)|OptionLabel/.test(p.name));
    expect(heading.length).toBeGreaterThan(0);
    for (const h of heading) expect(h.style.fontSize).toBeGreaterThanOrEqual(ph(raw, "OptionContent1.Left").style.fontSize * 1.1);
  });

  it("今の手順を囲む枠のもとになる手順の本文の枠は、中身の高さに縮む", async () => {
    const t = await loadTemplate(bytesOf(file));
    const raw = t.layouts.find((l) => l.name === "Process.4Step.Sequential")!;
    if (panelsOf(raw).length > 0) return; // 面やカードに載る型は、面が高さを決める
    const l = at(t, `# 進め方\n\n${[1, 2, 3, 4].map((i) => `<!-- step -->\n### 手順${i}\n- 本文`).join("\n\n")}`, raw.name);
    const [short, tall] = [l, raw].map((x) => x.placeholders.find((p) => p.idx === "1")!.style.h);
    expect(short).toBeLessThan(tall / 2);
  });

  it("画像だけのスライドは、画像の枠が本文の枠まで広がる。文があれば変えない", async () => {
    const t = await loadTemplate(bytesOf(file));
    const name = "Media.1Body+1Image";
    const raw = t.layouts.find((l) => l.name === name);
    if (!raw) return; // Campaign には無い
    const frame = (l: LayoutInfo) => l.placeholders.find((p) => p.type === "pic")!.style;
    const img = "![](data:image/png;base64,iVBORw0KGgo=)";
    const solo = frame(at(t, `<!-- slide: ${name} -->\n# 写真\n\n${img}`, name));
    expect(solo.w).toBeGreaterThan(frame(raw).w * 1.3);
    expect(solo.x).toBeLessThan(frame(raw).x);
    expect(frame(at(t, `<!-- slide: ${name} -->\n# 写真\n\n- 説明の文\n\n${img}`, name)).w).toBeLessThan(solo.w);
  });
});

it("伸ばした面は、書き出した PPTX でもスライドの文字より背面に、レイアウトと同じ塗りで描かれる", async () => {
  const file = FILES.find((f) => f.includes("技術報告"))!;
  const s = S.createSession(null);
  await S.newProject(s, bytesOf(file), wrap(compare(8)));
  const xml = await (await JSZip.loadAsync((await S.exportPptxBytes(s, "skip")).bytes)).file("ppt/slides/slide2.xml")!.async("string");
  const names = [...xml.matchAll(/<p:cNvPr id="(\d+)" name="([^"]*)"/g)].slice(1);
  expect(names.slice(0, 2).every((m) => m[2].startsWith("Panel"))).toBe(true);
  expect(new Set(names.map((m) => m[1])).size).toBe(names.length);
  const l = at(await loadTemplate(bytesOf(file)), compare(8));
  expect(slidePanelXml(9, l.slidePanels![0])).toContain(/<a:solidFill>[\s\S]*?<\/a:solidFill>/.exec(l.slidePanels![0].panelXml!)![0]);
  expect(fitPanels(slideOf(compare(8)), l)).toBe(l); // 2 度目は何もしない
});

it("カードの下の結論は、面のすぐ下の淡い帯に載る", async () => {
  const t = await loadTemplate(bytesOf(FILES.find((f) => f.includes("技術報告"))!));
  const raw = t.layouts.find((l) => l.placeholders.some((p) => p.name === "Callout.Bottom") && panelsOf(l).length > 0)!;
  const cards = [1, 2, 3].map((i) => `<!-- card -->\n### 案${i}\n- 本文`).join("\n\n");
  const l = at(t, `<!-- slide: ${raw.name} -->\n# 三つの案\n\n${cards}\n\nTakeaway: 案 1 から始める`, raw.name);
  const callout = ph(l, "Callout.Bottom").style;
  const band = l.slidePanels!.find((d) => !d.panelXml && d.w > 5)!;
  expect(callout.y).toBeGreaterThan(bottom(panelsOf(raw)[0]));
  expect(callout.y).toBeLessThan(bottom(panelsOf(raw)[0]) + 0.5);
  expect([band.y, band.h]).toEqual([callout.y, callout.h]);
});

it("以前のテンプレート（面に印が無い）では、同じ layout を返す", async () => {
  const t = await loadTemplate(readFileSync(resolve(__dirname, "fixtures/templates/報告書テンプレート_全レイアウト見本.pptx")));
  for (const layout of t.layouts) expect(fitPanels(slideOf(compare(8)), layout)).toBe(layout);
});
