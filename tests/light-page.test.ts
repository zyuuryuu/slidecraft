/** light-page.test.ts — ADR-0051 stage 3: what is cut from an HTML page a model reads (src/mcp/light-page.ts). */
import { describe, it, expect } from "vitest";
import { lightPage, lightSheet, SHEET_MAX } from "../src/mcp/light-page";

const page = (head: string, body: string): string => `<!doctype html><html><head><style>${head}</style></head><body>${body}</body></html>`;
const photo = `data:image/jpeg;base64,${"A".repeat(30_000)}`;
const icon = `data:image/svg+xml;utf8,%3Csvg%3E`;

describe("lightPage", () => {
  it("cuts the fonts and the author's pictures, keeps icons and markup, and says what it left out", () => {
    const out = lightPage(page('p{color:red}@font-face{font-family:"X";src:url(data:font/ttf;base64,AAAA) format("truetype")}', `<img src="${photo}"><img src="${icon}"><p>本文</p>`));
    expect(out).toContain("p{color:red}</style>");
    expect(out).not.toContain("data:font");
    expect(out).not.toContain(photo);
    expect(out).toContain(icon);
    expect(out).toContain("<p>本文</p>");
    expect(out).toMatch(/<head><!-- 省いたもの: 書体・大きな画像 1 個.*full:true/);
  });
  it("leaves a page with nothing to cut alone", () => {
    const p = page("p{}", `<img src="${icon}">`);
    expect(lightPage(p)).toBe(p);
  });
});

describe("lightSheet", () => {
  const deck = (perSlide: number) => (max = 30) => ({ html: page("", "x".repeat(perSlide * max)), meta: { count: max } });
  it("takes fewer slides until the sheet fits, and never fewer than one", () => {
    const r = lightSheet(deck(5_000), false);
    expect(r.html.length).toBeLessThanOrEqual(SHEET_MAX);
    expect(r.meta.count).toBeGreaterThan(5);
    expect(lightSheet(deck(90_000), false).meta.count).toBe(1);
  });
  it("keeps the number of slides the AI asked for", () => {
    expect(lightSheet(deck(5_000), true).meta.count).toBe(30);
  });
});
