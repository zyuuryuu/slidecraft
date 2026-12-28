/**
 * chart-own-colors.ts — the colours an author gives to names of a chart (`colors: [{name, color}]`), so that a region or
 * a product has one colour on every slide, the same as `var(--accentN)` in the text around the chart.
 *
 * The other series take what is left of the palette, without a colour that could be mistaken for a given one. The shapes
 * and the native charts read these functions (R8). Pure (R2).
 */
import { opinionColors } from "./opinion-colors";
import { BUILTIN_SERIES, highlightFirst, tellApart } from "./series-colors";
import type { ThemeConfig } from "./theme";

export type NamedColor = { name: string; color: string };
/** The template's accents by name ("accent1" …), each different from the ones before it (series-colors.namedAccents), and
 *  `page`, what the chart lies on. */
export type Accents = Readonly<Record<string, string>>;

export const accentsOn = (theme: ThemeConfig): Accents => ({ ...theme.figure?.accents, page: theme.diagram_style.slide_bg ?? "#FFFFFF" });

/** The colours of the parts of a whole: where no colour is given at all and the names say an opinion (満足 / どちらでもない / 不満),
 *  the good side green and the bad side red, as split bars in tables (opinion-colors); else colorsByName. */
export const partColors = (...[palette, names, highlighted, colors, accents]: Parameters<typeof colorsByName>): readonly string[] =>
  (!colors?.length && accents?.page && opinionColors(names, accents.page.replace("#", ""))?.map((c) => `#${c}`)) || colorsByName(palette, names, highlighted, colors, accents);

/** "accent1" … "accent6" when the colour written is one of them; `var(--accent2)`, as in a layout block, is accent2. */
export const accentOf = (written: string): string | undefined => /^(?:var\(\s*--)?(accent[1-6])\s*\)?$/i.exec(written.trim())?.[1].toLowerCase();

/** The colour written, as "#RRGGBB"; undefined when it is none. */
export function readColor(written: string, accents?: Accents): string | undefined {
  const accent = accentOf(written);
  if (accent) return accents?.[accent] ?? BUILTIN_SERIES[Number(accent.slice(-1)) - 1];
  const hex = /^#?([0-9a-f]{6})$/i.exec(written.trim());
  return hex ? `#${hex[1].toUpperCase()}` : undefined;
}

/** The colour given to `name`. */
export function ownColor(colors: readonly NamedColor[] | undefined, name: string, accents?: Accents): string | undefined {
  const own = name ? colors?.find((c) => c.name === name) : undefined;
  return own && readColor(own.color, accents);
}

/** The colour of each series (or slice): the given one, else the palette's, the highlighted ones first in line. */
export function colorsByName(palette: readonly string[], names: readonly string[], highlighted: readonly boolean[], colors?: readonly NamedColor[], accents?: Accents): readonly string[] {
  const own = names.map((n) => ownColor(colors, n, accents));
  if (own.every((c) => c === undefined)) return highlightFirst(palette, highlighted);
  const free = palette.filter((c) => own.every((o) => o === undefined || tellApart(o, c)));
  const left = own.flatMap((c, i) => (c === undefined ? [i] : []));
  const rest = highlightFirst(free.length ? free : palette, left.map((i) => highlighted[i]));
  return own.map((c, i) => c ?? rest[left.indexOf(i) % rest.length]);
}

/** Colours that take no effect, in words for the review list. `known` = the names that have a colour. */
export function colorProblems(colors: readonly NamedColor[] | undefined, known: readonly string[]): string[] {
  const lost = (colors ?? []).filter((c) => !known.includes(c.name)).map((c) => c.name || "（名前なし）");
  const bad = (colors ?? []).filter((c) => !readColor(c.color)).map((c) => `${c.name}: ${c.color}`);
  return [
    ...(lost.length ? [`colors（色）の名前がグラフにないか、色を付けられません: ${lost.join(" / ")}`] : []),
    ...(bad.length ? [`colors の色は accent1 から accent6 か "#RRGGBB" で書きます。使えない色: ${bad.join(" / ")}`] : []),
  ];
}
