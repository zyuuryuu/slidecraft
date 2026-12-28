/**
 * template-decos.tsx — a template's own shapes and pictures as the preview draws them. Shared by the preview and the
 * HTML / PDF / PNG export (SlideCard is SSR'd), so the two never diverge. Split out of SlidePreview.tsx (#1163).
 */
import type * as React from "react";
import type { DecoRect, ImageDeco } from "../engine/template-loader";
import type { DecoShadow } from "../engine/ooxml-shadow";
import { scaledPath } from "../engine/shape-path";
import { SLIDE_H, SLIDE_W } from "./slide-size";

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
function decoPolygon(d: Pick<DecoRect, "w" | "h" | "prst" | "apex">): string | undefined {
  if (!d.prst) return undefined;
  if (d.prst === "triangle" && d.apex !== undefined) return `${d.apex * 100},0 100,100 0,100`; // #1135
  if (d.prst !== "homePlate" && d.prst !== "chevron") return DECO_POLYGONS[d.prst];
  const tip = d.w > 0 ? (Math.min(d.w, d.h) * 50) / d.w : 0;
  return `0,0 ${100 - tip},0 100,50 ${100 - tip},100 0,100${d.prst === "chevron" ? ` ${tip},50` : ""}`;
}

/** The CSS for how a template's shape or picture is turned in its box. */
const spinTransform = (d: { rot?: number; flipH?: boolean; flipV?: boolean }): string | undefined =>
  [d.rot && `rotate(${d.rot}deg)`, d.flipH && "scaleX(-1)", d.flipV && "scaleY(-1)"].filter(Boolean).join(" ") || undefined;

/** The box of a decoration on the slide. */
const boxOf = (d: { x: number; y: number; w: number; h: number }): React.CSSProperties => ({
  position: "absolute",
  left: `${(d.x / SLIDE_W) * 100}%`,
  top: `${(d.y / SLIDE_H) * 100}%`,
  width: `${(d.w / SLIDE_W) * 100}%`,
  height: `${(d.h / SLIDE_H) * 100}%`,
});

/** #1163: the CSS that cuts a box to the shape's outline. */
function outlineCss(d: Pick<DecoRect, "w" | "h" | "path" | "pathViewBox" | "prst" | "apex" | "radius" | "corners">, scale: number): React.CSSProperties {
  if (d.path && d.pathViewBox) return { clipPath: `path("${scaledPath({ path: d.path, viewBox: d.pathViewBox }, d.w * scale, d.h * scale)}")` };
  const polygon = decoPolygon(d);
  if (polygon) return { clipPath: `polygon(${polygon.trim().split(/\s+/).map((pt) => pt.split(",").map((v) => `${v}%`).join(" ")).join(", ")})` };
  if (d.corners) return { borderRadius: d.corners.map((c) => `${c * scale}px`).join(" ") };
  if (d.prst === "ellipse") return { borderRadius: "50%" };
  return d.radius ? { borderRadius: d.radius * scale } : {};
}

/** #1163: `node` with its shadow. The filter sits on a frame of its own: on the shape itself, clip-path would cut the
 *  shadow off, and a turned shape would turn it a second time. */
function withShadow(shadow: DecoShadow | undefined, key: string, scale: number, node: React.ReactNode): React.ReactNode {
  if (!shadow) return node;
  const [x, y, blur] = [shadow.x, shadow.y, shadow.blur].map((v) => `${Math.round(v * scale * 100) / 100}px`);
  return <div key={key} style={{ position: "absolute", inset: 0, pointerEvents: "none", filter: `drop-shadow(${x} ${y} ${blur} #${shadow.color})` }}>{node}</div>;
}

/** Render one decorative shape. custGeom → SVG path; preset polygon → SVG polygon; ellipse → a true
 *  ellipse (border-radius 50%); rect/round-rect (and unknown presets) → a div. Shared by preview +
 *  HTML export (SlideCard is SSR'd), so the two never diverge. */
export function renderDeco(d: DecoRect, key: string, scale: number): React.ReactNode {
  return withShadow(d.shadow, key, scale, shapeNode(d, key, scale));
}

