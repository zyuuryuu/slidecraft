/**
 * roadmap-1215.test.ts — #1215: a plan of a report page. `style: roadmap` writes the task names inside the bars, puts
 * tasks that do not overlap on one row and heads the axis with (fiscal) years; and a figure in a ```layout block whose
 * text gets too small is reported whatever its type.
 */
import { describe, expect, it } from "vitest";
import * as yaml from "js-yaml";
import { computeRoadmapLayout, type RoadmapLayout } from "../src/engine/diagram-roadmap";
import { timeHeads } from "../src/engine/roadmap-dates";
import { canSerializeToMermaid, diagramSpecToYaml } from "../src/engine/diagram-serialize";
import { estTextWidth, fitTransform, type Box } from "../src/engine/draw-target";
import { paintedExtent } from "../src/engine/figure-painted-extent";
import { lostTexts } from "../src/engine/figure-lost-text";
import { layoutBlockFigures } from "../src/engine/layout-block-figures";
import { DiagramSpecSchema } from "../src/engine/schema";
import { BUILTIN_GANTT } from "../src/engine/series-colors";
import { renderDiagramToSvg } from "../src/engine/svg-writer";

const TASKS = `  tasks:
    - {name: Webに一本化, section: 受注, start: 0, end: 255}
    - {name: 番号を統一, section: 受注, start: 273, end: 547}
    - {name: 取引先の画面とつなぐ, section: 受注, start: 565, end: 1095}
    - {name: 返品を当日登録, section: 在庫, start: 91, end: 365}
    - {name: 自動の数え直し, section: 在庫, start: 383, end: 711}
    - {name: 需要の予測, section: 在庫, start: 730, end: 1095}
    - {name: 検品を2か所に, section: 工場, start: 182, end: 547}
    - {name: 包装の機械を入れ替え, section: 工場, start: 565, end: 894}
    - {name: 推進チーム, section: 人と体制, start: 0, end: 182}
    - {name: 各拠点に担当を置く, section: 人と体制, start: 200, end: 711}
    - {name: 教える側を育てる, section: 人と体制, start: 730, end: 1095}
    - {name: 投資の判断1, section: 節目, start: 365, end: 365, status: milestone}
    - {name: 投資の判断2, section: 節目, start: 730, end: 730, status: milestone}`;
const HEAD = `type: gantt\nnodes: []\ngantt:\n  startDate: "2027-04-01"\n`;
const PLAIN = HEAD + TASKS;
const ROADMAP = `${HEAD}  style: roadmap\n  yearStart: 4\n${TASKS}`;
const spec = (src: string) => DiagramSpecSchema.parse(yaml.load(src));
const layout = (src: string, region?: { w: number; h: number }) => computeRoadmapLayout(spec(src), 0.8, BUILTIN_GANTT, region);
const plan = (tasks: string, more = "") => `type: gantt\nnodes: []\ngantt:\n  startDate: "2027-04-01"\n  style: roadmap\n${more}  tasks:\n${tasks}`;

const overlap = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-6 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1e-6;
/** The place a name's letters take in its box. */
const ink = (n: RoadmapLayout["bars"][number]["name"], pt: number): Box => {
  const w = Math.max(...n.lines.map((l) => estTextWidth(l, pt) / 72));
  const h = (n.lines.length * pt * 1.2) / 72;
  const x = n.align === "left" ? n.box.x : n.align === "right" ? n.box.x + n.box.w - w : n.box.x + (n.box.w - w) / 2;
  return { x, y: n.box.y + (n.box.h - h) / 2, w, h };
};
/** What must hold for every plan: names readable, apart from each other and from the bars, everything in the bounds. */
function expectClean(lay: RoadmapLayout) {
  const items = [...lay.bars, ...lay.milestones.map((m) => ({ ...m, inside: false }))];
  const names = items.map((b) => ink(b.name, lay.pt));
  items.forEach((b, i) => {
    if (b.inside) expect(names[i].x >= b.box.x && names[i].x + names[i].w <= b.box.x + b.box.w).toBe(true);
    items.forEach((o, j) => {
      if (i !== j) expect([overlap(names[i], names[j]), overlap(names[i], o.box), overlap(b.box, o.box)]).toEqual([false, false, false]);
    });
    expect(names[i].x).toBeGreaterThanOrEqual(lay.axis.x0 - 1e-6);
    expect(names[i].x + names[i].w).toBeLessThanOrEqual(lay.bbox.maxX + 1e-6);
    for (const r of lay.rules) if (!b.inside) expect(r.x > names[i].x && r.x < names[i].x + names[i].w && r.y0 < names[i].y + names[i].h && r.y1 > names[i].y).toBe(false);
  });
  for (const b of [...items.map((i) => i.box), ...lay.legend.map((l) => l.box)]) {
    expect(b.y + b.h).toBeLessThanOrEqual(lay.bbox.maxY + 1e-6);
    expect(b.x + b.w).toBeLessThanOrEqual(lay.bbox.maxX + 1e-6);
  }
}

