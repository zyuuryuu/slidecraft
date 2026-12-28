/** inline-segments.tsx — inline formatting (bold, link, …) as the preview draws it. */
import type { CSSProperties } from "react";
import type { InlineSegment } from "../engine/slide-schema";

export function renderSegments(segments: InlineSegment[]) {
  return segments.map((seg, i) => {
    const style: CSSProperties = {};
    if (seg.bold) style.fontWeight = "bold";
    if (seg.italic) style.fontStyle = "italic";
    // #393: strike / link mirror the export's strike="sngStrike" / hlinkClick (underlined, not
    // navigable in the preview). Code carries no font pin — the export doesn't either (master fonts).
    const deco = [seg.href && "underline", seg.strike && "line-through"].filter(Boolean).join(" ");
    if (deco) style.textDecoration = deco;
    return (
      <span key={i} style={style}>
        {seg.text}
      </span>
    );
  });
}
