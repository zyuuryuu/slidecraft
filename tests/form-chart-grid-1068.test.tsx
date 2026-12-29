// @vitest-environment jsdom
/** form-chart-grid-1068.test.tsx — フォームでグラフのデータと名前を直す（#1068）。原文の欄を開かずに直せて、直した所だけが変わる。 */
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import SlideEditor from "../src/components/SlideEditor";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import type { SlideIR } from "../src/engine/slide-schema";
import { VALID_TYPES } from "../src/engine/schema-constants";
import { DIAGRAM_TYPES_WITH_NUMBERS, DIAGRAM_TYPES_WITHOUT_NUMBERS } from "./helpers/chart-samples-1068";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
beforeAll(async () => { await i18n.changeLanguage("ja"); });
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});

async function open(md: string) {
  const first = parseMd(md).slides[0];
  let now: SlideIR = first;
  const onChange = vi.fn();
  function Host() {
    const [slide, setSlide] = useState(first);
    now = slide;
    return <SlideEditor slide={slide} layout={undefined} onChange={(s) => { onChange(); setSlide(s); }} />;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<Host />));
  return { onChange, md: () => serializeMd({ slides: [now] }), before: serializeMd({ slides: [first] }) };
}
const cellAt = (r: number, c: number, scope: ParentNode = document) => scope.querySelector<HTMLTextAreaElement>(`[data-cell="${r},${c}"]`)!;
async function type(el: HTMLTextAreaElement | HTMLInputElement, value: string) {
  await act(async () => {
    el.focus();
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
/** 押したあと、次の描画で行われるマスへの移動まで待つ。 */
const press = (name: string) => act(async () => {
  document.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click();
  await new Promise((done) => requestAnimationFrame(() => done(null)));
});

const BAR = "# 売上\n\n```mermaid\nxychart-beta\n  x-axis [Q1, Q2]\n  bar [1250, 1480]\n  line [1250, 1400]\n```";

describe("#1068 フォームのグラフ", () => {
  it("図の種類を足したら、数字の欄が要るかどうかを決める", () => {
    expect([...Object.keys(DIAGRAM_TYPES_WITH_NUMBERS), ...DIAGRAM_TYPES_WITHOUT_NUMBERS].sort()).toEqual([...VALID_TYPES].sort());
  });
  it.each(Object.entries(DIAGRAM_TYPES_WITH_NUMBERS))("%s：数字の欄が出て、原文の欄は畳まれている", async (_type, yaml) => {
    const { onChange } = await open(`# T\n\n\`\`\`diagram\n${yaml}\n\`\`\``);
    expect(cellAt(1, 1)).toBeTruthy();
    expect(document.querySelector("textarea.font-mono")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
  it("数字を 1 つ変えると、Markdown のその値だけが変わる", async () => {
    const f = await open(BAR);
    await type(cellAt(1, 2), "1300");
    const [a, b] = [f.before.split("\n"), f.md().split("\n")];
    expect(b.length).toBe(a.length);
    expect(b.filter((l, i) => l !== a[i])).toHaveLength(1);
    expect(f.md()).toMatch(/1250[\s\S]*1480[\s\S]*1300[\s\S]*1400/);
  });
  it("打ちかけの「-」では値を変えず、理由を出す。続けて打てば入る", async () => {
    const f = await open(BAR);
    await type(cellAt(1, 1), "-");
    expect(f.onChange).not.toHaveBeenCalled();
    expect(cellAt(1, 1).value).toBe("-");
    expect(document.querySelector('[role="alert"]')!.textContent).toContain("数値を入力してください");
    await type(cellAt(1, 1), "-5");
    expect(f.md()).toContain("-5");
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });
  it("見出しの「項目」は書き換えられない", async () => {
    await open(BAR);
    expect(cellAt(0, 0).readOnly).toBe(true);
    expect(cellAt(0, 1).readOnly).toBe(false);
  });
  it("項目と系列を足す・消す", async () => {
    const f = await open(BAR);
    await press("項目: ＋下");
    expect(cellAt(3, 0).value).toBe("");
    await act(async () => cellAt(0, 2).focus());
    await press("系列: ＋右");
    expect(cellAt(0, 3)).toBeTruthy();
    await act(async () => cellAt(1, 0).focus());
    await press("項目: 削除");
    expect([0, 1, 2, 3].map((c) => cellAt(1, c).value)).toEqual(["Q2", "1480", "1400", "0"]);
    expect(f.md()).not.toContain("Q1");
  });
  it("2 つ目のグラフも欄で直せる", async () => {
    const f = await open(`${BAR}\n\n\`\`\`mermaid\npie\n  "自社" : 60\n  "他社" : 40\n\`\`\``);
    const second = document.querySelector('[data-figure-row="1"]')!;
    await type(cellAt(1, 1, second), "65");
    expect(f.md()).toContain("65");
    expect(f.md()).toContain("1250");
  });
  it("#1215 ガントチャート：作業名を棒の中に表示する指定と、年の始まりを選べて、外すと元に戻る", async () => {
    const { md, before } = await open('# 計画\n\n```diagram\ntype: gantt\nnodes: []\ngantt:\n  startDate: "2027-04-01"\n  tasks:\n    - { name: 設計, start: 0, end: 90 }\n```');
    const box = () => [...document.querySelectorAll("label")].find((l) => l.textContent?.includes("作業名を棒の中に表示"))!.querySelector("input")!;
    const months = () => [...document.querySelectorAll("label")].find((l) => l.textContent?.includes("年の開始月"))?.querySelector("select");
    expect(months()).toBeUndefined();
    await act(async () => box().click());
    expect(md()).toContain("style: roadmap");
    expect(md()).not.toContain("yearStart");
    await act(async () => { months()!.value = "4"; months()!.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(md()).toContain("yearStart: 4");
    await act(async () => box().click());
    const spec = (text: string) => parseDiagramYaml(parseMd(text).slides[0].diagram!.yaml);
    expect(spec(md())).toEqual(spec(before));
  });
  it("ドーナツの中央の 2 行の文字を直しても、改行が残る（#1302）", async () => {
    const f = await open('# 利用\n\n```diagram\ntype: pie\npie: {style: doughnut, center: "8.4\\n万人"}  # 覚え書き\nnodes:\n  - {id: a, label: 月2回以上, value: 41}\n  - {id: b, label: 月1回, value: 59}\n```');
    const field = () => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="' + i18n.t("slideForm.chart.center") + '"]')!;
    expect(field().value).toBe("8.4\n万人");
    await type(field(), "8.4\n万人x");
    expect(f.md()).toContain('center: "8.4\\n万人x"}  # 覚え書き');
    await type(field(), "8.4\n万人");
    expect(f.md()).toBe(f.before);
  });
  it("項目の名前にある改行も、マス目で直して残る（#1302）", async () => {
    const f = await open('# 売上\n\n```diagram\ntype: xychart\nnodes: []\nxychart:\n  categories: ["第1\\n四半期", Q2]\n  series:\n    - {kind: bar, name: 国内, values: [1, 2]}\n```');
    await type(cellAt(1, 0), "第1\n四半期x");
    await type(cellAt(1, 0), "第1\n四半期");
    expect(f.md()).toBe(f.before);
  });
});
