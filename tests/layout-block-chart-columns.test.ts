/** layout ブロックの中の図と文: グラフの下の説明が棒の真下に来る・表のように組んだときも棒が列に合う・短い見出しの語を切らない・図の文字を読める大きさに保つ。 */
import { describe, it, expect } from "vitest";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import { layoutBlockFigures } from "../src/engine/layout-block-figures";
import { smallestText } from "../src/engine/layout-block-figure-text";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { computeXychartLayout } from "../src/engine/diagram-xychart";
import { chartSpecToNativeChart, EMBED_TOP, nativeChartRect } from "../src/engine/pptx-native-chart";
import type { FigureBox } from "../src/engine/draw-target";
import type { Laid } from "../src/engine/layout-block-flex";
import { DEFAULT_THEME } from "../src/engine/theme";

const BOX = { x: 0.8, y: 1.9, w: 11.7, h: 4.5 };
const CATS = ["注文", "確認", "製造", "検品", "納品"];
const chart = (extra = "") => `<diagram style="flex:1">
type: xychart
title: ""
nodes: []
xychart:
  ${extra}categories: [${CATS.join(", ")}]
  series:
    - {kind: bar, name: 日数, values: [1, 6, 2, 1, 1]}
</diagram>`;
const cols = (text: (i: number) => string, style = "flex:1") => CATS.map((_, i) => `<div style="${style}"><p>${text(i)}</p></div>`).join("");
const column = (...kids: string[]) => `<div style="display:flex; flex-direction:column; flex:1; gap:10px">${kids.join("\n")}</div>`;

const centres = (region: FigureBox, yaml: string) => {
  const spec = parseDiagramYaml(yaml)!;
  const lay = computeXychartLayout(spec, EMBED_TOP, region), at = nativeChartRect(spec, region)!;
  return lay.xlabels.map((l) => at.x + (l.x - lay.bbox.minX) * at.scale);
};
const middles = (row: Laid, from = 0) => row.kids.slice(from).map((k) => k.x + k.w / 2);
const texts = (l: Laid): Laid[] => (l.node.t === "text" ? [l] : l.kids.flatMap(texts));

describe.each([16, 20])("棒グラフと説明の列（本文 %ipt）", (basePt) => {
  it("すぐ下の列は、それぞれの棒の真下に来る", () => {
    const src = column(chart(), `<div style="display:flex; gap:8px">${cols((i) => `${CATS[i]}の説明の文`)}</div>`);
    const [figure] = layoutBlockFigures(src, BOX, { basePt }).figures;
    const bars = centres(figure.region, figure.yaml);
    middles(planLayoutBlock(src, BOX, { basePt }).laid.kids[0].kids[1]).forEach((m, i) => expect(m).toBeCloseTo(bars[i], 1));
    // 編集できるグラフも、図形版と同じ所に棒を描く。
    const native = chartSpecToNativeChart(parseDiagramYaml(figure.yaml)!, DEFAULT_THEME, figure.region)!;
    expect(native.options.layout?.x).toBeGreaterThan(0);
  });

  it("棒の下の文は中央にそろえ、書き手がそろえ方を決めていればそのまま", () => {
    const lines = (more: string) => texts(planLayoutBlock(column(chart(), `<div style="display:flex; gap:8px${more}">${cols((i) => `${CATS[i]}の説明の文`)}</div>`), BOX, { basePt }).laid);
    expect(lines("").map((l) => l.textAlign)).toEqual(CATS.map(() => "center"));
    expect(lines("; text-align:left").map((l) => l.textAlign)).toEqual(CATS.map(() => "left"));
  });

  it("見出しの列がある表のような組み方では、グラフが列に合わせて動く", () => {
    const label = (t: string) => `<div style="width:120px"><p>${t}</p></div>`;
    const row = (t: string, kids: string, more = "") => `<div style="display:flex; ${more}gap:8px">${label(t)}${kids}</div>`;
    const src = column(row("工程", cols((i) => CATS[i])), row("日数", chart(), "flex:1; "), row("割合", cols((i) => `${i}%`)));
    const [figure] = layoutBlockFigures(src, BOX, { basePt }).figures;
    const bars = centres(figure.region, figure.yaml);
    const rows = planLayoutBlock(src, BOX, { basePt }).laid.kids[0].kids;
    middles(rows[0], 1).forEach((m, i) => expect(m).toBeCloseTo(bars[i], 1));
  });

  it("列の数が違うときと、横向きの棒では、書いたとおりに置く", () => {
    for (const src of [column(chart(), `<div style="display:flex; gap:8px"><div style="flex:1"><p>あ</p></div><div style="flex:1"><p>い</p></div></div>`), column(chart("horizontal: true\n  "), `<div style="display:flex; gap:8px">${cols((i) => CATS[i])}</div>`)]) {
      expect(planLayoutBlock(src, BOX, { basePt }).laid.kids[0].kids[1].kids[0].x).toBeCloseTo(BOX.x, 3);
    }
  });
});

