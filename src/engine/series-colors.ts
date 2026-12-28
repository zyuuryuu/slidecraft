/**
 * series-colors.ts — #960: the colours of a chart's series (pie slices, bars, lines, radar loops, gantt bars) on a
 * template: the theme's own accents first, in the theme's order, then lighter and darker shades of them (both as
 * PowerPoint does), then the built-in list for as many as are still missing.
 *
 * Accents are not taken blindly: bundled templates repeat an accent, or keep white and the text colour in accent5 / 6.
 * Every colour in the list can be told from every other one, from the page and from the text (tests/series-colors-960).
 *
 * Pure (R2).
 */
import { contrastRatio } from "./contrast";
import { CHANGE_DOWN, CHANGE_UP, mix } from "./table-colors";
import { type ThemeConfig, bareTextColor } from "./theme";

/** The built-in series colours (a figure with no theme), also what fills up a theme's list. */
export const BUILTIN_SERIES: readonly string[] = [
  "#3B82F6", "#06B6D4", "#10B981", "#F59E0B", "#EF4444",
  "#8B5CF6", "#EC4899", "#F97316", "#14B8A6", "#A3A3A3",
];

/** CIE76 distance two series need. The neighbours of BUILTIN_SERIES are all further apart. */
export const DISTINCT = 18;
const NOT_INK = 12; // a series is an area or a thick line, so it may come closer to the text colour than to another series
const ON_PAGE = 1.9; // contrast with the page: a bar or line lighter than this fades into it
const THIN_DIM = 3.4; // a thin line out of the highlight: its soft edges read about a tenth weaker than its colour
const THIN = 3; // contrast of a thin line, or of a heading in its colour
const SHADE_STEPS = [0.1, 0.2, 0.3, 0.4, 0.5];
const ACCENTS = ["accent1", "accent2", "accent3", "accent4", "accent5", "accent6"];

