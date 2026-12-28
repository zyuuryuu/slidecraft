/**
 * number-heading-1276.test.tsx — KPI の項目を「見出しに数字、その下に説明」の順で書いても、数字が数字の枠に、説明が説明の枠に入る。
 * 決まりどおり（見出しが名前、1 行目が数字）の原稿は変わらない。
 */
// @vitest-environment jsdom
import React, { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import "../src/i18n";
import { loadTemplate } from "../src/engine/template-loader";
import { detectGroups, kpiValueSlot } from "../src/engine/group-layout";
import { drawnSlide } from "../src/engine/group-draw";
import { slideBindingPlan } from "../src/engine/group-binding";
import { withNumberHeadings } from "../src/engine/number-heading";
import { kpiValueOverflows } from "../src/engine/kpi-overflow";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import type { SlideIR } from "../src/engine/slide-schema";
import TextFields from "../src/components/slide-form/TextFields";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const DIR = resolve(__dirname, "../public/templates/slide");
const BUNDLED = readdirSync(DIR).filter((f) => f.endsWith(".pptx"));
const load = (f: string) => loadTemplate(new Uint8Array(readFileSync(resolve(DIR, f))));
const page = (items: string[], mark = "kpi", layout?: string): SlideIR => ({
  ...parseMd(`# 期待できる効果\n\n${items.map((i) => `<!-- ${mark} -->\n${i}`).join("\n\n")}\n`).slides[0], ...(layout ? { layout } : {}),
});
const ISSUE = ["### 384 時間\n- 年間、10 部署の合計", "### 1 日\n- 承認まで。今は 3.2 日", "### −75%\n- 差し戻しの件数"];
const NUMBERS = ["384 時間", "1 日", "−75%"], NOTES = ["年間、10 部署の合計", "承認まで。今は 3.2 日", "差し戻しの件数"];

describe.each(BUNDLED)("%s", (file) => {
  it.each(["kpi", "col"])("<!-- %s -->: 数字は数字の枠、説明は同じ組のほかの枠に入り、数字は 1 行に収まる", async (mark) => {
    const t = await load(file);
    const layouts = t.layouts.filter((l) => { const g = detectGroups(l); return g?.kind === "kpi" && g.groups.length === 3; });
    expect(layouts.length).toBeGreaterThan(0);
    for (const layout of layouts) for (const gap of ["", "\n"]) {
      const slide = drawnSlide(page(ISSUE.map((i) => i.replace("\n", `\n${gap}`)), mark, layout.name), layout);
      const plan = slideBindingPlan(slide, layout);
      const text = new Map(plan.assignments.map((a) => [a.placeholder.idx, a.content.content.paragraphs.map((p) => p.segments.map((s) => s.text).join("")).join("/")]));
      const shape = detectGroups(layout)!;
      shape.groups.forEach((g, i) => {
        const box = kpiValueSlot(shape, g, layout)!.phIdx;
        expect(text.get(box), layout.name).toBe(NUMBERS[i]);
        expect(g.filter((s) => s.phIdx !== box && s.role !== "chrome").map((s) => text.get(s.phIdx) ?? "").join(""), layout.name).toBe(NOTES[i]);
      });
      expect(kpiValueOverflows(slide, layout, plan, t.themeFonts)).toEqual([]);
    }
  });
});

describe("会社のテンプレート", () => {
  const fixture = (f: string) => loadTemplate(new Uint8Array(readFileSync(resolve(__dirname, "fixtures/templates", f))));
  it("名前と補足の枠が分かれた数字のレイアウトでも、数字の枠に入る", async () => {
    const t = await fixture("技術報告_スタンダード水色_旧手作り_TemplateOnly.pptx");
    const layouts = t.layouts.filter((l) => { const g = detectGroups(l); return g?.kind === "kpi" && g.groups.length === 3; });
    expect(layouts.length).toBeGreaterThan(0);
    for (const l of layouts) {
      const shape = detectGroups(l)!;
      const at = slideBindingPlan(drawnSlide(page(ISSUE, "kpi", l.name), l), l).assignments;
      shape.groups.forEach((g, i) => expect(JSON.stringify(at.find((a) => a.placeholder.idx === kpiValueSlot(shape, g, l)!.phIdx)?.content.content.paragraphs)).toContain(NUMBERS[i]));
    }
  });
  it("数字のレイアウトが無く図形で描くときも、数字を大きく描く", async () => {
    const t = await fixture("Dirty_AllBody_TemplateOnly.pptx");
    const slide = page(ISSUE);
    const drawn = t.layouts.map((l) => drawnSlide(slide, l)).filter((s) => s.code);
    expect(drawn.length).toBeGreaterThan(0);
    for (const s of drawn) for (const [i, n] of NUMBERS.entries()) {
      expect(s.code!.content).toMatch(new RegExp(`<h2[^>]*>${n}</h2>`));
      expect(s.code!.content).toMatch(new RegExp(`<p[^>]*>${NOTES[i]}</p>`));
    }
  });
});

describe("読み替えるのは、見出しが数字で、下が数字でないときだけ", () => {
  const swapped = (items: string[]) => { const s = page(items); return withNumberHeadings(s) !== s; };
  it.each(["98%\n継続率", "約 3 倍\n処理の速さ", "4.2 億円\n- 売上の見込み", "¥1,200\n1 人あたりの費用", "2 時間 15 分\n会議の平均", "2 週間\n納品まで", "210\n1 日に来る人", "３８４時間\n年間の合計", "384 時間\n10 部署の合計"])("読み替える: %s", (i) => {
    expect(swapped([`### ${i}`])).toBe(true);
  });
  it.each([
    "売上\n4.2 億円", "売上\n\n**4.2 億円**\n\n前年比 +12%", "2026 年度\n4.2 億円", "2026 年度\n過去最高", "1 位\n東京", "30 代\n約半数", "30 代\n3 人に 1 人", "3 年目\n黒字", "12 月\n開始",
    "1 日に来る人\n210", "1 日に来る人\nほぼ倍", "2 泊以上の割合\n40%", "10 GB\n500 円", "98%\n**過去最高**", "5G\n対応", "第 3 四半期\n黒字", "1\n名前だけの番号", "384 時間", "384 時間\n\n\n空行 2 つは数字なしの印",
  ])("読み替えない: %s", (i) => {
    expect(swapped([`### ${i}`])).toBe(false);
  });
  it("見出しも値も数字の項目と並ぶときは、見出しが名前なので変えない", () => {
    expect(swapped(["### 10 GB\n500 円", "### 1 GB\n無料"])).toBe(false);
  });
  it("リポジトリの見本の原稿は、どのページも変わらない", () => {
    const md = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? md(resolve(dir, e.name)) : e.name.endsWith(".md") ? [resolve(dir, e.name)] : []));
    const files = [...md(resolve(__dirname, "../samples")), ...md(resolve(__dirname, "fixtures/templates"))];
    let kpis = 0;
    for (const f of files) for (const s of parseMd(readFileSync(f, "utf8")).slides) {
      if (s.groupKind === "kpi") kpis++;
      expect(withNumberHeadings(s), f).toBe(s);
    }
    expect(kpis).toBeGreaterThan(5);
  });
  it("カード・手順・比較は変えない", () => {
    for (const mark of ["card", "step", "compare"]) { const s = page(ISSUE.slice(0, 2), mark); expect(withNumberHeadings(s)).toBe(s); }
  });
});

