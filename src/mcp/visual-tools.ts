/**
 * visual-tools.ts — the AI's VISUAL read tools (split out of server.ts for R1): the current drawing
 * of one slide (#109 PNG / #242 HTML) and of the whole deck as ONE contact sheet (#522). All four
 * ride the single shared rendering `renderSlideHtml` (SlideCard SSR, fonts embedded — the same
 * painter as the preview and the HTML export, R8) and the same confined headless rasterizer.
 * Tool-only (no deck:// mirror for the images): ADR-0008's dual-read rule serves STATE reads;
 * tools/call is the one universally supported channel and binary resources have patchier support.
 */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Session } from "./session";
import { GuardError } from "./guard-errors";
import { rasterizeSlide, renderSlideHtml, rasterizeDeck, renderDeckHtml, DECK_SHEET } from "./slide-raster";
import { run, fail } from "./tool-result";
import { registerPdfTool } from "./pdf-export";
import { registerPngTool } from "./png-export";
import { lightPage, lightSheet } from "./light-page";
import type { AssertDeliverable } from "./deliver";
import { markSeen, rasterizeChangedDeck } from "./visual-delta";

export interface VisualToolDeps {
  /** server.ts's gated registrar (tool-profiles) — registration order is preserved by the call site. */
  tool: McpServer["registerTool"];
  /** explicit docId → active doc → sole doc (server.ts's resolution; never-silent otherwise). */
  sessionOf: (extra: unknown, docId?: string) => Session;
  index: { index: z.ZodNumber };
  doc: { docId: z.ZodOptional<z.ZodString> };
  /** a model reads the results → the HTML pages come light unless asked: light-page.ts (ADR-0051) */
  lean: boolean;
  assertDeliverable: AssertDeliverable;
}

