// @vitest-environment jsdom
/**
 * form-notation-coverage-989.test.tsx — #989 方針 1 / #991: AI が書ける記法は、すべてスライドのフォームに
 * 「編集欄」か「案内（Markdown で編集）」が出る。黙って隠れるものを作らない。
 *
 *  1. 対応表（engine/slide-notations）が、SlideIR・図表ブロック・groupKind・指示コメントのすべてを載せている。
 *     記法を足して表に載せないと、型検査（satisfies Record<…>）とここの両方で落ちる。
 *  2. 全記法にサンプルがあり、フォームがその記法の要素（data-notation）を出す。
 *  3. 案内のボタンは Markdown に切り替え、カーソルをその部分に置く。フォームを開いて押すだけでは
 *     deck は変わらない（onChange を 1 度も呼ばない）。
 * 後続（#989 方針 2・#990・#992・#993）は案内を編集欄に替えるだけなら、このテストを変えなくてよい。
 */
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import en from "../src/i18n/locales/en.json";
import SlideEditPane, { type SlideEditView } from "../src/components/SlideEditPane";
import { loadTemplate, autoSelectLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { DIRECTIVE_COMMENT_RE } from "../src/engine/md-comments";
import { FIELD_ROWS } from "../src/engine/field-rows";
import { SlideIRSchema, FigureBlockSchema, type SlideIR } from "../src/engine/slide-schema";
import {
  SLIDE_FIELD_NOTATIONS, GROUP_KIND_NOTATION, FIGURE_FIELD_NOTATION, DIRECTIVE_NOTATION,
  slideNotations, notationOffset, type NotationId, type NotationUse,
} from "../src/engine/slide-notations";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const TABLE = "| 項目 | 値 |\n|---|---|\n| 売上 | 120 |\n| 原価 | 80 |";
const DIAGRAM = "```diagram\ntype: flowchart\nnodes:\n  - id: a\n    label: 受付\n  - id: b\n    label: 完了\nedges:\n  - from: a\n    to: b\n```";
const MERMAID = "```mermaid\ngitGraph\n  commit\n  commit\n```"; // DiagramSpec に直せない種類（直せるものは読み取りで diagram になる）
const LAYOUT = '```layout\n<div style="display:flex; gap:12px"><div><h3>速い</h3><p>一瞬</p></div><div><h3>安い</h3><p>無料</p></div></div>\n```';

/** 記法ごとのサンプルと、案内を押したときカーソルの直後に来る文字（編集欄がある記法は無し）。 */
const SAMPLES: Record<NotationId, { md: string; at?: string }> = {
  layoutPin: { md: "<!-- slide: Content.1Body.Single -->\n# T\n\n- 本文" },
  text: { md: "# T\n\n- 本文" },
  fieldRow: { md: "# T\n\n- 本文\n\nTakeaway: 結論\nSource: 出典元\nKicker: 小見出し\nSticker: 試案\nTracker: on", at: "Tracker: on" },
  group: { md: "# T\n\n<!-- kpi -->\n### 売上\n120\n\n<!-- kpi -->\n### 利益\n40" },
  diagram: { md: `# T\n\n${DIAGRAM}` },
  mermaid: { md: `# T\n\n${MERMAID}` },
  table: { md: `# T\n\n${TABLE}`, at: "| 項目 | 値 |" },
  highlight: { md: `# T\n\n${TABLE}\n<!-- highlight: col=2 accent2 -->`, at: "<!-- highlight: col=2 accent2 -->" },
  code: { md: "# T\n\n```python\nprint(1)\n```", at: "print(1)" },
  layoutBlock: { md: `# T\n\n${LAYOUT}`, at: "<div style=" },
  image: { md: `# T\n\n![画面](${PNG})` },
  marks: { md: `# T\n\n${TABLE}\n<!-- mark: circle cell=2,2 "未達" -->`, at: "<!-- mark: circle cell=2,2" },
  arrange: { md: `# T\n\n<!-- arrange: stack -->\n\n- 本文\n\n${TABLE}`, at: "<!-- arrange: stack -->" },
  columnWidths: { md: "# T\n\n<!-- col width=60% -->\n- 左\n\n<!-- col -->\n- 右", at: "<!-- col width=60% -->" },
  section: { md: "<!-- section -->\n# 第 1 章", at: "<!-- section -->" },
  statement: { md: "<!-- statement -->\n# T\n\n大きな 1 文", at: "<!-- statement -->" },
  quote: { md: "<!-- quote -->\n# T\n\n引用文\n\n— 誰か", at: "<!-- quote -->" },
  currentSteps: { md: "# T\n\n<!-- step -->\n### 設計\n- a\n\n<!-- step * -->\n### 実装\n- b\n\n<!-- step -->\n### 試験\n- c", at: "<!-- step * -->" },
  notes: { md: "# T\n\n- 本文\n\n<!-- note -->\n最初に話すこと\n次に話すこと", at: "最初に話すこと" },
  toc: { md: "<!-- toc -->", at: "<!-- toc -->" },
};

let tpl: TemplateData;
let root: Root | null = null;
beforeAll(async () => {
  await i18n.changeLanguage("ja");
  tpl = await loadTemplate(readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")));
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});

/** App と同じ組み立て: 解決したレイアウトで書き出した Markdown と、その枠を渡す。 */
async function open(slide: SlideIR, templated = true) {
  const catalog = buildCatalog(tpl);
  const name = autoSelectLayout(slide, 1, 3, catalog);
  const layout = templated ? tpl.layouts.find((l) => l.name === name) : undefined;
  const md = templated
    ? serializeMd({ slides: [{ ...slide, layout: name }] }, { catalog, layouts: tpl.layouts })
    : serializeMd({ slides: [slide] });
  const onChange = vi.fn();
  function Host() {
    const [view, setView] = useState<SlideEditView>("form");
    return <SlideEditPane slide={slide} slideKey={0} md={md} view={view} onViewChange={setView} onMdChange={onChange} layout={layout} onChange={onChange} />;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<Host />));
  return { md, onChange };
}
const shownFor = (u: NotationUse) => document.querySelectorAll<HTMLElement>(
  `[data-notation="${u.id}"]${u.figure !== undefined ? `[data-figure="${u.figure}"]` : ""}${u.idx !== undefined ? `[data-idx="${u.idx}"]` : ""}`,
);
/** 使っている記法それぞれに、要素がちょうど 1 つあり、中に押せる/打てるものがある。 */
function expectAllShown(slide: SlideIR) {
  const uses = slideNotations(slide);
  expect(uses.length).toBeGreaterThan(0);
  for (const u of uses) {
    const els = shownFor(u);
    expect(els.length, JSON.stringify(u)).toBe(1);
    const controls = "textarea, input, select, button";
    expect(els[0].matches(controls) || els[0].querySelector(controls), JSON.stringify(u)).toBeTruthy();
  }
}

describe("#991 対応表は記法を 1 つも落とさない", () => {
  it("SlideIR の全項目", () => {
    expect(Object.keys(SLIDE_FIELD_NOTATIONS).sort()).toEqual(Object.keys(SlideIRSchema.shape).sort());
  });
  it("groupKind の全種類", () => {
    expect(Object.keys(GROUP_KIND_NOTATION).sort()).toEqual([...SlideIRSchema.shape.groupKind.unwrap().options].sort());
  });
  it("図表 5 種の全項目", () => {
    const fields = Object.fromEntries(FigureBlockSchema.options.map((o) => [o.shape.kind.value, Object.keys(o.shape).filter((k) => k !== "kind").sort()]));
    expect(Object.fromEntries(Object.entries(FIGURE_FIELD_NOTATION).map(([k, v]) => [k, Object.keys(v).sort()]))).toEqual(fields);
  });
  it("指示コメント（md-comments の DIRECTIVE_COMMENT_RE）の全単語", () => {
    const words = new Set(DIRECTIVE_COMMENT_RE.source.replace(/\\s/g, " ").match(/[a-z]+/g));
    expect(words.size).toBeGreaterThan(10);
    expect(Object.keys(DIRECTIVE_NOTATION).sort()).toEqual([...words].sort());
  });
  it("表に載る記法 = サンプルのある記法", () => {
    const listed = new Set<NotationId | null>([
      ...Object.values(SLIDE_FIELD_NOTATIONS).flatMap((v) => v ?? []),
      ...Object.values(GROUP_KIND_NOTATION), ...Object.values(DIRECTIVE_NOTATION),
      ...Object.values(FIGURE_FIELD_NOTATION).flatMap((v) => Object.values(v)),
    ]);
    listed.delete(null);
    expect([...listed].sort()).toEqual(Object.keys(SAMPLES).sort());
  });
});

describe("#989 全記法がフォームに編集欄か案内を出す", () => {
  for (const [id, { md }] of Object.entries(SAMPLES) as [NotationId, { md: string }][]) {
    for (const templated of [true, false]) {
      it(`${id}（テンプレート${templated ? "あり" : "なし"}）`, async () => {
        const slide = parseMd(md).slides[0];
        // layoutPin はどのスライドにもある欄なので slideNotations には載らない
        if (id !== "layoutPin") expect(slideNotations(slide).map((u) => u.id)).toContain(id);
        const { onChange } = await open(slide, templated);
        expect(document.querySelector(`[data-notation="${id}"]`)).not.toBeNull();
        expectAllShown(slide);
        expect(onChange).not.toHaveBeenCalled();
      });
    }
  }
  it("Takeaway / Source / Kicker / Sticker / Tracker はどれも出る（枠の無いテンプレートでも）", async () => {
    const slide = parseMd(SAMPLES.fieldRow.md).slides[0];
    expect(slideNotations(slide).filter((u) => u.id === "fieldRow").map((u) => u.idx).sort()).toEqual(FIELD_ROWS.map((r) => r.kind).sort());
    await open(slide);
    expectAllShown(slide);
  });
  const MIXED: Record<string, string> = {
    "同じ種類が 2 つずつ（表・コード・layout・図・画像）": `# T\n\n${TABLE}\n\n${TABLE}\n\n\`\`\`python\na\n\`\`\`\n\n\`\`\`log\nb\n\`\`\`\n\n${LAYOUT}\n\n${LAYOUT}\n\n${DIAGRAM}\n\n${DIAGRAM}\n\n![1](${PNG})\n\n![2](${PNG})`,
    "図と Mermaid が 1 つずつ": `# T\n\n${DIAGRAM}\n\n${MERMAID}`,
    "本文＋図 3 つ（枠が足りない）": `# T\n\n- 本文\n\n${DIAGRAM}\n\n${TABLE}\n\n${MERMAID}`,
    "カードの列に表": `# T\n\n<!-- card -->\n### A\n- 1\n\n<!-- card -->\n${TABLE}\n\n<!-- card -->\n### C\n- 3`,
    "最背面の画像": `# T\n\n- 本文\n\n![背景](${PNG}){behind=1}`,
    "KPI 3 つ＋枠の無い Takeaway / Category": "# T\n\nCategory: 報告\nTakeaway: 結論\n\n<!-- kpi -->\n### 売上\n120\n\n<!-- kpi -->\n### 利益\n40\n\n<!-- kpi -->\n### 件数\n3",
    "表紙と日付": "# T\n## 副題\n\nCategory: 報告\nDate: 2026-12-26",
  };
  for (const [name, md] of Object.entries(MIXED)) {
    it(name, async () => {
      const slide = parseMd(md).slides[0];
      await open(slide);
      expectAllShown(slide);
    });
  }
});

describe("#989 案内のボタンは Markdown のその部分を開く", () => {
  for (const [id, { md, at }] of Object.entries(SAMPLES) as [NotationId, { md: string; at?: string }][]) {
    if (at === undefined) continue;
    it(id, async () => {
      const slide = parseMd(md).slides[0];
      const { md: shownMd, onChange } = await open(slide);
      const uses = slideNotations(slide).filter((u) => u.id === id);
      const use = uses[uses.length - 1];
      // 位置の計算そのもの（編集欄に替わった後も有効）
      expect(shownMd.slice(notationOffset(slide, shownMd, use))).toMatch(new RegExp(`^${at.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
      const guide = [...shownFor(use)].find((el) => el.dataset.form === "guide");
      if (!guide) return; // 後続の PR で編集欄になった記法
      await act(async () => guide.querySelector("button")!.click());
      const area = document.querySelector("textarea")!;
      expect(area.value).toBe(shownMd);
      expect(document.activeElement).toBe(area);
      expect(area.selectionStart).toBe(notationOffset(slide, shownMd, use));
      expect(area.selectionEnd).toBe(area.selectionStart);
      expect(onChange).not.toHaveBeenCalled();
    });
  }
  it("同じ表が 2 つあるとき、2 つ目の案内は 2 つ目へ", () => {
    const slide = parseMd(`# T\n\n${TABLE}\n\n${TABLE}`).slides[0];
    const md = serializeMd({ slides: [slide] });
    const [a, b] = [0, 1].map((figure) => notationOffset(slide, md, { id: "table", figure }));
    expect(a).toBe(md.indexOf("| 項目"));
    expect(b).toBe(md.lastIndexOf("| 項目"));
    expect(b).toBeGreaterThan(a);
  });
  it("ボタンで開いた後に自分で開き直しても、もう飛ばない", async () => {
    // 案内が残っている記法を 1 つ使う（編集欄に替わっていくので、どれかは決め打ちしない）
    const guide = () => document.querySelector<HTMLButtonElement>('[data-form="guide"] button');
    for (const { md } of Object.values(SAMPLES)) {
      if (root) await act(async () => root!.unmount());
      document.body.innerHTML = "";
      await open(parseMd(md).slides[0]);
      if (guide()) break;
    }
    await act(async () => guide()!.click());
    const tab = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === label)!;
    await act(async () => tab(ja.app.viewForm).click());
    await act(async () => tab(ja.app.viewMarkdown).click());
    expect(document.activeElement).not.toBe(document.querySelector("textarea"));
  });
});

it("案内の文言は ja / en にそろっている", () => {
  const keys = (o: object, p = ""): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
  expect(keys(en.slideForm).sort()).toEqual(keys(ja.slideForm).sort());
});
