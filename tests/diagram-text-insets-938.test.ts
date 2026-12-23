/**
 * diagram-text-insets-938.test.ts — #938: the preview fits a diagram text against its whole box (minus 1px pads),
 * but PowerPoint's default side insets (0.1in each) stayed on every text that needed no shrink. A label whose width
 * fell between "box − 0.2in" and "box" was one line in the preview and two in the PPTX. Every text the shared
 * shrink / wrap rule measures must be written with the insets that rule assumes: none.
 */
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import type { DiagramSpec } from "../src/engine/schema";
import { renderToBuffer } from "../src/engine/pptx-writer";
import { estTextWidth } from "../src/engine/draw-target";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";

const EMU = 914400;
const DEFAULT_INSET = 91440; // OOXML default lIns / rIns

async function shapeOf(spec: DiagramSpec, text: string): Promise<{ avail: number; need: number; insets: number[] }> {
  const zip = await JSZip.loadAsync(await renderToBuffer(spec));
  const xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
  const sp = [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => m[0]).find((s) => s.includes(`<a:t>${text}</a:t>`));
  if (!sp) throw new Error(`no shape holds "${text}"`);
  const body = sp.match(/<a:bodyPr[^>]*>/)![0];
  const ins = (k: string) => Number(body.match(new RegExp(`\\b${k}="(\\d+)"`))?.[1] ?? DEFAULT_INSET);
  const insets = [ins("lIns"), ins("rIns")];
  const w = Number(sp.match(/<a:ext cx="(\d+)"/)![1]);
  const pt = Number(sp.match(/\bsz="(\d+)"/)![1]) / 100;
  return { avail: (w - insets[0] - insets[1]) / EMU, need: estTextWidth(text, pt) / 72, insets };
}

describe("diagram text insets (#938)", () => {
  it("a name that just fits its icon node stays on one line in the PPTX", async () => {
    const label = "ロードバランサ";
    const spec = {
      type: "flowchart", direction: "TB", title: "Web三層構成", classDefs: {},
      nodes: [{ id: "lb", label, icon: "load_balancer" }, { id: "web", label: "Webサーバ", icon: "server" }],
      edges: [{ from: "lb", to: "web" }], groups: [], lanes: [],
      layout: { node_width: 2.0, node_height: 0.7, h_gap: 0.5, v_gap: 0.8 },
    } as unknown as DiagramSpec; // samples/deck-02-diagrams.md, slide 2
    const { avail, need, insets } = await shapeOf(spec, label);
    expect(insets).toEqual([0, 0]);
    expect(need).toBeLessThanOrEqual(avail);
  });

  it("text the painter wraps is given the same width in the PPTX as in the preview", async () => {
    const spec = mermaidToDiagramSpec("timeline\n  title 沿革\n  2020 : 創業\n  2021 : 増資")!;
    expect((await shapeOf(spec, "創業")).insets).toEqual([0, 0]);
  });
});
