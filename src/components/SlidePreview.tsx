/**
 * SlidePreview.tsx — WYSIWYG-style slide preview driven by template data.
 *
 * Renders slides using actual placeholder positions, colors, and decorative
 * shapes extracted from the template PPTX, ensuring preview matches output.
 */

import { findSlideLayout } from "../engine/body-arrange-layout";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import mermaid from "mermaid";
import type { DeckIR, SlideIR, Paragraph, InlineSegment, ImageRect } from "../engine/slide-schema";
import { parseInline } from "../engine/md-inline";
import type { TemplateData, LayoutInfo, DecoRect, StaticText, ImageDeco, PlaceholderStyle, ThemeFonts } from "../engine/template-loader";
import { resolveFontToken } from "../engine/master-remake";
import { autoSelectLayout } from "../engine/template-loader";
import { buildCatalog, isSectionFooterTarget } from "../engine/template-catalog";
import { bindContentByRole } from "../engine/placeholder-binding";
import { planFieldRescue, applyFieldRescue } from "../engine/field-rescue";
import { FieldNoteLayer } from "./FieldNoteLayer";
import { insetPadding } from "./text-inset-css";
import { cellAlign, computeColumnWidthsEmu, computeNumericColumns, tableFit, tableRowHeightsEmu, TABLE_CELL_IN } from "../engine/table-layout";
import { isAnchor, isBandRow, tableGrid } from "../engine/table-merge";
import { tableHeaderColors } from "../engine/table-ooxml";
import { figureDrawRegion } from "../engine/figure-draw-region";
import { imagePlaceholder, imageRect, figureAt, figureRegions } from "../engine/visual-placement";
import { isGroupedLayout, expandGroups, groupCellOverlay } from "../engine/group-binding";
import { isGroupedSlide } from "../engine/slide-markers";
import { isEmptyOverlay, paintGroupOverlay } from "../engine/group-overlay";
import { renderPaintToSvg } from "../engine/svg-writer";
import { materializeDerivedSlides, sectionFooterFor } from "../engine/deck-sections";
import { cjkFontFamily } from "../engine/font-stack";
import { diagramFontsFor } from "../engine/diagram-fonts";
import { figureBackdrop } from "../engine/figure-backdrop";
import { isLayoutBlock } from "../engine/layout-block-parse";
import { paintLayoutBlock } from "../engine/layout-block-paint";
import { cjkClassForStyle, pageFontFamily, staticFontFamily, tableFontFamily } from "../engine/cjk-class";
import { MERMAID_CONFIG } from "./mermaid";
import { mermaidToDiagramSpec, diagramSpecToYaml } from "../engine/mermaid-to-diagram";
import DiagramSvgOverlay from "./DiagramSvgOverlay";
import BeforeAfterOverlay from "./BeforeAfterOverlay";
import FigureMarksLayer from "./FigureMarksLayer";
import { useSlideImageLayer } from "./SlideImageLayer";
import { orderedNumbers } from "../engine/list-markers";
import { titleFontPt } from "../engine/title-fit";
import { gapAbovePt, lineFactor, paragraphIndent } from "../engine/list-indent";
import { captionScrims } from "../engine/caption-scrim";

// ── Mermaid initialization (shared with the PPTX export for WYSIWYG parity) ──
mermaid.initialize(MERMAID_CONFIG);

// ── Global counter for unique Mermaid render IDs ──
let mermaidIdCounter = 0;


