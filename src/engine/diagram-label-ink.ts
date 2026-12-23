/**
 * diagram-label-ink.ts — #925: ink for the text a figure draws beside its lines and group frames.
 *
 * Lines and frames are a quiet grey, too light for text on a light page (about 2.4:1). A label follows the colour the
 * user chose for its line / frame; without one it is judged against what lies behind it: a node box (on a short edge the
 * label reaches onto one), else the innermost filled group, else a swimlane band, else the page.
 *
 * Pure (R2).
 */
import { EdgeStyleSchema, GroupStyleSchema, type DiagramSpec } from "./schema";
import type { ThemeConfig } from "./theme";
import { contrastRatio } from "./layout-block-paint";

/** What a node-edge figure has drawn under its labels. `nodes` = the boxes that fill their whole rectangle. */
export interface Drawn {
  spec: DiagramSpec;
  groups: GroupBoxes;
  nodes?: readonly { x: number; y: number; w: number; h: number; fill: string }[];
}

export type GroupBoxes = ReadonlyMap<string, readonly [number, number, number, number]>;

const DARK_INK = "#1E293B";
const LIGHT_INK = "#F1F5F9";
const LANE_BAND = "#F8FAFC"; // the default swimlane bands are light

/** The schema fills these greys in when a style names no colour, so they mean "not chosen". */
const UNCHOSEN = new Set([EdgeStyleSchema.parse({}).color, GroupStyleSchema.parse({}).border].map((c) => c.toUpperCase()));

/** The colour the user chose for a line / frame, or undefined for none (the schema's default included). */
const chosenColor = (color: string | undefined): string | undefined => (color && !UNCHOSEN.has(color.toUpperCase()) ? color : undefined);

const pageColor = (theme: ThemeConfig): string => theme.diagram_style.slide_bg ?? "#FFFFFF";

const inkOn = (surface: string): string => (contrastRatio(LIGHT_INK, surface) > contrastRatio(DARK_INK, surface) ? LIGHT_INK : DARK_INK);

/** The colour behind a point of the figure. */
function surfaceAt(at: { x: number; y: number }, { spec, groups: boxes, nodes = [] }: Drawn, theme: ThemeConfig): string {
  const node = nodes.find((n) => at.x >= n.x && at.x <= n.x + n.w && at.y >= n.y && at.y <= n.y + n.h);
  if (node) return node.fill;
  const area = (id: string) => { const [x0, y0, x1, y1] = boxes.get(id)!; return (x1 - x0) * (y1 - y0); };
  const [inner] = spec.groups
    .filter((g) => { const b = boxes.get(g.id); return !!g.style?.fill && !!b && at.x >= b[0] && at.x <= b[2] && at.y >= b[1] && at.y <= b[3]; })
    .sort((a, b) => area(a.id) - area(b.id)); // a nested group's box lies inside its parent's
  return inner?.style?.fill ?? (spec.lanes.length > 0 ? LANE_BAND : pageColor(theme));
}

/** Ink for a label centred on `at`: the chosen colour of its line / frame, else dark or light, whichever reads better there. */
export function labelInk(color: string | undefined, at: { x: number; y: number }, drawn: Drawn, theme: ThemeConfig): string {
  return chosenColor(color) ?? inkOn(surfaceAt(at, drawn, theme));
}

/** Ink for a label drawn straight on the page (sequence messages, fragment conditions). */
export function pageLabelInk(theme: ThemeConfig): string {
  return inkOn(pageColor(theme));
}
