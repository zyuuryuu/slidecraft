/**
 * shape-style.ts — #1153: a shape's fill and outline when it leaves them to the theme (pure, R2).
 *
 * PowerPoint writes a freshly drawn shape with no fill of its own: <p:style> names an entry of the theme's format scheme
 * (<a:fillRef idx="1">, <a:lnRef idx="2">) and the colour that takes the place of that entry's "phClr". Reading only
 * <p:spPr> dropped such shapes from the preview altogether. `withThemeStyle` writes the entry out into <p:spPr>, so
 * every reader after it sees a shape that states its own fill and outline. What the shape does state is never touched.
 */

/** The theme's fill and line entries (raw XML), in order: `idx` 1 is the first. */
export interface ShapeStyles { fills: string[]; lines: string[] }

const FILL = /<a:(noFill|solidFill|gradFill|blipFill|pattFill|grpFill)\b[^>]*?(?:\/>|>[\s\S]*?<\/a:\1>)/;
const LINE = /<a:ln\b[^>]*?(?:\/>|>[\s\S]*?<\/a:ln>)/;

export function themeShapeStyles(themeXml: string): ShapeStyles {
  const list = (tag: string) => themeXml.match(new RegExp(`<a:${tag}>[\\s\\S]*?</a:${tag}>`))?.[0] ?? "";
  return { fills: list("fillStyleLst").match(new RegExp(FILL, "g")) ?? [], lines: list("lnStyleLst").match(new RegExp(LINE, "g")) ?? [] };
}

/** The reference's colour element, split so that the theme entry's own changes (tint, shade …) can follow its own. */
function refColor(ref: string): { tag: string; val: string; mods: string } | undefined {
  const m = ref.match(/<a:(schemeClr|srgbClr) val="(\w+)"\s*(?:\/>|>([\s\S]*?)<\/a:\1>)/);
  return m ? { tag: m[1], val: m[2], mods: m[3] ?? "" } : undefined;
}

/** Entry `idx` of `entries` with the reference's colour in it. undefined = idx 0, or an entry the theme does not have. */
function entry(sp: string, tag: "fillRef" | "lnRef", entries: readonly string[]): string | undefined {
  const ref = sp.match(new RegExp(`<a:${tag} idx="(\\d+)"\\s*(?:/>|>([\\s\\S]*?)</a:${tag}>)`));
  const xml = ref && entries[Number(ref[1]) - 1];
  if (!xml) return undefined;
  const c = refColor(ref[2] ?? "");
  if (!c) return xml;
  return xml.replace(/<a:schemeClr val="phClr"\s*(?:\/>|>([\s\S]*?)<\/a:schemeClr>)/g, (_, mods?: string) => `<a:${c.tag} val="${c.val}">${c.mods}${mods ?? ""}</a:${c.tag}>`);
}

/** `spPr` (of the shape or connector `sp`) with the theme's fill and outline written out where it states none. */
export function withThemeStyle(spPr: string, sp: string, styles: ShapeStyles): string {
  if (!sp.includes("<p:style>")) return spPr;
  const ownLine = spPr.match(LINE)?.[0];
  const beforeLine = ownLine ? spPr.slice(0, spPr.indexOf(ownLine)) : spPr;
  const fill = FILL.test(beforeLine) ? "" : entry(sp, "fillRef", styles.fills) ?? "";

  const themed = ownLine && FILL.test(ownLine) ? undefined : entry(sp, "lnRef", styles.lines);
  let line = ownLine ?? "";
  if (themed && !ownLine) line = themed;
  else if (themed && ownLine) {
    // The shape changes part of the outline (its width, say): keep that, take the colour from the theme.
    const open = ownLine.match(/<a:ln\b[^>]*?(?=\/?>)/)![0];
    const width = themed.match(/<a:ln\b[^>]*\bw="(\d+)"/)?.[1];
    const inner = ownLine.endsWith("/>") ? "" : ownLine.slice(ownLine.indexOf(">") + 1, -"</a:ln>".length);
    line = `${open}${/\bw="/.test(open) || !width ? "" : ` w="${width}"`}>${themed.match(FILL)?.[0] ?? ""}${inner}</a:ln>`;
  }
  const rest = ownLine ? spPr.slice(beforeLine.length + ownLine.length) : "";
  const end = beforeLine.lastIndexOf("</p:spPr>");
  return ownLine ? `${beforeLine}${fill}${line}${rest}` : end < 0 ? spPr : `${beforeLine.slice(0, end)}${fill}${line}${beforeLine.slice(end)}`;
}