describe("幅を決めた列の短い見出し", () => {
  const src = (w: number) => `<div style="display:flex; gap:12px"><div style="width:${w}px"><p>打ちやすさ</p></div><div style="flex:1"><p>注文の画面は 3 回の操作で終わる。</p></div></div>
<div style="display:flex; gap:12px"><div style="width:${w}px"><p>見込み</p></div><div style="flex:1"><p>来月から使う。</p></div></div>`;
  it("語の途中で折れるなら列を広げ、同じ幅の列もそろえる", () => {
    const laid = planLayoutBlock(src(110), BOX, { basePt: 20 }).laid;
    const label = texts(laid).find((t) => t.node.t === "text" && t.node.text === "打ちやすさ")!;
    expect(label.lines).toEqual(["打ちやすさ"]);
    const [a, b] = laid.kids.map((r) => r.kids[1].x);
    expect(a).toBeCloseTo(b, 6);
  });
  it("収まっている列の幅は変えない", () => {
    expect(planLayoutBlock(src(160), BOX, { basePt: 20 }).laid.kids[0].kids[0].w).toBeCloseTo(160 / 96, 6);
  });
});

it("幅を決めた列に挟まれた図は、まわりを詰めて文字を 10pt 以上に保つ", () => {
  const side = `<div style="width:420px"><p>図の読み方を書く。</p><p>もう 1 行。</p></div>`;
  const src = `<div style="display:flex; gap:12px; flex:1">${side}${chart()}${side}</div>`;
  const [figure] = layoutBlockFigures(src, BOX, { basePt: 16 }).figures;
  expect(smallestText(parseDiagramYaml(figure.yaml)!, figure.region)).toBeGreaterThanOrEqual(10);
});

it("単位の付いた数字は 1 語として扱い、開いたアプリに折らせない", () => {
  const row = `<div style="display:flex; gap:8px">${["+31%", "−3%", "7.5億円", "品目を減らす"].map((t) => `<div style="flex:1"><p>${t}</p></div>`).join("")}</div>`;
  expect(texts(planLayoutBlock(row, BOX, { basePt: 16 }).laid).map((l) => !!l.oneLine)).toEqual([true, true, true, false]);
  const narrow = `<div style="display:flex; gap:8px"><div style="width:62px"><p>+31%</p></div><div style="flex:1"><p>伸び</p></div></div>`;
  expect(texts(planLayoutBlock(narrow, BOX, { basePt: 20 }).laid)[0].lines).toEqual(["+31%"]);
});

it("せまい列の文は、1 行増えても語の切れ目で折る", () => {
  const lines = (t: string, w: number, basePt: number) => texts(planLayoutBlock(`<div style="width:${w}px"><p>${t}</p></div>`, BOX, { basePt }).laid)[0].lines;
  expect(lines("常温を3割減らし、廃棄を減らす", 92, 14)).toEqual(["常温を3割", "減らし、", "廃棄を", "減らす"]);
  expect(lines("油と米を1年の契約に変える", 116, 16)).toEqual(["油と米を", "1年の", "契約に", "変える"]);
  expect(lines("製造を2倍にし、売り場を600店へ", 116, 16)!.at(-1)).toBe("600店へ");
});
