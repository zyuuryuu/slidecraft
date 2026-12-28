/**
 * quadrant-data.ts — what a 2x2 figure shows, before any position: which quadrant a point is in, whether its points are
 * circles of a size, the colours of quadrants and points, and the settings that take no effect. Both layouts
 * (diagram-quadrant, diagram-quadrant-bubbles), the alt text and the review list read these functions (R8).
 *
 * `highlight` fills the quadrants it names lightly and fades the points outside it; a point whose own colour (or that of
 * its quadrant) is written in `colors` keeps it. Pure (R2).
 */
import { colorProblems, ownColor } from "./chart-own-colors";
import { contrastRatio } from "./contrast";
import { readableOn } from "./figure-colors";
import type { Quadrant } from "./schema-charts";
import { carryText, dimColor, inkOn } from "./series-colors";
import { mix } from "./table-colors";
import { bareTextColor, figureColorsOf, type ThemeConfig } from "./theme";

export type AreaKey = "q1" | "q2" | "q3" | "q4";
export const AREAS: readonly AreaKey[] = ["q2", "q1", "q3", "q4"]; // from the top left
const bare = (c: string) => c.replace(/^#/, "");
const PLACE: Record<AreaKey, string> = { q1: "右上", q2: "左上", q3: "左下", q4: "右下" };
const VISIBLE = 3; // contrast of a circle with the page
const TINT = 0.16; // of its colour in the fill of a highlighted quadrant

export const areaAt = (x: number, y: number): AreaKey => (y >= 0.5 ? (x >= 0.5 ? "q1" : "q2") : x >= 0.5 ? "q4" : "q3");
/** The name of the quadrant a point is in, or where it is. */
export const areaName = (q: Quadrant, x: number, y: number): string => q[areaAt(x, y)] || PLACE[areaAt(x, y)];

/** One point with a size makes the points circles, and the figure as wide as its frame. */
export const isBubbleQuadrant = (q: Quadrant | undefined): boolean => !!q?.points.some((p) => p.size !== undefined);

export interface QuadrantPaint {
  /** `fill`: null = the page. `ink`: the quadrant's name. */
  areas: Record<AreaKey, { fill: string | null; ink: string; lit: boolean }>;
  /** In the order of the data. `ink`: a name inside the circle. */
  points: { fill: string; ink: string }[];
}

export function quadrantPaint(q: Quadrant, theme: ThemeConfig): QuadrantPaint {
  const { surface, accents } = figureColorsOf(theme);
  const page = theme.diagram_style.slide_bg ?? "#FFFFFF";
  const text = bareTextColor(theme);
  const bubbles = isBubbleQuadrant(q);
  const named = (name: string) => !!name && !!q.highlight?.includes(name);
  const under = bubbles ? page : surface.fill; // what the quadrants that are not lit show
  const base = bubbles && accents?.accent1 ? accents.accent1 : surface.accent;
  const own = (name: string) => ownColor(q.colors, name, accents);
  const areas = Object.fromEntries(AREAS.map((k) => {
    const lit = named(q[k]);
    const color = own(q[k]);
    const fill = lit ? `#${mix(bare(page), bare(color ?? base), TINT)}` : bubbles ? null : surface.fill;
    const on = fill ?? page;
    const ink = color || lit || bubbles ? `#${readableOn(bare(color ?? (lit ? base : text)), bare(on), bare(text))}` : q.highlight?.length || q.colors?.length ? surface.ink : surface.accent;
    return [k, { fill, ink, lit }];
  })) as QuadrantPaint["areas"];
  /** A faded circle: its colour in the page as far as it still stands out from it, however small it is. */
  const visible = (color: string) => {
    const steps = [0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0].map((t) => `#${mix(bare(color), bare(page), t)}`);
    const fill = carryText(steps.find((c) => contrastRatio(c, page) >= VISIBLE) ?? `#${mix(bare(color), bare(text), 0.4)}`);
    return { fill, ink: inkOn(fill) };
  };
  const points = q.points.map((p) => {
    const area = q[areaAt(p.x, p.y)];
    const color = own(p.label) ?? own(area);
    const faded = !!q.highlight?.length && !color && !named(p.label) && !named(area);
    const drawn = color ?? base;
    if (bubbles) return faded ? visible(drawn) : { fill: carryText(drawn), ink: inkOn(carryText(drawn)) };
    return { fill: faded ? dimColor(drawn, { ...theme, diagram_style: { ...theme.diagram_style, slide_bg: under } }) : drawn, ink: surface.ink };
  });
  return { areas, points };
}

/** The settings that take no effect, in words for the review list. */
export function quadrantProblems(q: Quadrant): string[] {
  const known = [...AREAS.map((k) => q[k]), ...q.points.map((p) => p.label)].filter(Boolean);
  const lost = (q.highlight ?? []).filter((n) => !known.includes(n));
  const noSize = isBubbleQuadrant(q) ? q.points.flatMap((p, i) => (p.size === undefined || p.size <= 0 ? [p.label || `${i + 1} 番目の点`] : [])) : [];
  return [
    ...(lost.length ? [`highlight の名前が領域にも点にもありません: ${lost.join(" / ")}`] : []),
    ...colorProblems(q.colors, known),
    ...(noSize.length ? [`円の大きさ（size）が無いか 0 以下の点があり、大きさを比べられません: ${noSize.join(" / ")}`] : []),
    ...(q.sizeLabel && !isBubbleQuadrant(q) ? ["sizeLabel（円の大きさの意味）は、点に size があるときだけ表示します"] : []),
  ];
}
