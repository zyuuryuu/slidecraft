/**
 * SlidePreview.tsx — WYSIWYG-style slide preview driven by template data.
 *
 * Renders slides using actual placeholder positions, colors, and decorative
 * shapes extracted from the template PPTX, ensuring preview matches output.
 */

import { topStrip } from "../engine/top-strip";
import { RULE_ALPHA } from "../engine/body-sections";
import { findSlideLayout } from "../engine/body-arrange-layout";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import mermaid from "mermaid";
import type { DeckIR, SlideIR, Paragraph, ImageRect } from "../engine/slide-schema";
import { masterOverrides } from "../engine/slide-masters";
import type { TemplateData, LayoutInfo, DecoRect, StaticText, ImageDeco, PlaceholderStyle, ThemeFonts } from "../engine/template-loader";
import { resolveFontToken } from "../engine/master-remake";
import { autoSelectLayout } from "../engine/template-loader";
import { buildCatalog, isSectionFooterTarget } from "../engine/template-catalog";
import { bindContentByRole, isBlankParagraphs } from "../engine/placeholder-binding";
import { planFieldRescue, applyFieldRescue } from "../engine/field-rescue";
import { FieldNoteLayer } from "./FieldNoteLayer";
import { insetPadding } from "./text-inset-css";
import { SLIDE_H, SLIDE_W, slideSizeOf, type SlideSize } from "./slide-size";
import SlideFrame from "./SlideFrame";
import { renderDeco } from "./template-decos";
import TemplateLayer from "./TemplateLayer";
import SlideTable from "./SlideTable";
import { renderSegments } from "./inline-segments";
import { figureDrawRegion } from "../engine/figure-draw-region";
import { imagePlaceholder, imageRect, figureAt, figureRegions } from "../engine/visual-placement";
import { isGroupedLayout, expandGroups, groupCellOverlay } from "../engine/group-binding";
import { drawnSlide } from "../engine/group-draw";
import { isSlideNumberBox, slideNumberContent, slideNumberFor } from "../engine/slide-number";
import { isGroupedSlide } from "../engine/slide-markers";
import { isEmptyOverlay, paintGroupOverlay } from "../engine/group-overlay";
import { renderPaintToSvg } from "../engine/svg-writer";
import { materializeDerivedSlides, sectionFooterFor } from "../engine/deck-sections";
import { cjkFontFamily } from "../engine/font-stack";
import { diagramFontsFor } from "../engine/diagram-fonts";
import { figureBackdrop } from "../engine/figure-backdrop";
import { isLayoutBlock } from "../engine/layout-block-parse";
import { layoutBlockBasePt } from "../engine/layout-block-paint";
import { cjkClassForStyle, pageFontFamily } from "../engine/cjk-class";
import { MERMAID_CONFIG } from "./mermaid";
import { mermaidToDiagramSpec, diagramSpecToYaml } from "../engine/mermaid-to-diagram";
import DiagramSvgOverlay from "./DiagramSvgOverlay";
import LayoutBlockView from "./LayoutBlockView";
import BeforeAfterOverlay from "./BeforeAfterOverlay";
import FigureMarksLayer from "./FigureMarksLayer";
import FigureTitleLayer from "./FigureTitleLayer";
import { useSlideImageLayer } from "./SlideImageLayer";
import { orderedNumbers } from "../engine/list-markers";
import { titleFontPt } from "../engine/title-fit";
import { gapAbovePt, lineFactor, paragraphIndent } from "../engine/list-indent";
import { captionScrims } from "../engine/caption-scrim";

export { SLIDE_H, SLIDE_W };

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

/** Line height (em) of placeholder text at 100% line spacing. */
const PREVIEW_LINE_HEIGHT = 1.3;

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
      {isBlankParagraphs([para]) ? <br /> : renderSegments(para.segments)}{/* #1145: a blank line is one line tall, as in the PPTX */}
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
  /** The page number for the template's number box (slide-number.slideNumberFor, the export's judgment, #1088).
   *  null / omitted = none (a cover). */
  slideNumber?: number | null;
  /** The template's slide size when it is not 16:9 (TemplateData.slideSize, #1087). Omitted = 13.33×7.5. */
  slideSize?: SlideSize;
  /** The template's resolved scheme colors (TemplateData.themeColors) — the #402 Before/After overlay
   *  paints in accent1/lt1 like the export's schemeClr. Omitted → neutral fallbacks. */
  themeColors?: Record<string, string>;
  /** The template's theme fontScheme (TemplateData.themeFonts) — resolves a master's raw `+mn-lt` /
   *  `+mj-lt` typeface token to the real brand font before font-family CSS (#532, R8: the ONE resolver
   *  master-remake.resolveFontToken). Omitted → a token still resolves to a real name, never emitted raw. */
  themeFonts?: ThemeFonts;
}

/** One slide. The master props are the template's primary master; a layout of another slide master brings that one's
 *  background, logos, colours and fonts instead (#99), and one that hides the master's shapes drops them (#1135). */
function SlideCard(props: SlideCardProps) {
  return <SlideCardOnMaster {...props} {...masterOverrides(props.layout)} />;
}

