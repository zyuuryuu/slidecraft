/**
 * panel-settle.test.tsx — 内容の少ない比較・数値・手順の面: 文字を最大 1.25 倍まで大きくし、残りの空きを余白と行の間に配る。
 * 同梱 6 本のファイルそのものを読み、書き出しとプレビューが同じ大きさで描くことまで確かめる。
 */
import React from "react";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTemplate, type LayoutInfo } from "../src/engine/template-loader";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { MAX_ENLARGE } from "../src/engine/panel-settle";
import { parseMd } from "../src/engine/md-parser";
import { generatePptx } from "../src/engine/placeholder-filler";
import { SlideCard } from "../src/components/SlidePreview";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const COMPARE = "Compare.2Option.Versus", KPI = "KPI.3Value.Equal", STEPS = "Process.3Step.Sequential";
const cells = (mark: string, rows: [string, string[]][]) => rows.map(([h, items]) => `<!-- ${mark} -->\n### ${h}\n${items.map((t) => `- ${t}`).join("\n")}`).join("\n\n");
const compare = (a: string[], b: string[]) => `${cells("before", [["導入前", a]])}\n\n${cells("after", [["導入後", b]])}`;
const page = (name: string, body: string) => parseMd(`<!-- slide: ${name} -->\n# 題名\n\n${body}`).slides[0];
const SHORT: Record<string, string> = {
  [COMPARE]: compare(["転記に月 12 時間", "承認に最長 5 日"], ["転記は自動", "承認は当日"]),
  [KPI]: cells("kpi", [["削減", ["384 時間", "年間の合計"]], ["承認", ["1 日", "今は 3 日"]], ["差し戻し", ["−75%", "入力時に確認"]]]),
  [STEPS]: cells("step", [["試す", ["営業部で 2 か月"]], ["直す", ["意見を集めて調整"]], ["広げる", ["全 10 部署へ"]]]),
};
const ROWS: Record<string, RegExp[]> = {
  [COMPARE]: [/^OptionLabel/, /^OptionContent/], [KPI]: [/^Value/, /^Label/], [STEPS]: [/^StepNumber/, /^StepName/, /^Step\d/],
};
const inRow = (l: LayoutInfo, re: RegExp) => l.placeholders.filter((p) => re.test(p.name));

describe.each(FILES)("%s", (file) => {
  const bytes = new Uint8Array(readFileSync(resolve(DIR, file)));

  it.each([COMPARE, KPI, STEPS])("%s: 並ぶ面は同じ大きさと高さで、1.25 倍を超えず、下端は面の中に収まる", async (name) => {
    const t = await loadTemplate(bytes);
    const raw = t.layouts.find((l) => l.name === name)!;
    const drawn = findSlideLayout(t, page(name, SHORT[name]), name)!;
    const panelBottom = Math.min(...raw.decorations!.filter((d) => d.panelXml).map((d) => d.y + d.h));
    let grown = 0;
    for (const re of ROWS[name]) {
      const row = inRow(drawn, re), base = inRow(raw, re);
      expect(new Set(row.map((p) => p.style.fontSize)).size).toBe(1);
      expect(new Set(row.map((p) => p.style.y.toFixed(4))).size).toBe(1);
      const scale = row[0].style.fontSize / base[0].style.fontSize;
      expect(scale).toBeGreaterThanOrEqual(1);
      expect(scale).toBeLessThanOrEqual(MAX_ENLARGE);
      if (scale > 1) grown++;
      expect(row[0].style.y).toBeGreaterThan(base[0].style.y);
      for (const p of row) expect(p.style.y + p.style.h).toBeLessThanOrEqual(panelBottom + 0.001);
    }
    // 左の帯の型の手順は、見出しがもう題名と同じ大きさで、本文は 1 行のまま大きくできる幅が無い。
    const sidebar = /Pitch|マガジン/.test(file);
    if (!(sidebar && name === STEPS)) expect(grown).toBeGreaterThan(0);
    const title = raw.placeholders.find((p) => p.name === "SlideTitle.Header")!.style.fontSize;
    if (name !== KPI) expect(inRow(drawn, ROWS[name].at(-2)!)[0].style.fontSize).toBeLessThanOrEqual(title);
    const [heading, body] = ROWS[name].slice(-2).map((re) => inRow(drawn, re)[0].style.fontSize);
    expect(heading).toBeGreaterThan(body * 1.1);
  });

  it("大きくした文字を、書き出しとプレビューが同じ大きさで描く", async () => {
    const t = await loadTemplate(bytes);
    const slide = page(COMPARE, SHORT[COMPARE]);
    const layout = findSlideLayout(t, slide, COMPARE)!;
    const pt = inRow(layout, /^OptionContent1/)[0].style.fontSize;
    const xml = await (await JSZip.loadAsync(await generatePptx({ slides: [slide] } as Parameters<typeof generatePptx>[0], t))).file("ppt/slides/slide1.xml")!.async("string");
    expect(xml.slice(0, xml.indexOf("転記に")).match(/ sz="(\d+)"/g)!.pop()).toBe(` sz="${pt * 100}"`);
    const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={0} layout={layout} scale={72} exportMode />);
    expect(html).toMatch(new RegExp(`font-size:${pt}px[^>]*>(?:(?!font-size).)*転記に`));
  });

  it("中身の多い面・入れ子のある面・カードと箇条書きのページは、文字の大きさを変えない", async () => {
    const t = await loadTemplate(bytes);
    const many = Array.from({ length: 6 }, (_, i) => `入力の手間を減らすために見直す項目の ${i + 1} つ目`);
    const same = (name: string, body: string) => {
      const drawn = findSlideLayout(t, page(name, body), name)!;
      const raw = t.layouts.find((l) => l.name === name)!;
      expect(drawn.placeholders.map((p) => p.style.fontSize)).toEqual(raw.placeholders.map((p) => p.style.fontSize));
    };
    same(COMPARE, compare(many, many));
    same(COMPARE, compare(["転記\n  - 手作業"], ["自動"]));
    if (t.layouts.some((l) => l.name === "Summary.3Block.Equal")) same("Summary.3Block.Equal", cells("card", [["一", ["短い"]], ["二", ["短い"]], ["三", ["短い"]]]));
    same("Content.1Body.Single", "- 短い\n- 短い");
  });

  it("比べる 2 つの見出しは、後ろのほうが弱い色にならない", async () => {
    const t = await loadTemplate(bytes);
    const [a, b] = inRow(t.layouts.find((l) => l.name === COMPARE)!, /^OptionLabel/).map((p) => p.style.fontColor);
    if (file.includes("Executive")) expect(b).toBe(a); // 第 2 の強調色が灰色の配色
    expect(b).toBeTruthy();
  });
});
