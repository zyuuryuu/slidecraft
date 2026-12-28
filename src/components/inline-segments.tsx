/** inline-segments.tsx — inline formatting (bold, link, …) as the preview draws it. */
import type { CSSProperties } from "react";
import type { InlineSegment } from "../engine/slide-schema";
import { SIGN, signParts } from "../engine/real-bold";

/** `boldFamily`, `signCss`: the typeface of bold text and the look of a number's minus sign, when they are not the box's own (real-bold). */
export function renderSegments(segments: InlineSegment[], boldFamily?: string, signCss?: (bold: boolean) => CSSProperties | undefined) {
  return segments.map((seg, i) => {
    const style: CSSProperties = {};
    if (seg.bold) { style.fontWeight = "bold"; if (boldFamily) style.fontFamily = boldFamily; }
    if (seg.italic) style.fontStyle = "italic";
    // #393: strike / link mirror the export's strike="sngStrike" / hlinkClick (underlined, not
    // navigable in the preview). Code carries no font pin — the export doesn't either (master fonts).
    const deco = [seg.href && "underline", seg.strike && "line-through"].filter(Boolean).join(" ");
    if (deco) style.textDecoration = deco;
    const sign = seg.text.includes(SIGN) ? signCss?.(!!seg.bold) : undefined;
    return (
      <span key={i} style={style}>
        {sign ? signParts(seg.text).map((t, k) => (t === SIGN ? <span key={k} style={sign}>{t}</span> : t)) : seg.text}
      </span>
    );
  });
}