describe("rows and names", () => {
  it("puts tasks that do not overlap on one row, and every name in its bar", () => {
    const lay = layout(ROADMAP, { w: 11.5, h: 2.6 });
    expect(new Set([...lay.bars, ...lay.milestones].map((b) => (b.box.y + b.box.h / 2).toFixed(3))).size).toBe(5);
    expect(lay.bars.every((b) => b.inside)).toBe(true);
    expect(lay.sections.map((s) => s.lines.join(""))).toEqual(["受注", "在庫", "工場", "人と体制", "節目"]);
    expectClean(lay);
  });
  it("gives overlapping tasks rows of their own, and tasks that touch the same one", () => {
    const lay = layout(plan("    - {name: 甲, start: 0, end: 60}\n    - {name: 乙, start: 30, end: 90}\n    - {name: 丙, start: 60, end: 120}"));
    const [a, b, c] = lay.bars.map((x) => x.box.y);
    expect(b).toBeGreaterThan(a);
    expect(c).toBe(a);
    expectClean(lay);
  });
  it("writes a name that does not fit on two lines, then beside its bar where nothing else stands", () => {
    const tasks = "    - {name: 会場と日程の確認, start: 0, end: 30}\n    - {name: 出欠の取りまとめと席の割り当て, start: 40, end: 44}\n    - {name: 設営, start: 60, end: 90}\n    - {name: 後片付けと精算の手続き, start: 176, end: 180}";
    for (const w of [12, 8, 5]) {
      const lay = layout(plan(tasks), { w, h: 4 });
      expect(lay.bars.map((b) => b.name.lines.join(""))).toEqual(["会場と日程の確認", "出欠の取りまとめと席の割り当て", "設営", "後片付けと精算の手続き"]);
      expect(lay.bars[1].inside).toBe(false);
      expect(lay.bars[3].name.align).toBe("right"); // the axis ends there: the name goes before the bar
      expectClean(lay);
    }
    expect(layout(plan(tasks), { w: 8, h: 4 }).bars[0].name.lines).toHaveLength(2);
  });
  it("puts a name beside its bar rather than cut a word", () => {
    const lay = layout(plan("    - {name: 出欠の取りまとめと席の割り当て, start: 0, end: 15}\n    - {name: 当日, start: 90, end: 180}"), { w: 9, h: 4 });
    expect(lay.bars[0]).toMatchObject({ inside: false, name: { lines: ["出欠の取りまとめと席の割り当て"] } });
  });
  it("sets the text at 12pt rather than spread tasks that follow each other over two rows", () => {
    const tasks = "    - {name: 推進チーム, section: 人と体制, start: 0, end: 183}\n    - {name: 各拠点に担当を置く, section: 人と体制, start: 183, end: 731}\n    - {name: 教える側を育てる, section: 人と体制, start: 731, end: 1096}";
    for (const w of [5.6, 6, 8]) {
      const lay = layout(plan(tasks, "  yearStart: 4\n"), { w, h: 4 });
      expect(new Set(lay.bars.map((b) => b.box.y)).size, `${w}`).toBe(1);
      expect(lay.bars.every((b) => b.inside)).toBe(true);
      expect(Math.min(lay.pt, lay.smallPt), `${w}`).toBeGreaterThanOrEqual(12);
      expectClean(lay);
    }
  });
  it("moves a name to the other side of its mark where that saves a row", () => {
    const lay = layout(plan("    - {name: 投資の判断, start: 366, end: 366, status: milestone}\n    - {name: 投資の判断, start: 480, end: 480, status: milestone}\n    - {name: 終わり, section: 末, start: 0, end: 731}"), { w: 6, h: 3 });
    expect(new Set(lay.milestones.map((m) => m.box.y)).size).toBe(1);
    expect(lay.milestones.map((m) => m.name.align)).toEqual(["right", "left"]);
    expectClean(lay);
  });
  it("stands a milestone in the middle of its day under days, and at the start of its day under months", () => {
    const days = layout(plan("    - {name: 設営, start: 0, end: 10}\n    - {name: 当日, start: 11, end: 11, status: milestone}"));
    const cells = days.heads[1].cells;
    const [mark] = days.milestones;
    expect(cells.map((c) => c.label)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]); // April 12 = start + 11
    expect(mark.box.x + mark.box.w / 2).toBeCloseTo(cells[11].x + cells[11].w / 2, 6);
    const months = layout(plan("    - {name: 移行, start: 0, end: 122}\n    - {name: 切り替え, start: 61, end: 61, status: milestone}"));
    expect(months.milestones[0].box.x + months.milestones[0].box.w / 2).toBeCloseTo(months.heads[1].cells[2].x, 6); // June 1
  });
  it.each([[12.3, 5.2], [11.7, 2], [8.6, 5], [6, 4.4], [5.3, 4.7]])("stays clean in a place of %f x %f in", (w, h) => expectClean(layout(ROADMAP, { w, h })));
});