// ── Direct Mermaid syntax renderer (for ```mermaid blocks) ──
function MermaidDirect({ mermaidSyntax, width, height, instanceId, svgCache }: { mermaidSyntax: string; width: string; height: string; instanceId?: string; svgCache?: string }) {
  // svgCache = an export-time pre-rendered SVG (deck-html-export). Seeding it as the initial
  // state makes the SVG present SYNCHRONOUSLY, so SSR (react-dom/server, no effects) captures it
  // instead of an empty box. In the live preview svgCache is absent and the effect renders it.
  const [svg, setSvg] = useState(svgCache ?? "");
  const cancelRef = useRef(false);

  useEffect(() => {
    cancelRef.current = false;
    if (!mermaidSyntax.trim()) return;
    const id = instanceId ? `mmd-direct-${instanceId}-${++mermaidIdCounter}` : `mmd-direct-${++mermaidIdCounter}`;
    mermaid.render(id, mermaidSyntax).then(({ svg: rendered }) => {
      if (!cancelRef.current) setSvg(rendered);
    }).catch(() => {
      if (!cancelRef.current) setSvg("");
    });
    return () => { cancelRef.current = true; };
  }, [mermaidSyntax, instanceId]);

  // Empty input renders nothing without a synchronous setState — the (possibly stale) svg is
  // simply not shown, and the next non-empty render replaces it.
  const shownSvg = mermaidSyntax.trim() ? svg : "";
  const fittedSvg = shownSvg.replace(
    /<svg([^>]*)>/,
    (_match, attrs) => {
      const wMatch = attrs.match(/width="([\d.]+)/);
      const hMatch = attrs.match(/height="([\d.]+)/);
      const origW = wMatch ? wMatch[1] : "400";
      const origH = hMatch ? hMatch[1] : "300";
      const cleaned = attrs
        .replace(/width="[^"]*"/g, "")
        .replace(/height="[^"]*"/g, "")
        .replace(/style="[^"]*"/g, "");
      return `<svg${cleaned} viewBox="0 0 ${origW} ${origH}" preserveAspectRatio="xMidYMid meet" style="width:100%;height:100%;">`;
    },
  );

  return (
    <div
      style={{ width, height, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}
      dangerouslySetInnerHTML={{ __html: fittedSvg }}
    />
  );
}

// ── Slide dimensions (inches) — exported so the HTML exporter sizes its stage to the
//    EXACT px the card renders at (SLIDE_W × scale), keeping the stage flush with the slide. ──
export const SLIDE_W = 13.33;
export const SLIDE_H = 7.5;

/** Line height (em) of placeholder text at 100% line spacing. */
const PREVIEW_LINE_HEIGHT = 1.3;

// ── Render inline segments ──

function renderSegments(segments: InlineSegment[]) {
  return segments.map((seg, i) => {
    const style: React.CSSProperties = {};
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

/** A table cell's inline markdown (#395 — same parser as the export's table-ooxml). A markup-free
 *  cell stays a bare text node, so existing tables' preview/HTML export markup is unchanged. */
function renderCell(cell: string) {
  const segs = parseInline(cell);
  return segs.length === 1 && Object.keys(segs[0]).length === 1 ? cell : renderSegments(segs);
}

/** `num` — the item's number when it is an ordered (#394) bullet (list-markers.orderedNumbers, the same
 *  count the serializer writes), else 0. A numbered item shows `N.` even when the master has no glyph,
 *  matching the export's buAutoNum, which overrides the master's bullet (or its absence). */
function renderParagraph(paras: Paragraph[], idx: number, s: PlaceholderStyle, scale: number, num = 0) {
  const para = paras[idx];
  const level = para.bullet ? (para.level ?? 0) : 0;
  // Font size for a nested level: the layout/master's own lvl2-4 style when extractStyle found one,
  // else its computed step-down fallback (nested-level-font.nestedLevelFontSize) — level 0 is
  // untouched (no override), keeping a flat deck's preview byte-identical to before #103.
  const nestedSize = level > 0 ? s.levelFontSizes?.[level - 1] : undefined;
  // #954: the template's own indent and paragraph gap (list-indent — the values the PPTX has).
  const { marL, indent } = paragraphIndent(para, s.levelSpacing);
  const gap = gapAbovePt(paras, idx, s.levelSpacing, s.fontSize);
  const line = lineFactor(para, s.levelSpacing); // #977: the template's own line spacing
  const px = (pt: number) => `${pt * (scale / 72)}px`;
  // The marker fills the hanging indent; a wider one ("10.") pushes the text right, as PowerPoint does.
  const marker = indent < 0
    ? { display: "inline-block", minWidth: px(-indent), textIndent: 0, textAlign: "left" as const }
    : { marginRight: "0.4em" };
  return (
    <div
      key={idx}
      style={{
        ...(line !== 1 ? { lineHeight: PREVIEW_LINE_HEIGHT * line } : {}),
        ...(gap > 0 ? { marginTop: px(gap) } : {}),
        ...(marL ? { paddingLeft: px(marL) } : {}),
        ...(indent ? { textIndent: px(indent) } : {}),
        ...(nestedSize ? { fontSize: nestedSize * (scale / 72) } : {}),
        ...(para.heading ? { fontWeight: "bold" } : {}),
      }}
    >
      {num > 0 ? (
        <span style={marker}>{num}.</span>
      ) : (
        para.bullet && s.bulletChar && <span style={marker}>{s.bulletChar}</span>
      )}
      {renderSegments(para.segments)}
    </div>
  );
}

// ── Single slide card ──

interface SlideCardProps {
  slide: SlideIR;
  slideIndex: number;
  totalSlides: number;
  layout: LayoutInfo | undefined;
  masterBgColor: string; // hex without #
  masterBackgroundImage?: string; // the master's own <p:bg> picture fill (data: URI) — full-bleed base
  masterBackgroundGradient?: string; // the master's own <p:bg> gradient fill (CSS linear-gradient)
  masterDecorations?: DecoRect[]; // the master's own shapes — painted under the layout's
  masterImages?: ImageDeco[]; // the master's own logos/graphics — painted under the layout's
  masterStaticTexts?: StaticText[]; // the master's own static text labels
  scale: number;
  isActive?: boolean;
  /** In the multi-selection set (highlighted) but not necessarily the focused slide. */
  selected?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  /** When set, the embedded diagram is drag-editable and reports new YAML. */
  onDiagramChange?: (yaml: string) => void;
  /** When set, the embedded image is drag/resize-editable and reports the new rect (inches). */
  onImageRectChange?: (rect: ImageRect) => void;
  /** Static export mode (standalone HTML / SSR): strip all editor chrome — selection
   *  border, hover cursor, click handler, and the synthetic slide-number — so the card
   *  renders as a clean presentation slide. See docs/design/html-output.md (S1). */
  exportMode?: boolean;
  /** 所属章名（#168・案A・chrome 経路）。呼び出し側が deck-sections.sectionFooterFor(deck, slideIndex)
   *  で導出して渡す — PPTX export（placeholder-filler.buildSlideXml）と同じ導出関数（R8）。
   *  null＝章扉より前 or section 無しデッキ＝注入なし。 */
  sectionFooterText?: string | null;
  /** The template's resolved scheme colors (TemplateData.themeColors) — the #402 Before/After overlay
   *  paints in accent1/lt1 like the export's schemeClr. Omitted → neutral fallbacks. */
  themeColors?: Record<string, string>;
  /** The template's theme fontScheme (TemplateData.themeFonts) — resolves a master's raw `+mn-lt` /
   *  `+mj-lt` typeface token to the real brand font before font-family CSS (#532, R8: the ONE resolver
   *  master-remake.resolveFontToken). Omitted → a token still resolves to a real name, never emitted raw. */
  themeFonts?: ThemeFonts;
}

// PowerPoint preset shapes → SVG polygon points (in a 0–100 box, stretched to the shape's rect).
// Covers the presets bundled templates actually use (arrows / triangles / chevrons / polygons).
const DECO_POLYGONS: Record<string, string> = {
  triangle: "50,0 100,100 0,100",
  rtTriangle: "0,0 0,100 100,100",
  diamond: "50,0 100,50 50,100 0,50",
  pentagon: "50,0 100,38 82,100 18,100 0,38",
  hexagon: "25,0 75,0 100,50 75,100 25,100 0,50",
  rightArrow: "0,30 60,30 60,10 100,50 60,90 60,70 0,70",
  leftArrow: "100,30 40,30 40,10 0,50 40,90 40,70 100,70",
  upArrow: "30,100 30,40 10,40 50,0 90,40 70,40 70,100",
  downArrow: "30,0 70,0 70,60 90,60 50,100 10,60 30,60",
  parallelogram: "25,0 100,0 75,100 0,100",
  trapezoid: "25,0 75,0 100,100 0,100",
};

/** The shape's polygon in its 0–100 box. An arrow plate's tip is half of the SHORT side in PowerPoint
 *  (adj 50%), not a share of the width, so a wide one keeps a short tip (#975). */
function decoPolygon(d: DecoRect): string | undefined {
  if (!d.prst) return undefined;
  if (d.prst !== "homePlate" && d.prst !== "chevron") return DECO_POLYGONS[d.prst];
  const tip = d.w > 0 ? (Math.min(d.w, d.h) * 50) / d.w : 0;
  return `0,0 ${100 - tip},0 100,50 ${100 - tip},100 0,100${d.prst === "chevron" ? ` ${tip},50` : ""}`;
}

/** Render one decorative shape. custGeom → SVG path; preset polygon → SVG polygon; ellipse → a true
 *  ellipse (border-radius 50%); rect/round-rect (and unknown presets) → a div. Shared by preview +
 *  HTML export (SlideCard is SSR'd), so the two never diverge. */
function renderDeco(d: DecoRect, key: string, scale: number): React.ReactNode {
  const pos: React.CSSProperties = {
    position: "absolute",
    left: `${(d.x / SLIDE_W) * 100}%`,
    top: `${(d.y / SLIDE_H) * 100}%`,
    width: `${(d.w / SLIDE_W) * 100}%`,
    height: `${(d.h / SLIDE_H) * 100}%`,
  };
  const fill = `#${d.color}`;
  const stroke = d.border ? `#${d.border}` : "none";
  const strokeWidth = d.border ? Math.max(1, 0.014 * scale) : 0;
  // #241: a custGeom path / preset polygon is drawn from its own local geometry, which a net-flipped
  // ancestor group's transform (already folded into x/y/w/h above) does NOT mirror — only an
  // asymmetric shape (rightArrow, a Freeform brand mark, …) actually looks wrong un-mirrored, but
  // scaleX/Y(-1) is a no-op on symmetric ones, so it's safe to apply unconditionally. `pos` is
  // absolutely positioned with an explicit width/height, so the default center transform-origin
  // mirrors the shape in place rather than shifting it off its (already-correct) rect.
  const flipTransform = [d.flipH && "scaleX(-1)", d.flipV && "scaleY(-1)"].filter(Boolean).join(" ") || undefined;
  if (d.path && d.pathViewBox) {
    return (
      <svg key={key} style={{ ...pos, transform: flipTransform }} viewBox={d.pathViewBox} preserveAspectRatio="none">
        <path d={d.path} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
      </svg>
    );
  }
  const polygon = decoPolygon(d);
  if (polygon && d.gradient && !d.border) {
    // グラデーションの多角形: SVG の単色に落とさず、同じ頂点の clip-path で CSS グラデーションを塗る（PPTX と同じ見た目）。
    const clipPath = `polygon(${polygon.trim().split(/\s+/).map((pt) => pt.split(",").map((v) => `${v}%`).join(" ")).join(", ")})`;
    return <div key={key} style={{ ...pos, transform: flipTransform, clipPath, backgroundImage: d.gradient }} />;
  }
  if (polygon) {
    return (
      <svg key={key} style={{ ...pos, transform: flipTransform }} viewBox="0 0 100 100" preserveAspectRatio="none">
        <polygon points={polygon} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
      </svg>
    );
  }
  const borderRadius = d.prst === "ellipse" ? "50%" : d.radius ? d.radius * scale : undefined;
  return (
    <div
      key={key}
      style={{
        ...pos,
        // A gradient panel/bar paints its CSS gradient; a plain shape its solid fill (A3).
        ...(d.gradient ? { backgroundImage: d.gradient } : { backgroundColor: fill }),
        ...(borderRadius ? { borderRadius } : {}),
        ...(d.border ? { border: `${strokeWidth}px solid #${d.border}` } : {}),
      }}
    />
  );
}

function SlideCard({ slide, slideIndex, layout, masterBgColor, masterBackgroundImage, masterBackgroundGradient, masterDecorations, masterImages, masterStaticTexts, scale, isActive, selected, onClick, onDiagramChange, onImageRectChange, exportMode, sectionFooterText, themeColors, themeFonts }: SlideCardProps) {
  // Bind content to the layout's placeholders BY ROLE via the SAME shared function the PPTX export
  // uses (placeholder-binding), so the preview matches the output even on an ALIEN master (whose
  // idxs differ). A figure/table rides the Nth BODY placeholder, resolved the same way.
  const layoutPhs = layout?.placeholders ?? [];
  const diagramFonts = useMemo(() => (themeFonts ? diagramFontsFor(themeFonts) : undefined), [themeFonts]); // #605: export's rule
  // WYSIWYG: share the SAME contentFor as the export — a grouped slide fills via expandGroups.
  const bound = isGroupedSlide(slide) && layout && isGroupedLayout(layout)
    ? expandGroups(slide, layout)
    : bindContentByRole(slide, layoutPhs);
  // #597: the export's same slot-less row fallback (field-rescue) — merged text + the source note.
  const rescue = layout ? planFieldRescue(slide, layout, bound) : { rescues: [], note: undefined, band: undefined };
  const contentFor = applyFieldRescue(bound, rescue);
  // Group-cell decorations (#400 icons / #401 current-step frame) — the export's same overlay + painter.
  const overlay = isGroupedSlide(slide) && layout && isGroupedLayout(layout) ? groupCellOverlay(slide, layout) : undefined;
  // #392 段 2: the visual drawn at each placeholder — EVERY body visual (not just the first of each kind),
  // placed by the SAME resolution the export uses (figureAt / figureRegions, R8). An image prefers a
  // PICTURE frame (else the Nth body); a BEHIND image binds to NO placeholder (it's a backmost layer), so
  // it doesn't suppress any placeholder's content. Editing (diagram drag, image drag) stays on the
  // PRIMARY visual of its kind = the singular field the editors write (2nd+ = 段 3).
  const figAt = figureAt(slide, layoutPhs);
  // The box each diagram is drawn in (the export's same judgment, #917); memoized so the overlays' own memos hold.
  const figRegions = useMemo(
    () => new Map([...figureAt(slide, layout?.placeholders ?? [])].map(([idx, r]) => [idx, figureDrawRegion(r)] as const)),
    [slide, layout],
  );
  const soloDiagram = figureRegions(slide, layoutPhs).find((r) => r.figure.kind === "diagram" && r.solo && !r.ph);
  const pxW = SLIDE_W * scale;
  const pxH = SLIDE_H * scale;

  // Image box + drag/resize editing (案B) — one gesture path for a body figure AND a behind layer (#122).
  const { renderImageBox, renderImageChrome, renderImageCaption, renderStaticImage } = useSlideImageLayer({
    slide, layoutPhs, scale, isActive, onImageRectChange, slideW: SLIDE_W, slideH: SLIDE_H,
  });
  const behindRect = slide.image?.behind ? imageRect(slide.image, imagePlaceholder(layoutPhs, slide.image.placeholderIdx)) : undefined;

  const backdropOf = (frame?: ImageRect) => // #874: the colour behind a figure, by the export's rule
    figureBackdrop({ masterBgColor, masterBackgroundImage, masterBackgroundGradient, masterDecorations }, layout, frame, behindRect);

  // Background = the LAYOUT's own <p:bg> fill if it declares one (a full-bleed cover panel — solid
  // color, brand IMAGE, or GRADIENT), else the master's. A <p:bg> is exactly one fill, so a layout
  // that declares ANY background overrides the master's entirely (native slide→layout inheritance).
  const bgColor = `#${layout?.background ?? masterBgColor}`;
  const layoutHasBg = !!(layout && (layout.background || layout.backgroundImage || layout.backgroundGradient));
  const bgImage = layoutHasBg ? layout!.backgroundImage : masterBackgroundImage;
  const bgGradient = layoutHasBg ? layout!.backgroundGradient : masterBackgroundGradient;

  return (
    <div
      onClick={exportMode ? undefined : onClick}
      style={{
        width: pxW,
        height: pxH,
        backgroundColor: bgColor,
        position: "relative",
        overflow: "hidden",
        // Export = a clean full-bleed slide: no rounded corners, no editor border/selection chrome.
        borderRadius: exportMode ? 0 : 4,
        border: exportMode
          ? "none"
          : isActive ? "2px solid #3B82F6" : selected ? "2px solid rgba(59,130,246,0.55)" : "1px solid #333",
        boxShadow: !exportMode && selected && !isActive ? "0 0 0 2px rgba(59,130,246,0.2)" : undefined,
        cursor: exportMode ? "default" : "pointer",
        flexShrink: 0,
        fontFamily: pageFontFamily(themeFonts), // #976: every text layer that names no typeface inherits the template's
      }}
    >
      {/* Full-bleed background FILL: a brand cover can be a picture or gradient <p:bg>, not just a solid
          color (A1). Painted behind every decoration/logo/placeholder, above the solid bgColor base. */}
      {bgImage && (
        <img src={bgImage} alt="" draggable={false}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none" }} />
      )}
      {!bgImage && bgGradient && (
        <div style={{ position: "absolute", inset: 0, backgroundImage: bgGradient, pointerEvents: "none" }} />
      )}

      {/* Decorative shapes: the MASTER's own shapes first (a base layer under every layout), then the
          layout's. Rect/round-rect/ellipse render as divs; preset polygons (arrows/triangles/…) and
          custom geometry (custGeom) render as SVG so a template's real shapes aren't collapsed to boxes. */}
      {[...(masterDecorations ?? []), ...(layout?.decorations ?? [])].map((d, i) => renderDeco(d, `deco-${i}`, scale))}

      {/* Logos / graphics (<p:pic>): master's first, then the layout's — data-URI images painted above
          the decorative bars (so a corner logo sits on top), below the content placeholders. */}
      {[...(masterImages ?? []), ...(layout?.images ?? [])].map((im, i) => (
        <img
          key={`img-${i}`}
          src={im.src}
          alt=""
          draggable={false}
          style={{
            position: "absolute",
            left: `${(im.x / SLIDE_W) * 100}%`,
            top: `${(im.y / SLIDE_H) * 100}%`,
            width: `${(im.w / SLIDE_W) * 100}%`,
            height: `${(im.h / SLIDE_H) * 100}%`,
            objectFit: "contain",
            pointerEvents: "none",
          }}
        />
      ))}

      {/* Static (non-placeholder) text labels from the master, then the layout — e.g. a cover's
          "日付 / 部署 / 作成者". PowerPoint renders these; they aren't placeholders or filled decos. */}
      {[...(masterStaticTexts ?? []), ...(layout?.staticTexts ?? [])].map((st, i) => {
        const s = st.style;
        return (
          <div
            key={`static-${i}`}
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
              ...insetPadding(s.insets, scale), // #966
              ...(st.flow?.oneLine
                ? { whiteSpace: "pre" as const, display: "flex", justifyContent: s.align === "ctr" ? "center" : s.align === "r" ? "flex-end" : "flex-start" }
                : { whiteSpace: "pre-wrap" as const }),
            }}
          >
            {st.text}
          </div>
        );
      })}

      {/* BEHIND (最背面) image: a normal-sized figure painted AFTER the master/layout decorations but
          BEFORE the placeholder shapes, so existing title/body/figures stay on top (never the slide bg,
          never full-bleed — it rides its placeholder box). */}
      {behindRect && renderImageBox(behindRect)}
      {/* #715: the export's same translucent band under an image-structure caption (captionScrims, R8). */}
      {layout && captionScrims(layout, !!behindRect, (idx) => contentFor.has(idx)).map((s, i) => (
        <div key={`scrim-${i}`} data-caption-scrim="" style={{ position: "absolute", left: `${(s.box.x / SLIDE_W) * 100}%`, top: `${(s.box.y / SLIDE_H) * 100}%`, width: `${(s.box.w / SLIDE_W) * 100}%`, height: `${(s.box.h / SLIDE_H) * 100}%`, background: `#${s.color}`, opacity: s.alpha, pointerEvents: "none" }} />
      ))}

      {/* SOLO diagram on a layout with NO body region: it is full-slide by design and needs no
          placeholder, but the loop below can only draw a diagram anchored on one — so without this it
          would vanish from the preview while the export still paints it (buildSlideXml), breaking
          WYSIWYG. Reachable once the chrome gate (#124) empties a layout's body ordinals. */}
      {soloDiagram?.figure.kind === "diagram" && (
        <DiagramSvgOverlay
          key="diagram-solo"
          diagramYaml={soloDiagram.figure.yaml} fonts={diagramFonts} themeColors={themeColors} backdrop={backdropOf()}
          editable={!!onDiagramChange}
          onChange={onDiagramChange}
        />
      )}

      {/* Placeholders from template with user content */}
      {layout?.placeholders.map((ph) => {
        const s = ph.style;

        // If this placeholder is replaced by a visual, render it (role-resolved body idx)
        const at = figAt.get(ph.idx);
        const fig = at?.figure;

        // Diagram: full-slide transparent SVG overlay (matches how the export
        // embeds diagram shapes at absolute slide coordinates).
        if (fig?.kind === "diagram") {
          // Solo diagram (a lone one at ordinal 1) = full-slide while that fits its body frame (#917); any
          // other is confined to its placeholder box. The primary one is drag-editable (the overlay inverse-maps the region
          // transform for hit-testing).
          return (
            <DiagramSvgOverlay
              key={`diagram-${ph.idx}`}
              diagramYaml={fig.yaml} fonts={diagramFonts} themeColors={themeColors}
              region={figRegions.get(ph.idx)} backdrop={backdropOf(s)}
              editable={at!.primary && !!onDiagramChange}
              onChange={at!.primary ? onDiagramChange : undefined}
            />
          );
        }

        // Mermaid (```mermaid): if it's a NATIVE diagram type, render it natively
        // (same engine as .diagram / the export) — never a blank mermaid.js image.
        // Only genuinely non-native Mermaid (pie/gantt/…) falls back to an image.
        if (fig?.kind === "mermaid") {
          const nativeSpec = mermaidToDiagramSpec(fig.mermaid);
          if (nativeSpec) {
            return (
              <DiagramSvgOverlay
                key={`mmd-native-${ph.idx}`}
                diagramYaml={diagramSpecToYaml(nativeSpec)} fonts={diagramFonts} themeColors={themeColors}
                region={figRegions.get(ph.idx)} backdrop={backdropOf(s)}
                editable={false}
              />
            );
          }
          return (
            <div
              key={`visual-${ph.idx}`}
              style={{
                position: "absolute",
                left: `${(s.x / SLIDE_W) * 100}%`,
                top: `${(s.y / SLIDE_H) * 100}%`,
                width: `${(s.w / SLIDE_W) * 100}%`,
                height: `${(s.h / SLIDE_H) * 100}%`,
                overflow: "hidden",
              }}
            >
              <MermaidDirect
                mermaidSyntax={fig.mermaid}
                width="100%"
                height="100%"
                instanceId={at!.primary ? `mmd-${slideIndex}-${scale}` : `mmd-${slideIndex}-${scale}-${at!.ordinal}`}
                svgCache={fig.svgCache}
              />
            </div>
          );
        }

        // Native table → an HTML <table> at the placeholder box (matches the export).
        // Column widths + numeric alignment come from table-layout's shared computation
        // (R8) so the preview never drifts from what table-ooxml actually exports (#138).
        if (fig?.kind === "table") {
          const t = fig;
          const colWidthsEmu = computeColumnWidthsEmu(t.rows, s.w);
          const totalEmu = colWidthsEmu.reduce((a, b) => a + b, 0);
          const numericCols = computeNumericColumns(t.rows, t.header);
          const head = tableHeaderColors(themeColors); // #869: PPTX と同じ色（R8）
          const grid = tableGrid(t.rows, t.header); // ADR-0046: `<<` / `^^` = merged cells
          const tFit = tableFit(t.rows, s); // #949: the text size and row floor, shared with the export (R8)
          const rowPx = tableRowHeightsEmu(t.rows, s, tFit).map((h) => (h / 914400) * scale); // the export's <a:tr h> (R8)
          return (
            <div
              key={`table-${ph.idx}`}
              style={{
                position: "absolute",
                left: `${(s.x / SLIDE_W) * 100}%`,
                top: `${(s.y / SLIDE_H) * 100}%`,
                width: `${(s.w / SLIDE_W) * 100}%`,
                height: `${(s.h / SLIDE_H) * 100}%`,
                // Not clipped: PowerPoint grows a row past its floor and the table runs below the box
                // (table-overflow warns) — the preview shows the same instead of hiding the last rows.
                overflow: "visible",
              }}
            >
              {/* #443: font size / line height / cell padding all derive from table-layout (tableFit, TABLE_CELL)
                  so a row is the same height here and in the export's overflow estimate (R8).
                  pt → px is pt × scale/72 (like font sizes); in → px is in × scale. */}
              <table
                style={{
                  width: "100%",
                  borderCollapse: "collapse",
                  fontFamily: tableFontFamily(s, themeFonts), // #969: the page's font otherwise
                  fontSize: tFit.fontPt * (scale / 72),
                  lineHeight: TABLE_CELL_IN.lineSpacing,
                  tableLayout: "fixed",
                }}
              >
                <colgroup>
                  {colWidthsEmu.map((w, ci) => (
                    <col key={ci} style={{ width: `${(w / totalEmu) * 100}%` }} />
                  ))}
                </colgroup>
                <tbody>
                  {grid.at.map((row, ri) => {
                    const isHeader = ri < grid.headerRows;
                    const band = isBandRow(grid, ri);
                    return (
                      <tr key={ri} style={{ height: `${rowPx[ri]}px` }}>
                        {row.map((cell, ci) => isAnchor(cell, ri, ci) && (
                          <td
                            key={ci}
                            colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                            rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                            style={{
                              border: `1px solid #${head.body?.border ?? "C8D0DC"}`,
                              padding: `${TABLE_CELL_IN.padTB * scale}px ${TABLE_CELL_IN.padLR * scale}px`,
                              background: `#${isHeader ? head.fill : band ? head.body?.band ?? "F1F4F9" : head.body?.fill ?? "FFFFFF"}`,
                              color: `#${isHeader ? head.text : head.body?.text ?? "1E293B"}`,
                              fontWeight: isHeader ? 700 : 400,
                              textAlign: cellAlign(grid, cell, numericCols),
                              wordBreak: "break-word",
                            }}
                          >
                            {renderCell(cell.text)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        }

        // #824 spike: a ```layout block → the SAME painter as the export, as a full-slide transparent SVG.
        if (fig?.kind === "code" && isLayoutBlock(fig)) {
          const svg = renderPaintToSvg((t) => { paintLayoutBlock(t, fig.content, s, { basePt: s.fontSize, themeColors, pageBg: layout!.background ?? masterBgColor, fonts: diagramFonts }); }, diagramFonts);
          return <div key={`layout-${ph.idx}`} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} dangerouslySetInnerHTML={{ __html: svg }} />;
        }

        // Code/log → monospace text at the code body box (matches the export's code-body fill).
        if (fig?.kind === "code") {
          return (
            <div
              key={`code-${ph.idx}`}
              style={{
                position: "absolute",
                left: `${(s.x / SLIDE_W) * 100}%`,
                top: `${(s.y / SLIDE_H) * 100}%`,
                width: `${(s.w / SLIDE_W) * 100}%`,
                height: `${(s.h / SLIDE_H) * 100}%`,
                ...insetPadding(s.insets, scale), // #966
                overflow: "visible",
                fontFamily: "ui-monospace, monospace",
                fontSize: s.fontSize * (scale / 72),
                color: `#${s.fontColor}`,
                whiteSpace: "pre-wrap",
                lineHeight: 1.35,
              }}
            >
              {fig.content}
            </div>
          );
        }

        // Image (![alt](data URI)) as a BODY figure → rendered in its (dragged/manual/placeholder) box.
        // A BEHIND image is NOT rendered here (it is in no placeholder) — it's drawn as a backmost layer
        // BEFORE this map so existing content stays on top. A 2nd+ image is drawn the same, not draggable.
        if (fig?.kind === "image") {
          const resolved = imageRect(fig, at!.ph) ?? s; // the region, not the raw placeholder (#955)
          return at!.primary
            ? [renderImageBox(resolved), renderImageCaption(resolved, s.fontColor)]
            : renderStaticImage(fig, resolved, s.fontColor, `image-${ph.idx}`);
        }

        let content = contentFor.get(ph.idx);
        // 章名フッタの自動注入（#168）: ftr 枠が未束縛（明示 Footer: 無し）のときだけ所属章名を書く —
        // PPTX export（placeholder-filler.buildSlideXml）と同じ判定（R8）。
        if (!content && sectionFooterText != null && isSectionFooterTarget(ph, layout!.name)) {
          content = { idx: ph.idx, paragraphs: [{ segments: [{ text: sectionFooterText }] }] };
        }
        if (!content) return null;
        const nums = orderedNumbers(content.paragraphs); // `1.` items (#394)
        const titlePt = titleFontPt(slide, content, s); // #437: the export's shrunk title size (R8)

        const box = (
          <div
            key={ph.idx}
            style={{
              position: "absolute",
              left: `${(s.x / SLIDE_W) * 100}%`,
              top: `${(s.y / SLIDE_H) * 100}%`,
              width: `${(s.w / SLIDE_W) * 100}%`,
              height: `${(s.h / SLIDE_H) * 100}%`,
              fontSize: (titlePt ?? s.fontSize) * (scale / 72),
              color: `#${ph.badge?.text ?? s.fontColor}`,
              fontWeight: s.bold ? "bold" : "normal",
              fontFamily: cjkFontFamily(resolveFontToken(s.fontName, themeFonts), s.eaFontName, cjkClassForStyle(s, themeFonts)),
              textAlign: s.align === "ctr"
                ? "center"
                : s.align === "r"
                  ? "right"
                  : "left",
              // #966: PowerPoint's inner margin; an icon cell's text starts past the icon (#400, the export's lIns). Text
              // that needs more than its box spills out, as in PowerPoint — cutting it would hide words the PPTX shows.
              ...insetPadding(s.insets, scale, overlay?.insets.get(ph.idx)),
              overflow: "visible",
              lineHeight: PREVIEW_LINE_HEIGHT,
              ...(ph.badge ? { display: "flex", flexDirection: "column" as const, justifyContent: "center" } : {}), // #975: anchor="ctr"
              // #1014: anchor="b". The bottom margin comes from insetPadding, so the text sits where PowerPoint puts it.
              ...(ph.anchorBottom ? { display: "flex", flexDirection: "column" as const, justifyContent: "flex-end" } : {}),
            }}
          >
            {content.paragraphs.map((_, i) => renderParagraph(content.paragraphs, i, s, scale, nums[i]))}
          </div>
        );
        return ph.badge ? [renderDeco({ x: s.x, y: s.y, w: s.w, h: s.h, prst: ph.badge.prst, color: ph.badge.fill }, `badge-${ph.idx}`, scale), box] : box;
      })}

      {overlay && !isEmptyOverlay(overlay) && (
        <div
          style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
          dangerouslySetInnerHTML={{ __html: renderPaintToSvg((t) => paintGroupOverlay(t, overlay)) }}
        />
      )}
      {[rescue.band, rescue.note].map((n, i) => n && <FieldNoteLayer key={`note-${i}`} note={n} scale={scale} slideW={SLIDE_W} slideH={SLIDE_H} />)}
      <FigureMarksLayer slide={slide} layout={layout} fonts={diagramFonts} />{/* #858 red circle / box over a figure */}
      {/* #402 Before/After arrow + role labels — frontmost, the export's geometry (renders null otherwise) */}
      <BeforeAfterOverlay slide={slide} layout={layout} themeColors={themeColors} scale={scale} slideW={SLIDE_W} slideH={SLIDE_H} />

      {/* #122: a BEHIND image's editing chrome (outline + handles) — frontmost so it stays grabbable. */}
      {behindRect && renderImageChrome(behindRect)}

      {/* Slide number — preview only; the standalone-HTML shell provides its own counter */}
      {!exportMode && (
        <div
          style={{
            position: "absolute",
            right: 6,
            bottom: 4,
            fontSize: 9 * (scale / 72),
            color: "#94A3B8",
          }}
        >
          {slideIndex + 1}
        </div>
      )}
    </div>
  );
}

// ── Exported for reuse as thumbnail ──
export { SlideCard };

// ── Main preview component ──

interface SlidePreviewProps {
  deck: DeckIR | null;
  template: TemplateData | null;
  error: string | null;
  /** NON-blocking advisory (e.g. an AI edit changed numbers) — a banner over a STILL-rendered slide. */
  notice?: string | null;
  onNoticeDismiss?: () => void;
  activeSlide?: number;
  onSlideClick?: (index: number) => void;
  singleSlide?: boolean; // show only the active slide
  scale?: number;
  /** Enables drag-to-move on the active slide's diagram (Edit mode). */
  onDiagramChange?: (yaml: string) => void;
  /** Enables drag/resize of the active slide's image, reporting the new rect (Edit mode). */
  onImageRectChange?: (rect: ImageRect) => void;
  /** deck プロップが呼び出し側で既に materializeDerivedSlides 済みのとき true（#275）。App が
   *  SlideList と共有の1本化済み deck を渡すケース向け — 内部での再 materialize を省く（二重適用の
   *  回避）。省略時（既定 false）は従来どおり内部で materialize する（単独呼び出しの互換）。 */
  preMaterialized?: boolean;
}

export default function SlidePreview({
  deck: deckProp,
  template,
  error,
  notice,
  onNoticeDismiss,
  activeSlide,
  onSlideClick,
  singleSlide = false,
  scale: scaleProp,
  onDiagramChange,
  onImageRectChange,
  preMaterialized,
}: SlidePreviewProps) {
  const { t } = useTranslation();
  // Catalog → layout selection adapts to the template (canonical = unchanged).
  const catalog = useMemo(() => (template ? buildCatalog(template) : undefined), [template]);
  // 派生スライド（<!-- toc -->）は消費点で導出（#151）— export と同じ単一関数なので WYSIWYG が保たれ、
  // 章名変更は次のレンダーで自動反映される（deck 状態には導出内容を持たない）。呼び出し側が既に
  // materialize 済みを渡すとき（preMaterialized）は素通しする（#275・二重 materialize の回避）。
  const deck = useMemo(
    () => (deckProp && !preMaterialized ? materializeDerivedSlides(deckProp, catalog) : deckProp),
    [deckProp, preMaterialized, catalog],
  );

  // Fit the slide to the available pane by default (the fixed 72-dpi render overflowed
  // narrow panes); a small zoom control lets the user scale it down/up by %.
  const containerRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  const PAD = 40; // p-4 padding + scrollbar/zoom-control headroom
  const fitW = Math.max(1, box.w - PAD) / SLIDE_W;
  const fitH = Math.max(1, box.h - PAD) / SLIDE_H;
  // single slide → fit BOTH dims (whole slide visible); multi → fit width (scroll vertically)
  const fitScale = singleSlide ? Math.min(fitW, fitH) : fitW;
  const base = scaleProp ?? (box.w > 0 ? fitScale : 72);
  const scale = Math.max(8, base * zoom);

  const hasSlides = !!deck && deck.slides.length > 0;

  const slideCard = (slide: SlideIR, i: number, active: boolean) => {
    // ALWAYS resolve through autoSelectLayout: it honors a valid pinned name but DEGRADES a name this
    // template lacks (e.g. a canonical "Title.1Title.Single" pin on an alien master) to a real layout
    // — matching the export path. Using slide.layout directly left the cover with no layout = blank.
    const layoutName = autoSelectLayout(slide, i, deck!.slides.length, catalog);
    const layout = template ? findSlideLayout(template, slide, layoutName) : undefined; // #855: arranged
    return (
      <SlideCard
        key={i}
        slide={slide}
        slideIndex={i}
        totalSlides={deck!.slides.length}
        layout={layout}
        masterBgColor={template?.masterBgColor ?? "FFFFFF"}
        masterBackgroundImage={template?.masterBackgroundImage}
        masterBackgroundGradient={template?.masterBackgroundGradient}
        masterDecorations={template?.masterDecorations}
        masterImages={template?.masterImages}
        masterStaticTexts={template?.masterStaticTexts}
        themeColors={template?.themeColors}
        themeFonts={template?.themeFonts}
        scale={scale}
        isActive={active}
        sectionFooterText={sectionFooterFor(deck!, i)}
        onClick={singleSlide ? undefined : () => onSlideClick?.(i)}
        onDiagramChange={singleSlide ? onDiagramChange : undefined}
        onImageRectChange={singleSlide && active ? onImageRectChange : undefined}
      />
    );
  };

  return (
    <div ref={containerRef} className="h-full w-full relative overflow-hidden">
      {/* Non-blocking advisory (AI edit changed numbers / restored structure) — the slide below
          still renders; this is a dismissable banner, NOT the fatal error state. */}
      {notice && !error && (
        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-start gap-2 max-w-[92%] rounded-md border border-amber-500/50 bg-amber-950/80 px-3 py-1.5 text-[11px] text-amber-200 shadow-lg shadow-black/40">
          <span className="whitespace-pre-wrap">{notice}</span>
          {onNoticeDismiss && (
            <button onClick={onNoticeDismiss} className="shrink-0 text-amber-400 hover:text-amber-200 leading-none" title={t("slidePreview.dismiss")}>×</button>
          )}
        </div>
      )}
      {error ? (
        <div className="h-full flex items-center justify-center p-4">
          <div className="bg-red-900/30 border border-red-500/50 rounded-lg p-4 max-w-md">
            <p className="text-red-400 text-sm font-mono whitespace-pre-wrap">{error}</p>
          </div>
        </div>
      ) : !hasSlides ? (
        <div className="h-full flex items-center justify-center text-faint">
          <div className="text-center">
            <p className="text-lg mb-2">{t("preview.emptyHeading")}</p>
            <p className="text-sm">{t("preview.emptyHint")}</p>
          </div>
        </div>
      ) : singleSlide ? (
        <div className="h-full overflow-auto p-4 flex items-start justify-center">
          {(() => {
            const idx = activeSlide ?? 0;
            const slide = deck!.slides[idx];
            return slide ? slideCard(slide, idx, true) : null;
          })()}
        </div>
      ) : (
        <div className="h-full overflow-auto p-4 flex flex-col items-center gap-4">
          {deck!.slides.map((slide, i) => slideCard(slide, i, activeSlide === i))}
        </div>
      )}

      {hasSlides && (
        <div className="absolute bottom-2 right-2 flex items-center gap-0.5 bg-void/90 border border-edge rounded text-[11px] text-fg2 select-none shadow">
          <button onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.1).toFixed(2)))} title={t("slidePreview.zoomOut")} className="px-1.5 py-0.5 hover:bg-edge rounded-l">−</button>
          <button onClick={() => setZoom(1)} title={t("slidePreview.resetZoom")} className="px-1.5 py-0.5 hover:bg-edge tabular-nums text-center" style={{ minWidth: 40 }}>{Math.round(zoom * 100)}%</button>
          <button onClick={() => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)))} title={t("slidePreview.zoomIn")} className="px-1.5 py-0.5 hover:bg-edge rounded-r">＋</button>
        </div>
      )}
    </div>
  );
}
