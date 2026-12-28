/** figure-summary.ts — the slide form's one-line hint of what a body visual is (FigureList and the guide rows). */
import type { TFunction } from "i18next";
import type { FigureBlock, SlideIR } from "../../engine/slide-schema";
import { slideFigures } from "../../engine/slide-figures";
import { figureNotation, type NotationId } from "../../engine/slide-notations";
import { isSvgText } from "../../engine/layout-block-media";
import { isLayoutBlock, parseLayoutBlock, type LNode } from "../../engine/layout-block-parse";

export interface FigureAt { figure: number; block: FigureBlock }

/** The slide's body visuals of one notation, each with its place in slideFigures. */
export function figuresOf(slide: SlideIR, id: NotationId): FigureAt[] {
  return slideFigures(slide).flatMap((block, figure) => (figureNotation(block) === id ? [{ figure, block }] : []));
}

/** The user's word for a body visual. */
export function figureLabel(f: FigureBlock, t: TFunction): string {
  return f.kind === "code" && isLayoutBlock(f) ? t("slideForm.layoutBlock.label") : t(`slideEditor.figureKind.${f.kind}`);
}

const firstLine = (s: string) => s.split("\n").find((l) => l.trim() !== "")?.trim() ?? "";

/** A ```layout block's headings (its plain text when it has none), in order. */
function layoutTexts(src: string): string {
  const texts: { tag: string; text: string }[] = [];
  const walk = (n: LNode): void => {
    if (n.t === "text") texts.push(n);
    else if (n.t === "box") n.children.forEach(walk);
    else if (n.t === "svg") for (const x of n.shapes) if (isSvgText(x)) texts.push({ tag: "p", text: x.lines.map((l) => l.parts.map((q) => q.text).join("")).join(" ") });
  };
  walk(parseLayoutBlock(src).root);
  const heads = texts.filter((x) => x.tag !== "p");
  return (heads.length > 0 ? heads : texts).map((x) => x.text).filter(Boolean).join(" / ");
}

/** Diagram type + first label / first line / alt / table size / card headings. */
export function figureSummary(f: FigureBlock, t: TFunction): string {
  switch (f.kind) {
    case "diagram": return [f.yaml.match(/^type:\s*(\S+)/m)?.[1], f.yaml.match(/label:\s*(.+)/)?.[1]?.trim()].filter(Boolean).join(" · ");
    case "mermaid": return firstLine(f.mermaid);
    case "table": return t("slideForm.table.size", { rows: Math.max(0, f.rows.length - 1), cols: f.rows[0]?.length ?? 0 });
    case "code": return isLayoutBlock(f) ? layoutTexts(f.content) : [f.lang, firstLine(f.content)].filter(Boolean).join(" · ");
    case "image": return f.alt;
  }
}