function lab(hex: string): [number, number, number] {
  const n = parseInt(hex.replace(/^#/, ""), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** How different two colours look (CIE76). */
export function colorDistance(a: string, b: string): number {
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

const CLEAR = 15;
/** Two grays have only their lightness to tell them apart, which a small key in a legend hardly shows. */
const GRAY = 12;
const CLEAR_GRAYS = 18;
/** Whether two series in these colours can be told apart at a glance. Two shades of one yellow are far apart in CIE76 by
 *  their strength alone, so strength counts less than lightness and hue here (CIE94). */
export const tellApart = (a: string, b: string): boolean => difference(a, b).by >= CLEAR;
/** The same with more between two grays: what the accents of a template are held to as far as its own shades go. */
const wellApart = (a: string, b: string): boolean => { const { by, grays } = difference(a, b); return by >= (grays ? CLEAR_GRAYS : CLEAR); };

function difference(a: string, b: string): { by: number; grays: boolean } {
  const [p, q] = [lab(a), lab(b)];
  const [strongA, strongB] = [p, q].map((c) => Math.hypot(c[1], c[2]));
  const mean = Math.sqrt(strongA * strongB);
  const hue2 = Math.max(0, (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 - (strongA - strongB) ** 2);
  return { by: Math.hypot(p[0] - q[0], (strongA - strongB) / (1 + 0.045 * mean), Math.sqrt(hue2) / (1 + 0.015 * mean)), grays: Math.max(strongA, strongB) < GRAY };
}

const nearest = (c: string, others: readonly string[]) => Math.min(Infinity, ...others.map((o) => colorDistance(c, o)));

/** The series colours for a theme on `page`, whose text is `ink`. */
export function seriesColors(themeColors: Readonly<Record<string, string>>, page: string, ink: string): string[] {
  const out: string[] = [];
  const usable = (c: string) => contrastRatio(c, page) >= ON_PAGE && nearest(c, out) >= DISTINCT && colorDistance(c, ink) >= NOT_INK;
  for (const k of ACCENTS) {
    const c = themeColors[k] && `#${themeColors[k].replace(/^#/, "").toUpperCase()}`;
    if (c && usable(c)) out.push(c);
  }
  // The candidate that differs most from the colours already taken, until none is different enough.
  const fill = (candidates: readonly string[]) => {
    for (;;) {
      const next = candidates.filter((c) => usable(c) && out.every((o) => tellApart(o, c))).sort((a, b) => nearest(b, out) - nearest(a, out))[0];
      if (!next) return;
      out.push(next);
    }
  };
  fill([page, ink].flatMap((toward) => out.map((c) => `#${mix(c.slice(1), toward.replace(/^#/, ""), 0.45)}`)));
  fill(BUILTIN_SERIES);
  return out.length ? out : [...BUILTIN_SERIES];
}

/** The accents an author can name for a series, each to be told from the others. A name whose colour the template repeats
 *  or nearly repeats, or that sinks into the page, stands for a lighter or darker shade of it, else of another accent,
 *  and only then for one of the `series` colours. */
export function namedAccents(themeColors: Readonly<Record<string, string>>, series: readonly string[], page: string): Record<string, string> {
  const own = (k: string) => themeColors[k] && `#${themeColors[k].replace(/^#/, "").toUpperCase()}`;
  const taken: Record<string, string> = {};
  const apart = (by: typeof tellApart) => (c: string) => Object.values(taken).every((o) => by(o, c));
  const clear = (c: string) => contrastRatio(c, page) >= THIN;
  for (const k of ACCENTS) {
    const c = own(k);
    if (c && contrastRatio(c, page) >= ON_PAGE && apart(wellApart)(c)) taken[k] = c;
  }
  const shades = (c: string) => SHADE_STEPS.flatMap((t) => ["FFFFFF", "000000"].map((to) => `#${mix(c.slice(1), to, t)}`));
  const kept = Object.values(taken);
  for (const k of ACCENTS.filter((a) => !taken[a])) {
    const c = own(k);
    const close = [...(c ? shades(c) : []), ...kept.flatMap(shades)];
    const free = [...close.filter(apart(wellApart)), ...close.filter(apart(tellApart)), ...series.filter(apart(tellApart))];
    const color = free.find(clear) ?? free[0];
    if (color) taken[k] = color;
  }
  return taken;
}

/** Gantt bars by status. "done" stays gray and "crit" red whatever the template: they carry a meaning. */
export interface GanttColors { planned: string; active: string; done: string; crit: string }
export const BUILTIN_GANTT: GanttColors = { planned: "#3B82F6", active: "#06B6D4", done: "#64748B", crit: "#EF4444" };

/** The key of a task's `status` in the colours. */
export function ganttStatusKey(status: string): keyof GanttColors {
  if (status.includes("crit")) return "crit";
  if (status.includes("active")) return "active";
  if (status.includes("done")) return "done";
  return "planned";
}

export const STATUS_LEGEND: { key: keyof GanttColors; label: string }[] = [
  { key: "planned", label: "予定" },
  { key: "active", label: "進行中" },
  { key: "done", label: "完了" },
  { key: "crit", label: "重要" },
];

const STATUS_DISTINCT = 25;
const isGreen = (c: string): boolean => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  return g > Math.max(r, b) && g - Math.min(r, b) > 0.15 * g;
};
export const CRIT_DISTINCT = 35; // a brand red or orange must not read as "critical"

/** The status colours on a template: planned and active take the first two series colours that cannot be mistaken for
 *  done, critical or each other. A green says "finished" to a reader: active is the built-in
 *  cyan then, or the next colour that is none. */
export function ganttColors(series: readonly string[] | undefined): GanttColors {
  if (!series) return BUILTIN_GANTT;
  const { done, crit } = BUILTIN_GANTT;
  const pick = (taken: string[], from = [...series, ...BUILTIN_SERIES]) => from.find((c) => nearest(c, taken) >= STATUS_DISTINCT && colorDistance(c, crit) >= CRIT_DISTINCT);
  const planned = pick([done]) ?? BUILTIN_GANTT.planned;
  const next = pick([done, planned]) ?? BUILTIN_GANTT.active;
  const active = isGreen(next) ? pick([done, planned], [BUILTIN_GANTT.active, ...series, ...BUILTIN_SERIES].filter((c) => !isGreen(c))) ?? next : next;
  return { planned, active, done, crit };
}

/** The bars of a waterfall. Like "done" and "crit", up and down carry a meaning: green and red whatever the template,
 *  the colours of a KPI's change. */
export interface StepColors { total: string; up: string; down: string }
export const BUILTIN_STEPS: StepColors = { total: "#3B82F6", up: `#${CHANGE_UP}`, down: `#${CHANGE_DOWN}` };

/** The waterfall colours on `page` (whose opposite is `far`): up and down move toward `far` only as far as they need
 *  to stand out, and the totals take the first series colour that reads as neither. */
export function stepColors(series: readonly string[], page: string, far: string): StepColors {
  const visible = (color: string) => {
    for (let t = 0; t < 1; t += 0.1) {
      const c = `#${mix(color.slice(1), far.replace(/^#/, ""), t)}`;
      if (contrastRatio(c, page) >= ON_PAGE) return c;
    }
    return far;
  };
  const [up, down] = [visible(BUILTIN_STEPS.up), visible(BUILTIN_STEPS.down)];
  return { total: [...series, ...BUILTIN_SERIES].find((c) => nearest(c, [up, down]) >= CRIT_DISTINCT) ?? BUILTIN_STEPS.total, up, down };
}

/** The colours by series (or slice) with the highlighted ones first in line: the first colour of a theme is its
 *  strongest, and a later one may be a gray, which would say the opposite of "look here". */
export function highlightFirst(colors: readonly string[], highlighted: readonly boolean[]): readonly string[] {
  if (highlighted.every((h) => h === highlighted[0])) return colors;
  const order = [true, false].flatMap((want) => highlighted.flatMap((h, i) => (h === want ? [i] : [])));
  return highlighted.map((_, i) => colors[order.indexOf(i) % colors.length]);
}

/** Contrast with the page that what is out of the highlight keeps. On a dark page what is dark sinks sooner. */
const dimOnPage = (page: string) => (contrastRatio("#FFFFFF", page) > contrastRatio("#000000", page) ? 3 : 1.45);
const DIM_AREA = [0.65, 0.55, 0.45, 0.35, 0.25, 0.15, 0];
const DIM_LINE = Array.from({ length: 14 }, (_, i) => 0.65 - i * 0.05);

/** #1062: a bar, slice or point outside the highlight — its colour, faded into the page as far as it stays visible.
 *  `thin`: a line, which needs more contrast than an area to be followed. */
export function dimColor(color: string, theme: ThemeConfig, thin = false): string {
  const page = theme.diagram_style.slide_bg ?? "#FFFFFF";
  const toward = (to: string, t: number) => `#${mix(color.replace(/^#/, ""), to.replace(/^#/, ""), t)}`;
  const steps = [...(thin ? DIM_LINE : DIM_AREA).map((t) => toward(page, t)), ...[0.15, 0.3, 0.45].map((t) => toward(bareTextColor(theme), t))];
  return steps.find((c) => contrastRatio(c, page) >= (thin ? THIN_DIM : dimOnPage(page))) ?? steps[0];
}

/** Contrast between two faded colours: with another hue, and by itself (two strengths of one gold). */
const STEP_APART = 1.25;
const STEP_ALONE = 1.5;
/** Pieces side by side need some of the range between page and highlight for their own difference. */
const DIM_PIECE = 2.2;

/** The fill of each of `colors` out of the highlight, in a chart that shows them side by side. Each faded as far as it
 *  goes alone, a blue and a green end as one pale gray: the stronger of two is faded less, so that the pieces of a bar
 *  stay two, in the order of strength that the legend shows. */
export function dimSet(colors: readonly string[], theme: ThemeConfig): (color: string) => string {
  const page = theme.diagram_style.slide_bg ?? "#FFFFFF";
  const strong = (c: string) => contrastRatio(c, page);
  const floor = Math.min(dimOnPage(page), DIM_PIECE);
  if (new Set(colors).size < 2) return (color) => dimColor(color, theme);
  const faded = new Map<string, string>();
  for (const color of [...new Set(colors)].sort((a, b) => strong(a) - strong(b))) {
    const taken = [...faded.values()];
    const lighter = DIM_AREA.filter((t) => t > 0).map((t) => `#${mix(color.replace(/^#/, ""), page.replace(/^#/, ""), t)}`).filter((c) => strong(c) >= floor);
    const apart = (c: string) => taken.every((o) => contrastRatio(c, o) >= STEP_ALONE || (tellApart(c, o) && contrastRatio(c, o) >= STEP_APART));
    faded.set(color, lighter.find(apart) ?? lighter.find((c) => taken.every((o) => tellApart(c, o))) ?? dimColor(color, theme));
  }
  return (color) => faded.get(color) ?? dimColor(color, theme);
}

const CARRIES = 4.5;
/** A colour that carries text: a little darker where that lets white be read on it; a light one stays, for dark text. */
export function carryText(color: string): string {
  const c = color.replace("#", "");
  if (contrastRatio(c, "FFFFFF") < 3) return `#${c}`;
  let t = 0;
  while (contrastRatio(mix(c, "000000", t), "FFFFFF") < CARRIES) t += 0.05;
  return t ? `#${mix(c, "000000", t)}` : `#${c}`;
}
/** The text on such a colour. */
export const inkOn = (color: string): string => (contrastRatio(color, "#FFFFFF") >= CARRIES ? "#FFFFFF" : "#1E293B");
