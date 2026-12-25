/**
 * figure-colors.ts — #945: the colours of a figure the author gave none, taken from the template's theme.
 *
 * The box colour and its ink are the table header's (tableHeaderColors, #869), so a figure and a table on one slide
 * match. Large panels (KPI cards, quadrant cells) stay quiet, like the table's banded rows. A theme that cannot be read
 * gives undefined, and the figure keeps the built-in navy.
 *
 * Pure (R2).
 */
import { mix, tableHeaderColors } from "./table-ooxml";
import { contrastRatio } from "./layout-block-paint";
import type { FigureColors, ThemeConfig } from "./theme";

const BOX_VISIBLE = 1.5; // a box closer than this to what lies behind it sinks into the page
const READABLE = 4.5;

/** `color`, moved toward `ink` only as far as text on `surface` needs to be readable. */
function readableOn(color: string, surface: string, ink: string): string {
  for (let t = 0; t < 1; t += 0.1) {
    const c = mix(color, ink, t);
    if (contrastRatio(c, surface) >= READABLE) return c;
  }
  return ink;
}

/** `backdrop`: the colour behind the figure (figureBackdrop); undefined = unknown (a picture). */
export function figureColors(themeColors: Readonly<Record<string, string>> | undefined, backdrop?: string): FigureColors | undefined {
  const { fill, text, body } = tableHeaderColors(themeColors);
  if (!body) return undefined;
  const page = (backdrop ?? body.fill).replace(/^#/, "");
  const [near, far] = [body.fill, body.text].sort((a, b) => contrastRatio(a, page) - contrastRatio(b, page));
  // A panel in the accent itself (a cover, a side band): the box takes the page's opposite instead.
  const box = contrastRatio(fill, page) >= BOX_VISIBLE ? { fill, ink: text } : { fill: far, ink: near };
  const surface = body.band;
  const on = (color: string) => `#${readableOn(color, surface, body.text)}`;
  return {
    box: { fill: `#${box.fill}`, ink: `#${box.ink}`, accent: `#${box.ink}` },
    surface: { fill: `#${surface}`, ink: `#${body.text}`, sub: `#${body.text}`, accent: on(fill), up: on("10B981"), down: on("EF4444") },
    line: `#${mix(page, far, 0.5)}`,
    lane: { bands: [`#${mix(body.fill, body.text, 0.03)}`, `#${body.band}`], border: `#${body.border}` },
  };
}

/** `theme` with those colours: boxes, connectors and the accents a figure draws on the page. */
export function withFigureColors(theme: ThemeConfig, colors: FigureColors | undefined): ThemeConfig {
  if (!colors) return theme;
  const box = colors.box.fill.slice(1);
  return {
    ...theme,
    palette: { ...theme.palette, navy: box, accent: box },
    diagram_style: { ...theme.diagram_style, edge_color: colors.line },
    figure: colors,
  };
}
