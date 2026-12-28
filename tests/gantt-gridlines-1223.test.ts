/** The dashed lines of a Gantt chart's axis do not run through the words beside the bars, nor through the legend. */
import { describe, expect, it } from "vitest";
import { computeGanttLayout, paintGantt, parseMermaidGantt } from "../src/engine/diagram-gantt";
import { estTextWidth, type DrawTarget } from "../src/engine/draw-target";
import { DEFAULT_THEME } from "../src/engine/theme";

const SOURCE = ["gantt", "dateFormat YYYY-MM-DD", "section 準備", "要件の確認 : a, 2027-01-06, 20d", "設定 : b, after a, 25d", "section 試行", "営業部 : c, after b, 40d"];

function painted(region?: { w: number; h: number }) {
  const lay = computeGanttLayout(parseMermaidGantt(SOURCE)!, 1.2, undefined, region);
  const lines: { x: number; y0: number; y1: number }[] = [];
  const texts: { text: string; x: number; y: number; w: number }[] = [];
  const dt = {
    beginGroup() {}, endGroup() {}, shape() {},
    line(a, b, o) { if (o.dash) lines.push({ x: a.x, y0: a.y, y1: b.y }); },
    text(runs, box) { texts.push({ text: runs[0].text, x: box.x, y: box.y + box.h / 2, w: estTextWidth(runs[0].text, runs[0].fontSize) / 72 }); },
  } as Partial<DrawTarget> as DrawTarget;
  paintGantt(dt, lay, DEFAULT_THEME);
  return { lay, lines, texts };
}

describe("the axis lines of a Gantt chart", () => {
  for (const region of [undefined, { w: 4.6, h: 4.2 }, { w: 9, h: 2.4 }]) {
    it(`leave the words free (${region ? `${region.w} x ${region.h}` : "whole slide"})`, () => {
      const { lay, lines, texts } = painted(region);
      const beside = texts.filter((t) => /^\d+日$|^予定$/.test(t.text));
      expect(beside).toHaveLength(4);
      for (const t of beside) for (const l of lines) {
        const through = l.x > t.x - 0.02 && l.x < t.x + t.w + 0.02 && l.y0 < t.y + 0.05 && l.y1 > t.y - 0.05;
        expect(through, `${t.text} at ${t.x}`).toBe(false);
      }
      for (const tk of lay.ticks) expect(lines.some((l) => l.x === tk.x)).toBe(true); // every line is still there
    });
  }
});
