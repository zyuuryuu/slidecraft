/**
 * TemplateLayer.tsx — what a template itself draws on a page: the shapes, pictures and fixed texts (a cover's
 * "日付 / 部署") of its master, or of a layout, under the slide's content. #1163: in the order the template stacks them.
 */
import type * as React from "react";
import type { DecoRect, ImageDeco, StaticText, ThemeFonts } from "../engine/template-loader";
import { staticFontFamily } from "../engine/cjk-class";
import { renderDeco, renderImageDeco } from "./template-decos";
import { SLIDE_H, SLIDE_W } from "./slide-size";
import { insetPadding } from "./text-inset-css";

function renderStaticText(st: StaticText, key: string, scale: number, themeFonts: ThemeFonts | undefined): React.ReactNode {
  const s = st.style;
  return (
    <div
      key={key}
      style={{
        position: "absolute",
        left: `${(s.x / SLIDE_W) * 100}%`,
        top: `${(s.y / SLIDE_H) * 100}%`,
        width: `${(s.w / SLIDE_W) * 100}%`,
        height: `${(s.h / SLIDE_H) * 100}%`,
        fontSize: s.fontSize * (scale / 72),
        color: `#${s.fontColor}`,
        fontWeight: s.bold ? "bold" : "normal",
        textAlign: s.align === "ctr" ? "center" : s.align === "r" ? "right" : "left",
        fontFamily: staticFontFamily(st.flow, themeFonts),
        // #987: like PowerPoint, text spills out of its box unless the shape says clip, and a one-line label stays
        // one line. Flex, because an overflowing line ignores text-align: a right-aligned one must spill left.
        overflow: st.flow?.clip ? "hidden" : "visible",
        lineHeight: 1.2,
        ...(st.rot ? { transform: `rotate(${st.rot}deg)` } : {}), // #1119
        ...insetPadding(s.insets, scale), // #966
        ...(st.flow?.oneLine
          ? { whiteSpace: "pre" as const, display: "flex", justifyContent: s.align === "ctr" ? "center" : s.align === "r" ? "flex-end" : "flex-start" }
          : { whiteSpace: "pre-wrap" as const }),
      }}
    >
      {st.text}
    </div>
  );
}

interface TemplateLayerProps {
  decorations?: readonly DecoRect[];
  images?: readonly ImageDeco[];
  texts?: readonly StaticText[];
  scale: number;
  themeFonts?: ThemeFonts;
}

export default function TemplateLayer({ decorations = [], images = [], texts = [], scale, themeFonts }: TemplateLayerProps) {
  // Of one shape (same z), the picture it is filled with lies under its outline, and its text on top.
  const stack = [
    ...images.map((im, i) => ({ z: im.z ?? 0, node: renderImageDeco(im, `img-${i}`, scale) })),
    ...decorations.map((d, i) => ({ z: d.z ?? 0, node: renderDeco(d, `deco-${i}`, scale) })),
    ...texts.map((st, i) => ({ z: st.z ?? 0, node: renderStaticText(st, `static-${i}`, scale, themeFonts) })),
  ];
  return <>{stack.sort((a, b) => a.z - b.z).map((s) => s.node)}</>;
}
