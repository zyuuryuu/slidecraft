/**
 * mark-tools.ts — #858 stage 3: put a red circle / box on the RIGHT part of a screenshot without hand
 * coordinates. An AI can say "the Save button is about here" but not where its edges are:
 *
 *  - get_image_grid — the slide's image as drawn, with a labeled 10% grid, so the AI can read a rough
 *    point (x%, y%) off the picture instead of guessing.
 *  - snap_mark — that rough point → the exact box of the UI part under it (image-snap: element fill,
 *    text on a button = the button, a link / icon on the page = its own box), returned as a ready
 *    `<!-- mark: … -->` line for set_slide_markdown. The result is plain %, so rendering never needs pixels.
 *
 * Pixels: a PNG image is decoded directly (no browser); another format is drawn once by the same
 * confined headless browser get_slide_image uses. Pure placement math lives in engine/image-mark-snap (R2).
 */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Session } from "./session";
import { assertIndex } from "./session";
import { GuardError } from "./guard-errors";
import { preparedDeck, requireBrowser, rasterizeHtml } from "./slide-raster";
import { decodePng } from "./png-decode";
import { run, fail } from "./tool-result";
import { autoSelectLayout } from "../engine/template-loader";
import { findSlideLayout } from "../engine/body-arrange-layout";
import { figureRegions, imageRect, drawnImage } from "../engine/visual-placement";
import { intrinsicImageSize } from "../engine/image-intrinsic";
import { snapMarkOnImage, visibleWindow, circleAround } from "../engine/image-mark-snap";
import { markLine } from "../engine/figure-marks";
import type { ImageBlock, ImageRect } from "../engine/slide-schema";
import type { Pixels } from "../engine/image-snap";

export interface MarkToolDeps {
  tool: McpServer["registerTool"];
  sessionOf: (extra: unknown, docId?: string) => Session;
  index: { index: z.ZodNumber };
  doc: { docId: z.ZodOptional<z.ZodString> };
}

/** The n-th (1-based) drawn image of slide `index` and the box it is drawn in. */
export function slideImage(session: Session, index: number, n = 1): { image: ImageBlock; box: ImageRect } {
  const p = preparedDeck(session);
  assertIndex(p.prepared, index);
  const slide = p.prepared.slides[index];
  const layout = findSlideLayout(p.template, slide, autoSelectLayout(slide, index, p.prepared.slides.length, p.catalog));
  const images: { image: ImageBlock; box: ImageRect }[] = [];
  for (const r of figureRegions(slide, layout?.placeholders ?? [])) {
    if (r.figure.kind !== "image" || !r.ph) continue;
    const box = imageRect(r.figure, r.ph);
    if (box) images.push({ image: r.figure, box });
  }
  if (!images.length) throw new GuardError(`スライド ${index} に描かれている画像がありません`, "mark-no-image");
  if (!Number.isInteger(n) || n < 1 || n > images.length) {
    throw new GuardError(`image は 1〜${images.length} で指定します（このスライドの画像は ${images.length} 枚）`, "mark-no-image");
  }
  return images[n - 1];
}

/** The image's pixels: a PNG data URI decodes directly; any other format is drawn by the browser. */
export async function imagePixels(image: ImageBlock, env: NodeJS.ProcessEnv = process.env): Promise<Pixels> {
  const png = image.src.match(/^data:image\/png;base64,(.*)$/s);
  const direct = png ? decodePng(new Uint8Array(Buffer.from(png[1], "base64"))) : null;
  if (direct) return direct;
  const size = intrinsicImageSize(image.src);
  if (!size) throw new GuardError("画像の大きさを読めないため吸着できません（PNG / JPEG / GIF / WebP を使ってください）", "mark-snap-failed");
  const html = `<!doctype html><html><body style="margin:0"><img src="${image.src}" style="display:block;width:${size.w}px;height:${size.h}px"></body></html>`;
  const shot = await rasterizeHtml(requireBrowser(env), html, { env, width: size.w, height: size.h });
  const decoded = decodePng(new Uint8Array(shot));
  if (!decoded) throw new GuardError("画像の画素を読めませんでした", "mark-snap-failed");
  return decoded;
}

