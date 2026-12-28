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
import { parseMd } from "../src/engine/md-parser";
import { baseLineFactor } from "../src/engine/list-indent";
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
      expect(name.style.fontColor).not.toBe(body.style.fontColor);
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

  it("手順名と本文と番号は同じ量だけ下がる（カードに載る Executive は動かない）", async () => {
    const t = await load(f);
    const raw = t.layouts.find((l) => l.name === "Process.3Step.Sequential")!;
    const moved = findSlideLayout(t, parseMd(md(3)).slides[0], raw.name)!;
    const dy = raw.placeholders.filter((p) => p.name.startsWith("Step")).map((p) => moved.placeholders.find((q) => q.idx === p.idx)!.style.y - p.style.y);
    expect(Math.max(...dy) - Math.min(...dy)).toBeLessThan(0.001);
    const roomy = raw.placeholders.some((p) => baseLineFactor(p.style.levelSpacing) > 1);
    expect(roomy).toBe(true);
    if (!f.includes("Executive")) expect(dy[0]).toBeGreaterThan(0.2);
    else expect(dy[0]).toBe(0);
  });
});
