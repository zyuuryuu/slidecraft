/**
 * process-steps-975.test.tsx — #975: 手順（3・4 段）を番号つき矢印の列にし、手順名を本文と見分けられるようにする。
 * 同梱 6 本のファイルそのものを読み、書き出しとプレビューの両方で確かめる。
 */
import React from "react";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTemplate } from "../src/engine/template-loader";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { detectGroups } from "../src/engine/group-layout";
import { groupCellOverlay } from "../src/engine/group-binding";
import { parseMd } from "../src/engine/md-parser";
import { SlideCard } from "../src/components/SlidePreview";
import * as S from "../src/mcp/session";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const load = (f: string) => loadTemplate(new Uint8Array(readFileSync(resolve(DIR, f))));
const md = (n: number, current = 0) => `# 進め方\n\n${Array.from({ length: n }, (_, i) => `<!-- step${i + 1 === current ? " *" : ""} -->\n### 手順名${i + 1}\n- 本文${i + 1}`).join("\n\n")}`;
const arrows = (s: string) => (s.match(/prst="homePlate"/g) ?? []).length;

it("対象は同梱の 6 本", () => expect(FILES).toHaveLength(6));

describe.each(FILES)("%s", (f) => {
  it.each([3, 4])("%i 段: 番号の矢印・手順名・本文が 1 列に並び、本文の idx は 1〜N のまま", async (n) => {
    const layout = (await load(f)).layouts.find((l) => l.name === `Process.${n}Step.Sequential`)!;
    const shape = detectGroups(layout)!;
    expect(shape.kind).toBe("step");
    expect(shape.groups.map((g) => g.map((s) => s.role))).toEqual(Array.from({ length: n }, () => ["chrome", "heading", "body"]));
    expect(shape.groups.map((g) => g[2].phIdx)).toEqual(Array.from({ length: n }, (_, i) => String(i + 1)));
    const ph = (idx: string) => layout.placeholders.find((p) => p.idx === idx)!;
    for (const [num, name, body] of shape.groups.map((g) => g.map((s) => ph(s.phIdx)))) {
      expect(num.badge?.prst).toBe("homePlate");
      expect(num.badge!.text).not.toBe(num.badge!.fill);
      expect(num.shapeXml.split("</p:spPr>")[0]).not.toMatch(/<a:solidFill>|<a:prstGeom/); // 書くとレイアウトの枠まで描くアプリがある（step-badge.ts）
      expect([name.style.bold, body.style.bold]).toEqual([true, false]);
      expect(name.style.fontSize).toBeGreaterThan(body.style.fontSize * 1.1);
      // Magazine の朱色は淡い面の上で 4.5:1 に届かないので、3 段の手順名は本文の色で書く（色は番号の矢印に残る）
      if (!(f.includes("マガジン") && n === 3)) expect(name.style.fontColor).not.toBe(body.style.fontColor);
      expect(body.shapeXml).not.toMatch(/<a:latin|<a:ea/); // 書体はテーマから継承する
      // 太字の手順名と番号だけは、太字のある書体を名指しする（本文の Yu Gothic Medium には太字が無い・real-bold.ts）
      for (const xml of [name.shapeXml, num.shapeXml]) expect(xml).toContain('<a:ea typeface="Yu Gothic"');
      expect(name.shapeXml + num.shapeXml).not.toMatch(/typeface="[^"]*Medium"/);
      expect(num.style.y + num.style.h).toBeLessThanOrEqual(name.style.y);
      expect(name.style.y + name.style.h).toBeLessThanOrEqual(body.style.y + 0.001);
    }
  });

  it.each([2, 3, 4])("手順 %i 個: 書き出しとプレビューに、手順の数だけ番号つき矢印が出る", async (n) => {
    const t = await load(f);
    const session = S.createSession(null);
    await S.newProject(session, new Uint8Array(readFileSync(resolve(DIR, f))), md(n));
    const deck = S.getDeck(session);
    const zip = await JSZip.loadAsync((await S.exportPptxBytes(session, "skip")).bytes);
    const xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
    expect(arrows(xml)).toBe(n);
    expect((xml.match(/prst="homePlate"><a:avLst\/><\/a:prstGeom><a:solidFill><a:schemeClr val="accent1"/g) ?? []).length).toBe(n);
    expect([...xml.matchAll(/name="StepNumber\d"[\s\S]*?<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1])).toEqual(Array.from({ length: n }, (_, i) => String(i + 1)));
    for (let i = 1; i <= n; i++) { expect(xml).toContain(`手順名${i}`); expect(xml).toContain(`本文${i}`); }

    const layout = findSlideLayout(t, deck.slides[0], `Process.${n === 4 ? 4 : 3}Step.Sequential`)!;
    const html = renderToStaticMarkup(<SlideCard slide={deck.slides[0]} slideIndex={0} layout={layout} masterBgColor="FFFFFF" scale={72} active={false} />);
    expect((html.match(/<polygon points="0,0 /g) ?? []).length).toBe(n);
  });

  it("いまの手順の囲み線は、面を外側から囲む（面の途中に線が入らない）", async () => {
    const t = await load(f);
    const slide = parseMd(md(3, 2)).slides[0];
    const layout = findSlideLayout(t, slide, "Process.3Step.Sequential")!;
    const [frame] = groupCellOverlay(slide, layout).frames;
    const panel = layout.decorations!.filter((d) => d.panelXml).sort((a, b) => a.x - b.x)[1];
    expect(frame.y).toBeLessThan(panel.y);
    expect(frame.y + frame.h).toBeGreaterThan(panel.y + panel.h);
    expect(frame.x).toBeLessThan(panel.x);
    expect(frame.x + frame.w).toBeGreaterThan(panel.x + panel.w);
  });

  it("手順の組は、面が箇条書きのページの本文と同じ高さから始まり、短い中身は並びのまま面の中で下げる", async () => {
    const t = await load(f);
    const raw = t.layouts.find((l) => l.name === "Process.3Step.Sequential")!;
    const drawn = findSlideLayout(t, parseMd(md(3)).slides[0], raw.name)!;
    const down = (name: string) => { const y = (l: typeof raw) => l.placeholders.find((q) => q.name === name)!.style.y; return y(drawn) - y(raw); };
    for (const name of ["StepNumber", "StepName", "Step"]) {
      expect(down(`${name}2`)).toBeCloseTo(down(`${name}1`), 6);
      expect(down(`${name}3`)).toBeCloseTo(down(`${name}1`), 6);
      expect(down(`${name}1`)).toBeGreaterThan(0);
    }
    expect(drawn.slidePanels).toBeUndefined(); // 面そのものは動かさず、伸ばさない
    const body = t.layouts.find((l) => l.name === "Content.1Body.Single")!.placeholders.find((p) => p.name === "Body.Center")!.style;
    const top = Math.min(...raw.decorations!.filter((d) => d.panelXml).map((d) => d.y));
    expect(Math.abs(top - body.y)).toBeLessThan(0.15); // カードに載る Executive は、本文がカードの内側にある分だけ違う
  });
});
