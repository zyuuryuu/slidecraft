/** slide-paragraph.tsx — one paragraph of a placeholder in the slide preview (also HTML / PDF / PNG). */
import type { Paragraph } from "../engine/slide-schema";
import type { PlaceholderStyle } from "../engine/template-loader";
import { isBlankParagraphs } from "../engine/placeholder-binding";
import { gapAbovePt, lineFactor, paragraphIndent } from "../engine/list-indent";
import type { runFonts } from "../engine/cjk-class";
import { markSize } from "../engine/list-marker-style";
import { renderSegments } from "./inline-segments";

/** Line height (em) of placeholder text at 100% line spacing. */
export const PREVIEW_LINE_HEIGHT = 1.3;

/** `marker` — what stands before the text (list-marker-style.markerTexts): the level's own bullet, or the item's number.
 *  A numbered item shows `N.` even when the master has no glyph, matching the export's buAutoNum. */
export function renderParagraph(paras: Paragraph[], idx: number, s: PlaceholderStyle, scale: number, marker: string, fonts?: ReturnType<typeof runFonts>) {
  const para = paras[idx];
  const level = para.bullet ? (para.level ?? 0) : 0;
  const look = para.bullet ? s.levelMarks?.[level] : undefined;
  // Font size for a nested level: the layout/master's own lvl2-4 style when extractStyle found one,
  // else its computed step-down fallback (nested-level-font.nestedLevelFontSize) — level 0 is
  // untouched (no override), keeping a flat deck's preview byte-identical to before #103.
  const nestedSize = level > 0 ? s.levelFontSizes?.[level - 1] : undefined;
  // Levels inherit nothing from each other: a nested item takes its own level's colour and weight, not the first level's.
  const color = level > 0 && look?.textColor && look.textColor !== s.fontColor ? look.textColor : undefined;
  const bold = level > 0 && look && !!look.bold !== s.bold ? !!look.bold : undefined;
  // #954: the template's own indent and paragraph gap (list-indent — the values the PPTX has).
  const { marL, indent } = paragraphIndent(para, s.levelSpacing);
  const gap = gapAbovePt(paras, idx, s.levelSpacing, s.fontSize);
  const line = lineFactor(para, s.levelSpacing); // #977: the template's own line spacing
  const px = (pt: number) => `${pt * (scale / 72)}px`;
  // The marker fills the hanging indent; a wider one ("10.") pushes the text right, as PowerPoint does.
  const box = indent < 0
    ? { display: "inline-block", minWidth: px(-indent), textIndent: 0, textAlign: "left" as const }
    : { marginRight: "0.4em" };
  const size = para.ordered ? look?.size : markSize(look);
  // The size goes on an inner span: on the box it would change the line's height.
  const inner = size ? { fontSize: "em" in size ? `${size.em}em` : px(size.pt), lineHeight: 0 } : undefined;
  return (
    <div
      key={idx}
      style={{
        ...(line !== 1 ? { lineHeight: PREVIEW_LINE_HEIGHT * line } : {}),
        ...(gap > 0 ? { marginTop: px(gap) } : {}),
        ...(marL ? { paddingLeft: px(marL) } : {}),
        ...(indent ? { textIndent: px(indent) } : {}),
        ...(nestedSize ? { fontSize: nestedSize * (scale / 72) } : {}),
        ...(color ? { color: `#${color}` } : {}),
        ...(bold !== undefined ? { fontWeight: bold ? "bold" : "normal" } : {}),
        ...(para.heading ? { fontWeight: "bold" } : {}),
        ...(para.segments.some((g) => g.text.includes("\n")) ? { whiteSpace: "pre-line" } : {}), // a break drawn-text put in
      }}
    >
      {marker && (
        <span style={{ ...box, ...(look?.color ? { color: `#${look.color}` } : {}) }}>
          {inner ? <span style={inner}>{marker}</span> : marker}
        </span>
      )}
      {isBlankParagraphs([para]) ? <br /> : renderSegments(para.segments, fonts?.bold?.css, fonts?.sign?.css)}{/* #1145: a blank line is one line tall, as in the PPTX */}
    </div>
  );
}