export function registerVisualTools({ tool, sessionOf, index, doc, lean, assertDeliverable }: VisualToolDeps): void {
  const full = { full: z.boolean().optional().describe("書体と大きな画像も埋め込む（数万トークン）") };
  // #109: the AI's visual design check — screenshot the SHARED HTML rendering (SlideCard SSR,
  // fonts embedded) in a locally installed headless Chrome/Edge, network-dead and script-free.
  tool(
    "get_slide_image",
    { description: "1スライドの描画 PNG（視覚チェック用・ローカル Chrome/Edge 要、未検出時は SLIDECRAFT_BROWSER）。全枚は get_deck_image", inputSchema: { ...index, ...doc } },
    async (a, extra) => {
      try {
        const s = sessionOf(extra, a.docId);
        const img = await rasterizeSlide(s, a.index);
        markSeen(s, img.shownBodies);
        return { content: [{ type: "image" as const, data: img.pngBase64, mimeType: img.mimeType }] };
      } catch (e) {
        return fail(e);
      }
    },
  );
  // #242: same shared rendering as get_slide_image, minus the local-browser requirement — the caller
  // rasterizes with its own means (CI/sandboxes often have no Chrome/Edge). R8: no second render
  // path — `renderSlideHtml` IS the exact page get_slide_image screenshots.
  tool(
    "get_slide_html",
    { description: "get_slide_image と同一描画の自己完結 HTML（Chrome/Edge が無い環境向け）", inputSchema: { ...index, ...full, ...doc } },
    (a, extra) => run(() => { const html = renderSlideHtml(sessionOf(extra, a.docId), a.index); return a.full ?? !lean ? html : lightPage(html); }),
  );
  // #522 (ADR-0037 D3, hot loop): the WHOLE deck as ONE contact sheet — the finishing check that
  // used to cost one get_slide_image per slide (29 calls measured in #516) becomes one round trip.
  // Each cell is renderSlideHtml's exact body laid out in a grid and shot ONCE by the same
  // rasterizer (R8: no compositing library, no second render path). Cells are labeled with the
  // 0-based index every other slide tool takes.
  const sheet = {
    start: z.number().int().optional().describe("先頭スライド（0-based・既定 0）"),
    columns: z.number().int().optional().describe(`格子の列数（既定 ${DECK_SHEET.columns}・枚数が少なければ列数も縮む）`),
    maxSlides: z.number().int().optional().describe(`この 1 枚に載せる最大枚数（既定 ${DECK_SHEET.maxSlides}・超過分は truncated:true と nextStart で続きを取る）`),
    ...doc,
  };
  // onlyChanged (visual-delta.ts): the re-check after an edit returns only slides whose drawing this
  // session has not yet returned as an image — exact (deterministic render, content hash), not a diff.
  const onlyChanged = { onlyChanged: z.boolean().optional().describe("true=前回返した後に描画が変わったスライドだけ（無変化なら画像なし）") };
  tool(
    "get_deck_image",
    { description: `deck 全枚（または start から）の現在の描画を 1 枚の PNG（格子サムネイル・各セル左上に 0-based index）で返す。仕上がり確認は最後に 1 回、直した後は onlyChanged:true（既定 ${DECK_SHEET.columns} 列・最大 ${DECK_SHEET.maxSlides} 枚）。細部は get_slide_image(index)。ブラウザ要件も同じ`, inputSchema: { ...sheet, ...onlyChanged } },
    async (a, extra) => {
      try {
        const s = sessionOf(extra, a.docId);
        if (a.onlyChanged) {
          if (a.start !== undefined) return fail(new GuardError("onlyChanged と start は同時に指定できません（onlyChanged は deck 全体から変化分を選びます）", "invalid-argument"));
          const d = await rasterizeChangedDeck(s, { columns: a.columns, maxSlides: a.maxSlides });
          const { total, changed, unchanged, remaining, columns, width, height, truncated } = d.meta;
          const meta = { onlyChanged: true, total, changed, unchanged, remaining, columns, width, height, truncated };
          const text = { type: "text" as const, text: JSON.stringify(d.png ? meta : { ...meta, note: "前回画像で返した後に描画の変わったスライドはありません" }) };
          return { content: d.png ? [{ type: "image" as const, data: d.png.pngBase64, mimeType: d.png.mimeType }, text] : [text] };
        }
        const img = await rasterizeDeck(s, { start: a.start, columns: a.columns, maxSlides: a.maxSlides });
        markSeen(s, img.shownBodies);
        const { from, count, total, columns, width, height, truncated } = img;
        const meta = { from, count, total, columns, width, height, truncated, ...(truncated ? { nextStart: from + count } : {}) };
        return {
          content: [
            { type: "image" as const, data: img.pngBase64, mimeType: img.mimeType },
            { type: "text" as const, text: JSON.stringify(meta) },
          ],
        };
      } catch (e) {
        return fail(e);
      }
    },
  );
  tool(
    "get_deck_html",
    { description: "get_deck_image と同一のコンタクトシートを自己完結 HTML 文字列で返す＝ローカルに Chrome/Edge が無い環境向け。{html, from, count, total, columns, width, height, truncated}", inputSchema: { ...sheet, ...full } },
    (a, extra) =>
      run(() => {
        const s = sessionOf(extra, a.docId);
        const draw = (maxSlides = a.maxSlides) => renderDeckHtml(s, { start: a.start, columns: a.columns, maxSlides });
        const { html, meta } = a.full ?? !lean ? draw() : lightSheet(draw, a.maxSlides !== undefined);
        const { from, count, total, columns, width, height, truncated } = meta;
        return { html, from, count, total, columns, width, height, truncated, ...(truncated ? { nextStart: from + count } : {}) };
      }),
  );
  registerPdfTool(tool, sessionOf, doc, assertDeliverable); // the same drawing, printed: one slide per page
  registerPngTool(tool, sessionOf, doc, assertDeliverable); // the same document, photographed: one PNG per slide
}