function SlideCardOnMaster({ slide: stored, slideIndex, layout, masterBgColor, masterBackgroundImage, masterBackgroundGradient, masterDecorations, masterImages, masterStaticTexts, scale, isActive, selected, onClick, onDiagramChange, onImageRectChange, exportMode, sectionFooterText, slideNumber, slideSize, themeColors, themeFonts }: SlideCardProps) {
  const slide = useMemo(() => drawnSlide(stored, layout, themeColors), [stored, layout, themeColors]); // #1109: the export's same slide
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
  const rescue = layout ? planFieldRescue(slide, layout, bound) : { rescues: [], note: undefined, band: undefined, subtitle: undefined };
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
  const size = slideSizeOf({ slideSize });

  // Image box + drag/resize editing (案B) — one gesture path for a body figure AND a behind layer (#122).
  const { renderImageBox, renderImageChrome, renderImageCaption, renderStaticImage } = useSlideImageLayer({
    slide, layoutPhs, scale, isActive, onImageRectChange, slideW: size.w, slideH: size.h,
  });
  const behindRect = slide.image?.behind ? imageRect(slide.image, imagePlaceholder(layoutPhs, slide.image.placeholderIdx)) : undefined;

  const strip = layout && topStrip(slide, layout, bound, { masterBgColor, masterBackgroundImage, masterBackgroundGradient, masterDecorations, masterImages, masterStaticTexts, themeColors }, diagramFonts);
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
        width: size.w * scale,
        height: size.h * scale,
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
      <SlideFrame size={slideSize}>

      {/* The template's own shapes, pictures and fixed texts, stacked as the template stacks them. */}
      <TemplateLayer decorations={masterDecorations} images={masterImages} texts={masterStaticTexts} scale={scale} themeFonts={themeFonts} />
      <TemplateLayer decorations={layout?.decorations} images={layout?.images} texts={layout?.staticTexts} scale={scale} themeFonts={themeFonts} />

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
        if (fig?.kind === "table") {
          return <SlideTable key={`table-${ph.idx}`} table={fig} box={s} scale={scale} themeColors={themeColors} themeFonts={themeFonts} />;
        }

        // #824: a ```layout block, with the figures written inside it (#1069).
        if (fig?.kind === "code" && isLayoutBlock(fig)) {
          return <LayoutBlockView key={`layout-${ph.idx}`} source={fig.content} box={s} opts={{ basePt: layoutBlockBasePt(ph), themeColors, pageBg: layout!.background ?? masterBgColor, fonts: diagramFonts }} backdropOf={backdropOf} />;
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
        if (!content && slideNumber != null && isSlideNumberBox(ph)) content = slideNumberContent(ph, slideNumber); // #1088
        if (!content) return null;
        const nums = orderedNumbers(content.paragraphs); // `1.` items (#394)
        const titlePt = titleFontPt(slide, content, s, ph.flush); // #437: the export's shrunk title size (R8)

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
              ...(overlay?.oneLine.has(ph.idx) ? { whiteSpace: "nowrap" as const } : {}), // the export's wrap="none"
              lineHeight: PREVIEW_LINE_HEIGHT,
              ...(ph.badge ? { display: "flex", flexDirection: "column" as const, justifyContent: "center" } : {}), // #975: anchor="ctr"
              // #1014 / #1091: anchor="b" / "ctr". The margins come from insetPadding, so the text sits where PowerPoint puts it.
              ...(ph.anchor ? { display: "flex", flexDirection: "column" as const, justifyContent: ph.anchor === "b" ? "flex-end" : "center" } : {}),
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
      {layout?.rules?.map((r, i) => (
        <div key={`rule-${i}`} style={{ position: "absolute", left: `${(r.x / SLIDE_W) * 100}%`, top: `${(r.y / SLIDE_H) * 100}%`, width: `${(r.w / SLIDE_W) * 100}%`, borderTop: `${Math.max(1, scale / 96)}px solid #${r.color}`, opacity: RULE_ALPHA / 100, pointerEvents: "none" }} />
      ))}
      {[rescue.subtitle, rescue.band, rescue.note].map((n, i) => n && <FieldNoteLayer key={`note-${i}`} note={n} scale={scale} slideW={SLIDE_W} slideH={SLIDE_H} />)}
      {strip && <LayoutBlockView source={strip.source} box={strip.box} opts={strip.opts} backdropOf={backdropOf} />}
      <FigureTitleLayer regions={figAt.values()} fonts={diagramFonts} themeColors={themeColors} backdropOf={backdropOf} />{/* #1118 a figure's own title */}
      <FigureMarksLayer slide={slide} layout={layout} fonts={diagramFonts} />{/* #858 red circle / box over a figure */}
      {/* #402 Before/After arrow + role labels — frontmost, the export's geometry (renders null otherwise) */}
      <BeforeAfterOverlay slide={slide} layout={layout} themeColors={themeColors} scale={scale} slideW={SLIDE_W} slideH={SLIDE_H} />

      {/* #122: a BEHIND image's editing chrome (outline + handles) — frontmost so it stays grabbable. */}
      {behindRect && renderImageChrome(behindRect)}
      </SlideFrame>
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
  const fitW = Math.max(1, box.w - PAD) / slideSizeOf(template).w;
  const fitH = Math.max(1, box.h - PAD) / slideSizeOf(template).h;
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
        slideNumber={slideNumberFor(template, catalog, layoutName, i)}
        slideSize={template?.slideSize}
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
        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-start gap-2 max-w-[92%] rounded-md border border-warn bg-panel px-3 py-1.5 text-[11px] text-fg2 shadow-lg shadow-black/40">
          <span className="whitespace-pre-wrap">{notice}</span>
          {onNoticeDismiss && (
            <button onClick={onNoticeDismiss} className="shrink-0 px-1 text-muted hover:text-fg leading-none" title={t("slidePreview.dismiss")}>×</button>
          )}
        </div>
      )}
      {error ? (
        <div className="h-full flex items-center justify-center p-4">
          <div className="bg-danger/10 border border-danger/40 rounded-lg p-4 max-w-md">
            <p className="text-danger-soft text-sm font-mono whitespace-pre-wrap">{error}</p>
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
