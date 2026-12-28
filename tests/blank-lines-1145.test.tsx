/**
 * blank-lines-1145.test.tsx — #1145: a blank line in the body is as tall in the preview, HTML, PDF and PNG as in the PPTX.
 * PowerPoint gives an empty paragraph one line; a browser gives an empty <div> none, so the text below moved up.
 *  - every blank paragraph of the PPTX is a drawn line (a <br>) in the slide's markup, and no other paragraph has one;
 *  - the overflow estimate counts the same line (R8);
 *  - a body without blank lines keeps its markup (held by the existing goldens).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { generatePptx } from "../src/engine/placeholder-filler";
import { bodyTextFit } from "../src/engine/text-fit";
import type { Paragraph } from "../src/engine/slide-schema";
import { createSession, newProject } from "../src/mcp/session";
import { preparedDeck, renderSlideBody } from "../src/mcp/slide-raster";

const TEMPLATE = new Uint8Array(readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")));
const BODY = "### 売上高\n- 144億円\n\n本文の行\n\n### 営業利益率\n- 8.2%";

async function slide2(body: string) {
  const s = createSession(null);
  await newProject(s, TEMPLATE, `# 表紙\n\n---\n\n# 題名\n\n${body}`);
  const zip = await JSZip.loadAsync(await generatePptx(s.deck!, s.template!));
  const xml = await zip.file("ppt/slides/slide2.xml")!.async("string");
  const bodyBox = [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => m[0]).find((sp) => sp.includes("144億円"))!;
  const paragraphs = [...bodyBox.matchAll(/<a:p>[\s\S]*?<\/a:p>/g)].map((m) => [...m[0].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => t[1]).join(""));
  return { paragraphs, html: renderSlideBody(preparedDeck(s), 1) };
}
const breaks = (html: string) => html.match(/<br\/?>/g)?.length ?? 0;

describe("#1145 blank lines in the body", () => {
  it("the preview, PDF and PNG give a line to each blank paragraph of the PPTX", async () => {
    const { paragraphs, html } = await slide2(BODY);
    const blank = paragraphs.filter((t) => !t.trim()).length;
    expect(blank).toBeGreaterThan(0);
    expect(breaks(html)).toBe(blank);
    // …in the same place: between the same neighbours.
    const at = html.indexOf("本文の行");
    expect(breaks(html.slice(html.indexOf("144億円"), at))).toBe(paragraphs.slice(0, paragraphs.indexOf("本文の行")).filter((t) => !t.trim()).length);
  });

  it("a body without blank lines has none", async () => {
    const { paragraphs, html } = await slide2("- 144億円\n- 8.2%");
    expect(paragraphs).toEqual(["144億円", "8.2%"]);
    expect(breaks(html)).toBe(0);
  });

  it("the overflow estimate counts a blank line as one line", () => {
    const style = { w: 6, h: 4, fontSize: 18 };
    const p = (text: string): Paragraph => ({ segments: [{ text }] });
    expect(bodyTextFit([p("あ"), p(""), p("い")], style).lines).toBeCloseTo(3, 5);
  });
});
