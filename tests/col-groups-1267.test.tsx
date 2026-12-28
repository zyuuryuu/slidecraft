/**
 * col-groups-1267.test.tsx — 比較・カード・数値・手順のレイアウトを名前で指定し、中身を `<!-- col -->` で区切ったスライド。
 * どの列も自分の列の枠に入る（内蔵 6 本と、会社のテンプレートを模した手作りの見本）。
 */
// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import "../src/i18n";
import { loadTemplate, type LayoutInfo, type TemplateData } from "../src/engine/template-loader";
import { detectGroups } from "../src/engine/group-layout";
import { columnsAsGroups } from "../src/engine/col-groups";
import { drawnSlide } from "../src/engine/group-draw";
import { slideBindingPlan } from "../src/engine/group-binding";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { generatePptx } from "../src/engine/placeholder-filler";
import type { SlideIR } from "../src/engine/slide-schema";
import { SlideCard } from "../src/components/SlidePreview";
import TextFields from "../src/components/slide-form/TextFields";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const PUBLIC = resolve(__dirname, "../public/templates/slide"), FIXTURES = resolve(__dirname, "fixtures/templates");
const pptx = (dir: string, re = /./) => readdirSync(dir).filter((f) => f.endsWith(".pptx") && re.test(f)).map((f) => [f, resolve(dir, f)] as const);
const FILES = [...pptx(PUBLIC), ...pptx(FIXTURES, /旧手作り_TemplateOnly|Midnight_Executive_30_TemplateOnly/)];
const LETTERS = "甲乙丙丁戊己";
const cols = (n: number, mark = "col") => Array.from({ length: n }, (_, i) => `<!-- ${mark} -->\n### 見出し${LETTERS[i]}\n- 中身${LETTERS[i]}`).join("\n\n");
const page = (layout: string, body: string): SlideIR => ({ ...parseMd(`# 題名\n\n${body}`).slides[0], layout });
/** 見出しと本文の枠を持つ組が 2 つ以上並ぶレイアウト。 */
const grouped = (t: TemplateData) => t.layouts.flatMap((l) => {
  const g = detectGroups(l);
  return g && g.groups.length > 1 && g.groups[0].filter((s) => s.role !== "picture" && s.role !== "chrome").length > 1 ? [{ l, g }] : [];
});
const textAt = (slide: SlideIR, layout: LayoutInfo) => new Map(slideBindingPlan(drawnSlide(slide, layout), layout).assignments
  .map((a) => [a.placeholder.idx, a.content.content.paragraphs.map((p) => p.segments.map((s) => s.text).join("")).join("/")] as const));
const slideXml = async (slide: SlideIR, t: TemplateData) =>
  (await JSZip.loadAsync(await generatePptx({ slides: [slide] } as Parameters<typeof generatePptx>[0], t))).file("ppt/slides/slide1.xml")!.async("string");

describe.each(FILES)("%s", (_name, path) => {
  const bytes = new Uint8Array(readFileSync(path));

  it("組の数だけの列も、それより少ない列も、自分の列の枠に入る", async () => {
    const t = await loadTemplate(bytes);
    const layouts = grouped(t);
    expect(layouts.length).toBeGreaterThan(0);
    for (const { l, g } of layouts) for (let n = 2; n <= g.groups.length; n++) {
      const text = textAt(page(l.name, cols(n)), l);
      for (let i = 0; i < n; i++) {
        const own = g.groups[i].filter((s) => s.role !== "chrome").map((s) => text.get(s.phIdx) ?? "").join("|");
        expect(own, `${l.name} ${n} 列の ${i + 1} 列目`).toContain(`見出し${LETTERS[i]}`);
        expect(own, `${l.name} ${n} 列の ${i + 1} 列目`).toContain(`中身${LETTERS[i]}`);
        for (const other of LETTERS.replace(LETTERS[i], "")) expect(own).not.toContain(`中身${other}`);
      }
    }
  });

  it("書き出しは、同じ形の印（compare・card・kpi・step）で書いたものと同じ", async () => {
    const t = await loadTemplate(bytes);
    for (const { l, g } of grouped(t)) {
      const [plain, marked] = [page(l.name, cols(g.groups.length)), page(l.name, cols(g.groups.length, g.kind))];
      expect(plain.groupKind).toBeUndefined();
      expect(await slideXml(plain, t), l.name).toBe(await slideXml(marked, t));
    }
  }, 30_000);

  it("枠の数だけ区切った原稿（見出しの列と本文の列）と、組より多い列は変えない", async () => {
    const t = await loadTemplate(bytes);
    for (const { l, g } of grouped(t)) {
      const perBox = page(l.name, "<!-- col -->\n導入前\n\n<!-- col -->\n- 転記に 12 時間\n\n<!-- col -->\n導入後\n\n<!-- col -->\n- 転記は自動");
      expect(columnsAsGroups(perBox, l)).toBe(perBox);
      const many = page(l.name, cols(g.groups.length + 1));
      expect(columnsAsGroups(many, l)).toBe(many);
    }
    for (const l of t.layouts.filter((x) => !detectGroups(x))) {
      const s = page(l.name, cols(2));
      expect(columnsAsGroups(s, l)).toBe(s);
    }
  });
});

