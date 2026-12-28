/**
 * figure-drawn-text.ts — #1118: the texts a figure really shows, read off the ONE painter (paintDiagram) through a
 * target that only notes them. So nothing has to list which type draws which field (R8). Pure logic (R2).
 */
import type { DiagramSpec } from "./schema";
import type { DrawTarget } from "./draw-target";
import { paintDiagram } from "./diagram-painter";

/** The texts of an embedded figure (its `title` only where the type writes it itself), one entry per text box. */
export function drawnTexts(spec: DiagramSpec): string[] {
  const out: string[] = [];
  const none = () => {};
  const target: DrawTarget = {
    background: none, beginGroup: none, endGroup: none, shape: none, line: none, wedge: none, path: none, image: none,
    text: (lines) => { out.push(lines.map((l) => l.text).join("\n")); },
  };
  paintDiagram(target, spec, { omitTitle: true, useHeaderBar: false });
  return out;
}