describe("フォーム", () => {
  async function open(slide: SlideIR) {
    const t = await load(BUNDLED.find((f) => f.startsWith("技術報告"))!);
    const box = document.body.appendChild(document.createElement("div"));
    const root = createRoot(box);
    let now = slide;
    const Host = () => {
      const [s, set] = useState(slide);
      return <TextFields slide={s} layout={t.layouts.find((l) => l.name === "KPI.3Value.Equal")} onChange={(x: SlideIR) => { now = x; set(x); }} onEditMarkdown={() => {}} {...({} as object)} />;
    };
    await act(async () => root.render(<Host />));
    /** 項目 n の 名前・数値・補足。 */
    const fields = (n: number) => [...box.querySelectorAll(`[data-notation=group][data-idx="${n}"]`)[0].querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input[type=text],textarea")];
    return {
      values: (n: number) => fields(n).map((f) => f.value.replace(/^• /, "")),
      type: async (n: number, k: number, text: string) => act(async () => {
        const el = fields(n)[k];
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, text);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }),
      md: () => serializeMd({ slides: [now] } as Parameters<typeof serializeMd>[0], t),
      close: async () => { await act(async () => root.unmount()); box.remove(); },
    };
  }

  it.each(["kpi", "col"])("<!-- %s -->: 描いたとおりの欄に出て、直しても書いた順のまま", async (mark) => {
    const f = await open(page(ISSUE, mark, "KPI.3Value.Equal"));
    expect(f.values(1)).toEqual(["", "384 時間", "年間、10 部署の合計"]);
    await f.type(1, 1, "");
    await f.type(1, 1, "400 時間");
    await f.type(1, 2, "• 年間の合計");
    expect(f.values(1)).toEqual(["", "400 時間", "年間の合計"]);
    expect(f.md()).toContain("### 400 時間\n- 年間の合計");
    await f.type(1, 0, "減る");
    await f.type(1, 0, "減る時間");
    expect(f.values(1)).toEqual(["減る時間", "400 時間", "年間の合計"]);
    expect(f.md()).toContain("### 減る時間\n400 時間\n- 年間の合計");
    expect(f.values(2)).toEqual(["", "1 日", "承認まで。今は 3.2 日"]);
    await f.close();
  });

  it("数字で始まる名前を打っている途中で、文字がほかの欄へ動かない", async () => {
    const f = await open(page(["### 名前\n低い\n- 補足", "### 別\n高い"], "kpi", "KPI.3Value.Equal"));
    for (const text of ["", "3", "3 年", "3 年の解約率"]) {
      await f.type(1, 0, text);
      expect(f.values(1)).toEqual([text, "低い", "補足"]);
    }
    await f.close();
  });
});