/** HTML of the drawn image (its visible window) with a labeled 10% grid, `width` px wide. */
export function imageGridHtml(image: ImageBlock, box: ImageRect, width = 1000): { html: string; width: number; height: number } {
  const drawn = drawnImage(image, box).rect;
  const height = Math.max(1, Math.round((width * drawn.h) / drawn.w));
  const win = visibleWindow(image, box);
  // The visible window scaled to the canvas: the whole image is drawn larger and shifted so only the window shows.
  const iw = width / win.w, ih = height / win.h;
  const lines: string[] = [];
  for (let k = 1; k < 10; k++) {
    const major = k === 5;
    const style = `position:absolute;background:${major ? "rgba(255,0,0,.75)" : "rgba(255,0,0,.45)"}`;
    lines.push(`<div style="${style};left:${k * 10}%;top:0;bottom:0;width:1px"></div>`);
    lines.push(`<div style="${style};top:${k * 10}%;left:0;right:0;height:1px"></div>`);
    const tag = "position:absolute;font:600 11px sans-serif;color:#fff;background:rgba(200,0,0,.85);padding:0 2px;border-radius:2px";
    lines.push(`<div style="${tag};left:calc(${k * 10}% + 2px);top:2px">${k * 10}</div>`);
    lines.push(`<div style="${tag};top:calc(${k * 10}% + 2px);left:2px">${k * 10}</div>`);
  }
  const img = `<img src="${image.src}" style="position:absolute;left:${-win.l * iw}px;top:${-win.t * ih}px;width:${iw}px;height:${ih}px">`;
  const html = `<!doctype html><html><body style="margin:0"><div style="position:relative;width:${width}px;height:${height}px;overflow:hidden">${img}${lines.join("")}</div></body></html>`;
  return { html, width, height };
}

export function registerMarkTools({ tool, sessionOf, index, doc }: MarkToolDeps): void {
  const which = { image: z.number().optional().describe("何枚目の画像か（既定 1）") };
  tool(
    "get_image_grid",
    { description: "スライドの画像に 10% 目盛りを重ねた PNG＝snap_mark に渡す点を読む", inputSchema: { ...index, ...which, ...doc } },
    async (a, extra) => {
      try {
        const { image, box } = slideImage(sessionOf(extra, a.docId), a.index, a.image);
        const g = imageGridHtml(image, box);
        const png = await rasterizeHtml(requireBrowser(process.env), g.html, { width: g.width, height: g.height });
        return { content: [{ type: "image" as const, data: png.toString("base64"), mimeType: "image/png" }] };
      } catch (e) {
        return fail(e);
      }
    },
  );
  tool(
    "snap_mark",
    {
      description: "画像の x%,y% の点 → その下の部品（ボタン・欄・行・リンク等）にぴったりの mark 行。画像の行の直後に貼る",
      inputSchema: {
        ...index,
        ...which,
        x: z.number(),
        y: z.number(),
        shape: z.enum(["rect", "circle"]).optional(),
        label: z.string().optional(),
        prefer: z.enum(["part", "text"]).optional().describe("text＝部品の中の文字だけ囲む"),
        ...doc,
      },
    },
    async (a, extra) =>
      run(async () => {
        const { image, box } = slideImage(sessionOf(extra, a.docId), a.index, a.image);
        const r = snapMarkOnImage(await imagePixels(image), image, box, a.x, a.y, a.prefer);
        if ("error" in r) throw new GuardError(r.error, "mark-snap-failed");
        const shape = a.shape ?? "rect";
        const at = shape === "circle" ? circleAround(r.box) : r.box; // a circle encloses the part's corners
        const mark = { shape, ...at, ...(a.label ? { label: a.label } : {}) } as const;
        return {
          line: markLine(mark),
          box: at,
          snappedTo: r.how === "content" ? "text-or-icon" : "part",
          next: "line を画像の行の直後に足して set_slide_markdown → get_slide_image で確認。狙いと違えば点を部品の中央へ寄せるか prefer を変える",
        };
      }),
  );
}