function shapeNode(d: DecoRect, key: string, scale: number): React.ReactNode {
  const pos = boxOf(d);
  const alphaHex = d.alpha !== undefined && !d.gradient ? Math.round(d.alpha * 255).toString(16).padStart(2, "0") : "";
  const fill = d.hollow ? "none" : `#${d.color}${alphaHex}`;
  const stroke = d.border ? `#${d.border}` : "none";
  // Half of a border lies outside the shape: the SVG below must not cut it off (#1163).
  const strokeWidth = d.border ? Math.max(1, (d.borderWidth ?? 0.014) * scale) : 0;
  // #241: a custGeom path / preset polygon is drawn from its own local geometry, which a net-flipped
  // ancestor group's transform (already folded into x/y/w/h above) does NOT mirror — only an
  // asymmetric shape (rightArrow, a Freeform brand mark, …) actually looks wrong un-mirrored, but
  // scaleX/Y(-1) is a no-op on symmetric ones, so it's safe to apply unconditionally. `pos` is
  // absolutely positioned with an explicit width/height, so the default center transform-origin
  // mirrors the shape in place rather than shifting it off its (already-correct) rect.
  // #1119: OOXML mirrors first and rotates after, both about the centre — the order CSS applies right to left.
  const flipTransform = spinTransform(d);
  if (d.line) {
    const { x1, y1, x2, y2, dash, cap } = d.line;
    return (
      <svg key={key} data-deco-line="" style={{ ...pos, overflow: "visible" }} viewBox={`0 0 ${d.w} ${d.h}`} preserveAspectRatio="none">
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={fill} strokeWidth={d.line.width} strokeDasharray={dash?.join(" ")} strokeLinecap={cap} />
        {d.line.heads?.map((h, i) => <path key={i} d={h.path} fill={h.open ? "none" : fill} stroke={h.open ? fill : "none"} strokeWidth={h.open ? d.line!.width : 0} />)}
      </svg>
    );
  }
  if (d.path && d.pathViewBox) {
    const outline = (
      <svg key={key} style={{ ...pos, transform: flipTransform, ...(d.border ? { overflow: "visible" } : {}) }} viewBox={d.pathViewBox} preserveAspectRatio="none">
        <path d={d.path} fill={d.gradient ? "none" : fill} stroke={stroke} strokeWidth={strokeWidth} {...(d.border ? { vectorEffect: "non-scaling-stroke" } : {})} />
      </svg>
    );
    if (!d.gradient) return outline;
    // The CSS gradient, cut to the same outline (#1163).
    const filled = <div key={`${key}-fill`} style={{ ...pos, transform: flipTransform, ...outlineCss(d, scale), backgroundImage: d.gradient }} />;
    return d.border ? [filled, outline] : filled;
  }
  const polygon = decoPolygon(d);
  if (polygon && d.gradient && !d.border) {
    // グラデーションの多角形: SVG の単色に落とさず、同じ頂点の clip-path で CSS グラデーションを塗る（PPTX と同じ見た目）。
    return <div key={key} style={{ ...pos, transform: flipTransform, ...outlineCss(d, scale), backgroundImage: d.gradient }} />;
  }
  if (polygon) {
    return (
      <svg key={key} style={{ ...pos, transform: flipTransform, ...(d.border ? { overflow: "visible" } : {}) }} viewBox="0 0 100 100" preserveAspectRatio="none">
        <polygon points={polygon} fill={fill} stroke={stroke} strokeWidth={strokeWidth} {...(d.border ? { vectorEffect: "non-scaling-stroke" } : {})} />
      </svg>
    );
  }
  return (
    <div
      key={key}
      style={{
        ...pos,
        // A gradient panel/bar paints its CSS gradient; a plain shape its solid fill (A3).
        ...(d.gradient ? { backgroundImage: d.gradient } : d.hollow ? {} : { backgroundColor: fill }),
        ...outlineCss(d, scale),
        ...(d.rot || ((d.gradient || d.corners) && flipTransform) ? { transform: flipTransform } : {}), // a flat box looks the same mirrored
        ...(d.border ? { border: `${strokeWidth}px solid #${d.border}` } : {}),
      }}
    />
  );
}

/** One picture of the template. #1153: a cropped one is drawn larger behind a frame that cuts it; #1163: the frame may
 *  have an outline of its own, and the picture may be repeated in it. */
export function renderImageDeco(im: ImageDeco, key: string, scale: number): React.ReactNode {
  return withShadow(im.shadow, key, scale, pictureNode(im, key, scale));
}

function pictureNode(im: ImageDeco, key: string, scale: number): React.ReactNode {
  const transform = spinTransform(im);
  const box = boxOf(im);
  const look: React.CSSProperties = { ...(transform ? { transform } : {}), ...(im.alpha !== undefined ? { opacity: im.alpha } : {}) };
  const outline = outlineCss(im, scale);
  if (!im.crop && !im.tile && !im.level && Object.keys(outline).length === 0) {
    return <img key={key} src={im.src} alt="" draggable={false} style={{ ...box, objectFit: "contain", pointerEvents: "none", ...look }} />;
  }
  const inner = im.level ? <div style={levelBox(im)}>{fillingPicture(im, scale)}</div> : fillingPicture(im, scale);
  return <div key={key} data-crop="" style={{ ...box, overflow: "hidden", pointerEvents: "none", ...outline, ...look }}>{inner}</div>;
}

/** The upright box around a turned shape, seen from inside it: a picture that does not turn with its shape fills this. */
function levelBox({ w, h, rot = 0, flipH, flipV }: ImageDeco): React.CSSProperties {
  const a = (rot * Math.PI) / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  const [bw, bh] = [((w * cos + h * sin) / w) * 100, ((w * sin + h * cos) / h) * 100].map((v) => Math.round(v * 1000) / 1000);
  // The shape's own transform backwards.
  const transform = [flipV && "scaleY(-1)", flipH && "scaleX(-1)", `rotate(${-rot}deg)`].filter(Boolean).join(" ");
  return { position: "absolute", left: `${(100 - bw) / 2}%`, top: `${(100 - bh) / 2}%`, width: `${bw}%`, height: `${bh}%`, transform };
}

function fillingPicture(im: ImageDeco, scale: number): React.ReactNode {
  if (im.tile) {
    const px = (v: number) => `${Math.round(v * scale * 1000) / 1000}px`;
    const { x, y, w, h } = im.tile;
    return <div style={{ position: "absolute", inset: 0, backgroundImage: `url(${im.src})`, backgroundRepeat: "repeat", backgroundPosition: `${px(x)} ${px(y)}`, backgroundSize: `${px(w)} ${px(h)}` }} />;
  }
  const { l, t, r, b } = im.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const [w, h] = [1 - l - r, 1 - t - b];
  return (
    <img src={im.src} alt="" draggable={false}
      style={{ position: "absolute", left: `${(-l / w) * 100}%`, top: `${(-t / h) * 100}%`, width: `${100 / w}%`, height: `${100 / h}%`, maxWidth: "none" }} />
  );
}
