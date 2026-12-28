/**
 * shape-walk.ts — #1163: the shapes, pictures and connectors of a layout or master in the order they are stacked
 * (pure, R2). Whoever reads decorations, pictures or fixed text goes through this one walk, so all three agree on what
 * lies on top of what, and on where a group puts its children.
 */
import { type Xf, IDENTITY_XF, composeXf, groupChildren, parseGroupXf, propBlock, topLevelBlocks } from "./ooxml-geom";

export interface DrawnShape {
  kind: "sp" | "pic" | "cxnSp";
  xml: string;
  xf: Xf; // from the shape's own coordinates to the slide's, through every group around it
  z: number; // its place in the stack: a higher one is drawn over a lower one
}

const FILL = /<a:(?:solidFill|gradFill|blipFill|pattFill)\b[\s\S]*?<\/a:(?:solidFill|gradFill|blipFill|pattFill)>|<a:noFill\s*\/>/;

/** `xml` = a normalized part, or a group's children. A shape that takes its group's fill gets that fill written in. */
export function drawnShapes(xml: string): DrawnShape[] {
  const out: DrawnShape[] = [];
  const walk = (level: string, xf: Xf, groupFill: string | undefined): void => {
    const flat = (s: string) => {
      for (const m of s.matchAll(/<p:(sp|pic|cxnSp)>[\s\S]*?<\/p:\1>/g)) {
        const own = groupFill ? m[0].replace(/<a:grpFill\s*\/>/, groupFill) : m[0];
        out.push({ kind: m[1] as DrawnShape["kind"], xml: own, xf, z: out.length });
      }
    };
    let at = 0;
    for (const grp of topLevelBlocks(level, "p:grpSp")) {
      const start = level.indexOf(grp, at);
      flat(level.slice(at, start));
      const grpSpPr = propBlock(grp, "p:grpSpPr") ?? "";
      const gx = parseGroupXf(grpSpPr);
      // A group with no coordinates of its own leaves its children in its parent's.
      walk(groupChildren(grp, grpSpPr), gx ? composeXf(xf, gx) : xf, grpSpPr.match(FILL)?.[0] ?? groupFill);
      at = start + grp.length;
    }
    flat(level.slice(at));
  };
  walk(xml, IDENTITY_XF, undefined);
  return out;
}