describe("the heading", () => {
  const fits = (label: string, share: number) => estTextWidth(label, 12) / 72 + 0.06 <= share * 9;
  const heads = (start: string, days: number, ys = 1) => {
    const h = timeHeads(start, 0, days, ys, fits);
    return [h.top.map((c) => c.label), h.sub.map((c) => c.label)];
  };
  it("names fiscal years and their parts", () => {
    expect(heads("2027-04-01", 731, 4)).toEqual([["2027年度", "2028年度"], Array(2).fill(["4〜6月", "7〜9月", "10〜12月", "1〜3月"]).flat()]);
    expect(heads("2027-04-01", 1826, 4)[1].slice(0, 2)).toEqual(["上期", "下期"]);
  });
  it("names calendar years, months, weeks and days", () => {
    expect(heads("2027-11-15", 100)).toEqual([["2027年", "2028年"], ["2027年11月", "12月", "2028年1月", "2月"]]);
    expect(heads("2027-05-10", 40)[1]).toEqual(["5/10", "5/17", "5/24", "5/31", "6/7", "6/14"]);
    expect(heads("2027-05-10", 5)).toEqual([["2027年5月"], ["10", "11", "12", "13", "14"]]);
  });
  it("starts and ends with a whole cell, and a year in fiscal months belongs to the year before", () => {
    const h = timeHeads("2028-02-10", 0, 200, 4, fits);
    expect(h.from).toBe(-9);
    expect(h.top[0]).toMatchObject({ from: -9, label: "2027年度" });
    expect(h.sub.map((c) => c.label)).toEqual(["2028年2月", "3月", "4月", "5月", "6月", "7月", "8月"]);
  });
  it("counts days without a start date", () => {
    expect(heads("", 30)).toEqual([[], ["1〜5日", "6〜10日", "11〜15日", "16〜20日", "21〜25日", "26〜30日"]]);
  });
});

describe("around it", () => {
  it("draws every text, in the legend only when there is more than one status", () => {
    expect(lostTexts(spec(ROADMAP))).toEqual([]);
    expect(layout(ROADMAP).legend).toEqual([]);
    expect(layout(plan("    - {name: 甲, start: 0, end: 60, status: done}\n    - {name: 乙, start: 60, end: 120}")).legend.map((l) => l.label)).toEqual(["予定", "完了"]);
  });
  it("keeps the settings in YAML, does not go to Mermaid, and leaves a chart without them as it was", () => {
    expect(spec(diagramSpecToYaml(spec(ROADMAP))).gantt).toEqual(spec(ROADMAP).gantt);
    expect(canSerializeToMermaid(spec(ROADMAP))).toBe(false);
    expect(canSerializeToMermaid(spec(PLAIN))).toBe(true);
    expect(renderDiagramToSvg(spec(PLAIN), {})).toContain("255日");
  });
  it("is drawn at its real size where it fits", () => {
    const region = { x: 1, y: 2, w: 11.5, h: 2.6 };
    expect(fitTransform(layout(ROADMAP, region).bbox, region).scale).toBeCloseTo(1, 3);
    expect(paintedExtent(spec(ROADMAP), { omitTitle: true, useHeaderBar: false, region })!.minFontPt).toBeGreaterThanOrEqual(10);
  });
});

describe("a figure too small in a layout block is reported (#1215)", () => {
  const block = (src: string) => `<div style="display:flex; flex-direction:column; gap:12px"><div style="height:120px"><p>帯</p></div><diagram>\n${src}\n</diagram><div style="height:60px"><p>数字</p></div></div>`;
  const BOX = { x: 0.8, y: 1.9, w: 11.7, h: 4.2 };
  it("one row per task is drawn with the names in the bars where its text would be too small, and reported where that is too small as well", () => {
    const plain = layoutBlockFigures(block(PLAIN), BOX, { basePt: 16 });
    expect(plain.figures[0].region.arranged?.gantt?.style).toBe("roadmap");
    expect(plain.issues).toEqual([]);
    expect(layoutBlockFigures(block(PLAIN), { ...BOX, w: 3 }, { basePt: 16 }).issues.join()).toContain("gantt");
  });
  it("not for the roadmap in the same place", () => {
    const { figures, issues } = layoutBlockFigures(block(ROADMAP), BOX, { basePt: 16 });
    expect(issues).toEqual([]);
    expect(paintedExtent(spec(ROADMAP), { omitTitle: true, useHeaderBar: false, region: figures[0].region })!.minFontPt).toBeGreaterThanOrEqual(9);
  });
});