describe("内蔵の技術報告", () => {
  const load = () => loadTemplate(new Uint8Array(readFileSync(FILES.find(([f]) => f === "技術報告_スタンダード水色_TemplateOnly.pptx")![1])));
  const NAME = "Compare.2Option.Versus";

  it("プレビューも右の列に描き、Markdown は <!-- col --> のまま", async () => {
    const t = await load();
    const slide = page(NAME, cols(2));
    const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={0} layout={findSlideLayout(t, slide, NAME)!} scale={72} exportMode />);
    for (const s of ["見出し甲", "中身甲", "見出し乙", "中身乙"]) expect(html).toContain(s);
    const md = serializeMd({ slides: [slide] } as Parameters<typeof serializeMd>[0], t);
    expect(md.match(/<!-- col -->/g)).toHaveLength(2);
    expect(md).not.toContain("<!-- compare -->");
  });

  it("列の中の図は、その列の枠に入る", async () => {
    const t = await load();
    const slide = page(NAME, "<!-- col -->\n### 見出し甲\n- 中身甲\n\n<!-- col -->\n### 見出し乙\n\n```diagram\ntype: pie\nnodes:\n  - {id: a, label: A, value: 1}\n  - {id: b, label: B, value: 2}\n```");
    const l = t.layouts.find((x) => x.name === NAME)!;
    const text = textAt(slide, l);
    const at = (name: string) => text.get(l.placeholders.find((p) => p.name === name)!.idx);
    expect(at("OptionLabel1.Left")).toBe("見出し甲");
    expect(at("OptionContent1.Left")).toBe("中身甲");
    expect(at("OptionLabel2.Right")).toBe("見出し乙");
  });

  it("フォームは列ごとの欄を出し、直しても <!-- col --> のスライドのまま", async () => {
    const t = await load();
    const slide = page(NAME, cols(2));
    const box = document.body.appendChild(document.createElement("div"));
    const root = createRoot(box);
    let saved: SlideIR | undefined;
    await act(async () => root.render(<TextFields slide={slide} layout={findSlideLayout(t, slide, NAME)} onChange={(s: SlideIR) => { saved = s; }} onEditMarkdown={() => {}} {...({} as object)} />));
    const inputs = [...box.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=checkbox]),textarea")];
    const head = inputs.find((i) => i.value === "見出し乙")!;
    expect(head).toBeDefined();
    expect(box.querySelectorAll("input[type=checkbox]")).toHaveLength(0); // 印は <!-- col --> では書けない
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(head), "value")!.set!.call(head, "直した見出し");
      head.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(saved?.groupKind).toBeUndefined();
    expect(JSON.stringify(saved!.placeholders.find((p) => p.idx === "2"))).toContain("直した見出し");
    expect(JSON.stringify(saved!.placeholders.find((p) => p.idx === "1"))).toBe(JSON.stringify(slide.placeholders.find((p) => p.idx === "1")));
    await act(async () => root.unmount());
    box.remove();
  });
});
