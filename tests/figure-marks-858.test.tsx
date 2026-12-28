/**
 * figure-marks-858.test.tsx — #858（ADR-0044 D3）: 画像の上に赤丸・赤枠（＋矢印とラベル）を重ねる。
 *
 *   - 記法 `<!-- mark: circle 62% 40% 14% 10% "ラベル" -->` を画像の行のすぐ下に置く（figure-marks.ts）
 *   - 位置は画像が実際に描かれた矩形（drawnImage）に対する %（figure-marks-layout.ts）
 *   - PPTX（placeholder-filler）とプレビュー（SlideCard）は同じ slideMarkLayers → paintMarks を通る（R8 一致テスト）
 *   - 書式違反・直前に画像が無い mark は mark-dropped、画像の外は mark-outside-figure（never-silent）
 *   - mark の無いデッキは何も変わらない（既存 golden は不変）
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { parseMd, parseMdReport } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { generatePptx } from "../src/engine/placeholder-filler";
import { loadTemplate, findLayout, autoSelectLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { parseMarkLine, markLine } from "../src/engine/figure-marks";
import { layoutMarks, slideMarkLayers, EMPHASIS_COLOR, MARK_LINE_PT } from "../src/engine/figure-marks-layout";
import { tableCellRects } from "../src/engine/table-layout";
import { figureRegions } from "../src/engine/visual-placement";
import { diagramNodeBoxes, SECOND_ENGINE_TYPES } from "../src/engine/diagram-painter";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { diagnoseDeck, parseNoticesToIssues, REVIEW_RULES } from "../src/engine/deck-diagnostics";
import { SlideCard } from "../src/components/SlidePreview";
import { arrangedLayout } from "../src/engine/body-arrange-layout";
import type { DeckIR } from "../src/engine/slide-schema";

const REPORT = resolve(__dirname, "fixtures/templates/報告書テンプレート_全レイアウト見本.pptx");
const IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC";

let tpl: TemplateData;
beforeAll(async () => {
  tpl = await loadTemplate(readFileSync(REPORT));
});

const E = (n: number) => Math.round(n * 914400);

async function slideXml(md: string): Promise<string> {
  const deck = parseMd(md);
  deck.template = undefined;
  const zip = await JSZip.loadAsync(await generatePptx(deck, tpl));
  return zip.file("ppt/slides/slide1.xml")!.async("string");
}

function layoutOf(deck: DeckIR) {
  return findLayout(tpl, autoSelectLayout(deck.slides[0], 0, deck.slides.length, buildCatalog(tpl)))!;
}

describe("parseMarkLine / markLine — 記法（往復）", () => {
  it("circle ＋ラベル、rect ラベル無し", () => {
    expect(parseMarkLine(`<!-- mark: circle 62% 40% 14% 10% "ここを押す" -->`)).toEqual({ mark: { shape: "circle", x: 62, y: 40, w: 14, h: 10, label: "ここを押す" } });
    expect(parseMarkLine("<!-- mark: rect 5% 70.5% 40% 18% -->")).toEqual({ mark: { shape: "rect", x: 5, y: 70.5, w: 40, h: 18 } });
  });

  it("mark でない行は null", () => {
    expect(parseMarkLine("<!-- note -->")).toBeNull();
    expect(parseMarkLine("mark: circle 1% 1% 1% 1%")).toBeNull();
  });

  it.each([
    ["<!-- mark: star 1% 1% 10% 10% -->", "形"],
    ["<!-- mark: circle 1 1 10 10 -->", "%"],
    ["<!-- mark: circle 1% 1% 10% -->", "%"],
    ["<!-- mark: circle 1% 1% 0% 10% -->", "0%"],
    [`<!-- mark: circle 1% 1% 10% 10% "閉じない -->`, "閉じて"],
    [`<!-- mark: circle 1% 1% 10% 10% "a" "b" -->`, "1 つ"],
  ])("書式違反は理由つきのエラー: %s", (line, word) => {
    const r = parseMarkLine(line);
    expect(r && "error" in r ? r.error : "").toContain(word);
  });

  it("markLine は parseMarkLine の逆", () => {
    const line = `<!-- mark: circle 62% 40% 14% 10% "ここを押す" -->`;
    const r = parseMarkLine(line)!;
    expect("mark" in r && markLine(r.mark)).toBe(line);
    expect(markLine({ shape: "rect", x: 1 / 3, y: 0, w: 50, h: 50 })).toBe("<!-- mark: rect 0.33% 0% 50% 50% -->");
  });
});

describe("Markdown → SlideIR（画像に紐づける）と往復", () => {
  const md = `# 操作手順\n\n![管理画面](${IMG})\n<!-- mark: circle 62% 40% 14% 10% "ここを押す" -->\n\n<!-- mark: rect 5% 70% 40% 18% -->`;

  it("画像の直下（空行を挟んでよい）の mark は画像の marks になり、本文には出ない", () => {
    const { deck, notices } = parseMdReport(md);
    const s = deck.slides[0];
    expect(s.image?.marks).toEqual([
      { shape: "circle", x: 62, y: 40, w: 14, h: 10, label: "ここを押す" },
      { shape: "rect", x: 5, y: 70, w: 40, h: 18 },
    ]);
    expect(s.placeholders.some((p) => p.idx === "1")).toBe(false);
    expect(notices).toEqual([]);
  });

  it("往復しても marks は同じ", () => {
    const deck = parseMd(md);
    const again = parseMd(serializeMd(deck));
    expect(again.slides[0].image?.marks).toEqual(deck.slides[0].image?.marks);
    expect(serializeMd(again)).toBe(serializeMd(deck));
  });

  it("画像が 2 枚なら、それぞれ直上の画像に付く", () => {
    const deck = parseMd(`# 2 枚\n\n![a](${IMG})\n<!-- mark: rect 1% 1% 10% 10% -->\n\n![b](${IMG})\n<!-- mark: circle 50% 50% 10% 10% -->`);
    const figs = deck.slides[0].figures!.filter((f) => f.kind === "image");
    expect(figs.map((f) => f.kind === "image" && f.marks?.map((m) => m.shape))).toEqual([["rect"], ["circle"]]);
    expect(deck.slides[0].image?.marks?.[0].shape).toBe("rect");
    expect(parseMd(serializeMd(deck)).slides[0].figures).toEqual(deck.slides[0].figures);
  });

  it("<!-- col --> のスライドの画像にも付く", () => {
    const deck = parseMd(`# 列\n\n![a](${IMG})\n<!-- mark: rect 1% 1% 10% 10% -->\n\n<!-- col -->\n- 左\n\n<!-- col -->\n- 右`);
    expect(deck.slides[0].image?.marks).toEqual([{ shape: "rect", x: 1, y: 1, w: 10, h: 10 }]);
  });

  it.each([
    ["画像が無い", `# 無し\n\n- 本文\n<!-- mark: rect 1% 1% 10% 10% -->`],
    ["間に本文がある", `# 間\n\n![a](${IMG})\n- 本文\n<!-- mark: rect 1% 1% 10% 10% -->`],
    ["表でない | 行の下", `# 表\n\n| a | b |\n<!-- mark: rect 1% 1% 10% 10% -->`],
    ["最背面の画像", `# 背景\n\n- 本文\n\n![a](${IMG}){behind=1}\n<!-- mark: rect 1% 1% 10% 10% -->`],
    ["書式違反", `# 違反\n\n![a](${IMG})\n<!-- mark: star 1% 1% 10% 10% -->`],
  ])("%s → 描かれず mark-dropped（本文テキストにもならない）", (_name, src) => {
    const { deck, notices } = parseMdReport(src);
    expect(notices.map((n) => n.kind)).toEqual(["mark-dropped"]);
    expect(JSON.stringify(deck)).not.toContain("mark:");
    const issues = parseNoticesToIssues(deck, notices);
    expect(issues[0].id).toBe("mark-dropped");
    expect(issues[0].message).toContain(notices[0].detail!);
  });

  it("コードフェンスの中の mark 行はコードのまま", () => {
    const deck = parseMd("# コード\n\n```html\n<!-- mark: rect 1% 1% 10% 10% -->\n```");
    expect(deck.slides[0].code?.content).toBe("<!-- mark: rect 1% 1% 10% 10% -->");
  });

  it("mark の無いスライドの SlideIR に marks キーは現れない", () => {
    const s = parseMd(`# 画像\n\n![a](${IMG})`).slides[0];
    expect(s.image && "marks" in s.image).toBe(false);
  });
});

describe("layoutMarks — 位置（純粋）", () => {
  const fig = { x: 1, y: 1, w: 8, h: 4 };

  it("% は描かれた矩形に対する割合", () => {
    const [m] = layoutMarks([{ shape: "rect", x: 25, y: 50, w: 50, h: 25 }], fig);
    expect(m.box).toEqual({ x: 3, y: 3, w: 4, h: 1 });
    expect(m.insideFigure).toBe(true);
  });

  it("ラベルは右に収まれば右、矢印は印の右辺の中点へ", () => {
    const [m] = layoutMarks([{ shape: "circle", x: 10, y: 40, w: 10, h: 20, label: "ここ" }], fig);
    expect(m.label!.box.x).toBeGreaterThan(m.box.x + m.box.w);
    expect(m.label!.to).toEqual({ x: m.box.x + m.box.w, y: m.box.y + m.box.h / 2 });
    expect(m.label!.insideFigure).toBe(true);
  });

  it("右に入らなければ左へ", () => {
    const [m] = layoutMarks([{ shape: "circle", x: 85, y: 40, w: 10, h: 20, label: "ここを押す" }], fig);
    expect(m.label!.box.x + m.label!.box.w).toBeLessThan(m.box.x);
    expect(m.label!.insideFigure).toBe(true);
  });

  it("画像の外にはみ出す印・ラベルは印を付ける", () => {
    const [m] = layoutMarks([{ shape: "rect", x: 90, y: 90, w: 20, h: 20 }], fig);
    expect(m.insideFigure).toBe(false);
    const [n] = layoutMarks([{ shape: "rect", x: 0, y: 0, w: 100, h: 100, label: "全体" }], fig);
    expect(n.label!.insideFigure).toBe(false);
  });
});

describe("PPTX とプレビューが同じ位置に描く（R8 一致テスト）", () => {
  const md = `# 操作手順\n\n![管理画面](${IMG})\n<!-- mark: circle 62% 40% 14% 10% "ここを押す" -->\n<!-- mark: rect 5% 70% 40% 18% -->`;

  it("PPTX: 楕円・角丸の枠（塗りなし・3pt・強調色）とラベル、位置は slideMarkLayers と一致", async () => {
    const deck = parseMd(md);
    const [layer] = slideMarkLayers(deck.slides[0], layoutOf(deck).placeholders);
    const xml = await slideXml(md);
    const at = (b: { x: number; y: number; w: number; h: number }) => `<a:off x="${E(b.x)}" y="${E(b.y)}"/><a:ext cx="${E(b.w)}" cy="${E(b.h)}"/>`;
    const circle = layer.marks[0];
    const shapeXml = (b: typeof circle.box) => {
      const i = xml.indexOf(at(b));
      expect(i).toBeGreaterThan(0);
      return xml.slice(i, xml.indexOf("</p:sp>", i));
    };
    const c = shapeXml(circle.box);
    expect(c).toContain('prst="ellipse"');
    expect(c).not.toMatch(/<\/a:prstGeom><a:(solidFill|gradFill)/); // unfilled: no fill after the geometry (as the #401 frame)
    expect(c).toContain(`<a:ln w="${MARK_LINE_PT * 12700}"`);
    expect(c).toContain(`<a:srgbClr val="${EMPHASIS_COLOR}"/>`);
    expect(shapeXml(layer.marks[1].box)).toContain('prst="roundRect"');
    expect(xml).toContain("<a:t>ここを押す</a:t>");
    expect(xml).toContain('typeface="'); // label font resolved from the template (no raw +mn-lt ref left when fonts are known)
    // each mark is its own group
    expect((xml.match(/<p:grpSp>/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("プレビュー: 同じ箱に SVG の楕円・矩形・ラベルを描く", () => {
    const deck = parseMd(md);
    const layout = layoutOf(deck);
    const [layer] = slideMarkLayers(deck.slides[0], layout.placeholders);
    const html = renderToStaticMarkup(<SlideCard slide={deck.slides[0]} slideIndex={0} totalSlides={1} layout={layout} masterBgColor={tpl.masterBgColor} scale={96} exportMode />);
    expect(html).toContain("data-figure-marks");
    const px = (v: number) => Math.round(v * 96 * 100) / 100;
    const c = layer.marks[0].box;
    expect(html).toContain(`<ellipse cx="${px(c.x) + px(c.w) / 2}" cy="${px(c.y) + px(c.h) / 2}" rx="${px(c.w) / 2}" ry="${px(c.h) / 2}" fill="none" stroke="#${EMPHASIS_COLOR}"`);
    const r = layer.marks[1].box;
    expect(html).toContain(`<rect x="${px(r.x)}" y="${px(r.y)}" width="${px(r.w)}" height="${px(r.h)}"`);
    expect(html).toContain("ここを押す");
  });

  it("ラベルの記号は PPTX でもプレビューでもエスケープされる", async () => {
    const src = `# 記号\n\n![a](${IMG})\n<!-- mark: rect 10% 10% 20% 20% "A&B <c>" -->`;
    expect(await slideXml(src)).toContain("<a:t>A&amp;B &lt;c&gt;</a:t>");
    const deck = parseMd(src);
    const html = renderToStaticMarkup(<SlideCard slide={deck.slides[0]} slideIndex={0} totalSlides={1} layout={layoutOf(deck)} masterBgColor={tpl.masterBgColor} scale={96} exportMode />);
    expect(html).toContain("A&amp;B &lt;c&gt;");
    expect(html).not.toContain("<c>");
  });

  it("mark の無いスライドには何も足さない", async () => {
    const plain = `# 操作手順\n\n![管理画面](${IMG})`;
    const xml = await slideXml(plain);
    expect(xml).not.toContain(EMPHASIS_COLOR);
    const deck = parseMd(plain);
    const html = renderToStaticMarkup(<SlideCard slide={deck.slides[0]} slideIndex={0} totalSlides={1} layout={layoutOf(deck)} masterBgColor={tpl.masterBgColor} scale={96} exportMode />);
    expect(html).not.toContain("data-figure-marks");
  });
});

describe("診断（never-silent）", () => {
  it("ルールが登録されている", () => {
    expect(REVIEW_RULES).toContainEqual({ id: "mark-dropped", level: "warn" });
    expect(REVIEW_RULES).toContainEqual({ id: "mark-outside-figure", level: "warn" });
    expect(REVIEW_RULES).toContainEqual({ id: "mark-target-missing", level: "warn" });
    expect(REVIEW_RULES).toContainEqual({ id: "mark-label-outside", level: "info" });
  });

  it("画像の外にはみ出す印は mark-outside-figure、収まる印は何も出ない", () => {
    const run = (mark: string) => {
      const deck = parseMd(`# 図\n\n![a](${IMG})\n${mark}`);
      return diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((i) => i.id?.startsWith("mark-")).map((i) => i.id);
    };
    expect(run("<!-- mark: rect 90% 10% 20% 20% -->")).toEqual(["mark-outside-figure"]);
    expect(run("<!-- mark: rect 10% 10% 20% 20% -->")).toEqual([]);
    expect(run(`<!-- mark: rect 0% 0% 100% 100% "全体" -->`)).toEqual(["mark-label-outside"]);
  });

  it("対象（セル・ノード）で指した印は、端にあって少しはみ出しても警告しない", () => {
    const run = (body: string) =>
      diagnoseDeck(parseMd(`# 図\n\n${body}`), buildCatalog(tpl), tpl.layouts).map((i) => i.id).filter((id) => id === "mark-outside-figure");
    const table = `| 項目 | 目標 |\n| --- | --- |\n${Array.from({ length: 9 }, (_, i) => `| 行${i} | ${i} 億円 |`).join("\n")}`;
    const diagram = "```diagram\ntype: flowchart\nnodes:\n  - { id: a, label: 受付 }\n  - { id: b, label: 完了 }\nedges:\n  - { from: a, to: b }\n```";
    expect(run(`${table}\n<!-- mark: circle cell="8 億円" -->`)).toEqual([]);
    expect(run(`${diagram}\n<!-- mark: rect node=b -->`)).toEqual([]);
    expect(run(`${table}\n<!-- mark: rect 90% 10% 20% 20% -->`)).toEqual(["mark-outside-figure"]); // % は従来どおり
  });
});

describe("表のセルを対象で指す（第 2 段）", () => {
  const TABLE = "| 項目 | 現状 | 目標 |\n| --- | --- | --- |\n| 売上 | 1.2 億 | 1.5 億 |\n| 利益率 | 8% | **12%** |";

  it("記法: cell=行,列 / 範囲 / cell=\"文字\" の往復", () => {
    for (const line of [
      "<!-- mark: rect cell=3,2 -->",
      `<!-- mark: circle cell=2,1:2,3 "前年より増" -->`,
      `<!-- mark: rect cell="12%" -->`,
    ]) {
      const r = parseMarkLine(line)!;
      expect("mark" in r && markLine(r.mark)).toBe(line);
    }
    expect(parseMarkLine("<!-- mark: rect cell=0,2 -->")).toEqual({ error: expect.stringContaining("1 から") });
  });

  it("表のすぐ下の mark は表の marks になり、往復で同じ", () => {
    const md = `# 表\n\n${TABLE}\n<!-- mark: rect cell=3,2 -->\n<!-- mark: circle cell="12%" "目標" -->`;
    const { deck, notices } = parseMdReport(md);
    expect(notices).toEqual([]);
    expect(deck.slides[0].table?.marks).toEqual([
      { shape: "rect", cell: { row: 3, col: 2 } },
      { shape: "circle", text: "12%", label: "目標" },
    ]);
    expect(parseMd(serializeMd(deck)).slides[0].table).toEqual(deck.slides[0].table);
  });

  it("セルの位置は表を描く計算（列幅・行の高さ）と同じ。文字は見えている文字で探す", () => {
    const deck = parseMd(`# 表\n\n${TABLE}\n<!-- mark: rect cell=3,2 -->\n<!-- mark: rect cell="12%" -->\n<!-- mark: rect cell=2,1:2,3 -->`);
    const layout = layoutOf(deck);
    const region = figureRegions(deck.slides[0], layout.placeholders).find((r) => r.figure.kind === "table")!;
    const rects = tableCellRects(deck.slides[0].table!.rows, region.ph!.style);
    const [layer] = slideMarkLayers(deck.slides[0], layout.placeholders);
    const near = (a: object | undefined, b: object) => Object.entries(b).forEach(([k, v]) => expect((a as Record<string, number>)[k]).toBeCloseTo(v as number, 9));
    near(layer.marks[0].box, rects[2][1]);
    near(layer.marks[1].box, rects[2][2]); // **12%** → its visible text 12%
    const row = layer.marks[2].box!;
    expect(row.x).toBeCloseTo(rects[1][0].x, 9);
    expect(row.x + row.w).toBeCloseTo(rects[1][2].x + rects[1][2].w, 9);
  });

  it("PPTX とプレビューが同じ箱に描く", async () => {
    const md = `# 表\n\n${TABLE}\n<!-- mark: rect cell=3,2 "ここ" -->`;
    const deck = parseMd(md);
    const layout = layoutOf(deck);
    const box = slideMarkLayers(deck.slides[0], layout.placeholders)[0].marks[0].box!;
    expect(await slideXml(md)).toContain(`<a:off x="${E(box.x)}" y="${E(box.y)}"/><a:ext cx="${E(box.w)}" cy="${E(box.h)}"/>`);
    const html = renderToStaticMarkup(<SlideCard slide={deck.slides[0]} slideIndex={0} totalSlides={1} layout={layout} masterBgColor={tpl.masterBgColor} scale={96} exportMode />);
    const px = (v: number) => Math.round(v * 96 * 100) / 100;
    expect(html).toContain(`<rect x="${px(box.x)}" y="${px(box.y)}" width="${px(box.w)}" height="${px(box.h)}"`);
  });

  it("無いセル・無い文字は描かず mark-target-missing", async () => {
    const md = `# 表\n\n${TABLE}\n<!-- mark: rect cell=9,1 -->\n<!-- mark: rect cell="存在しない" -->`;
    const deck = parseMd(md);
    const issues = diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((i) => i.id === "mark-target-missing");
    expect(issues.map((i) => i.message)).toEqual([expect.stringContaining("9 行目がありません"), expect.stringContaining("「存在しない」を含むセルがありません")]);
    expect(await slideXml(md)).not.toContain(EMPHASIS_COLOR);
  });

  it("画像に cell= を書くと mark-target-missing", () => {
    const deck = parseMd(`# 図\n\n![a](${IMG})\n<!-- mark: rect cell=1,1 -->`);
    expect(diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((i) => i.id === "mark-target-missing")).toHaveLength(1);
  });
});

describe("図のノードを id で指す（第 2 段）", () => {
  const FLOW = "```diagram\ntype: flowchart\ndirection: LR\nnodes:\n  - id: web\n    label: Web\n  - id: api\n    label: API\n  - id: db\n    label: DB\nedges:\n  - from: web\n    to: api\n  - from: api\n    to: db\n```";

  it("記法 node=id の往復、図の直後の mark は図の marks", () => {
    const line = `<!-- mark: circle node=db "ここが遅い" -->`;
    const r = parseMarkLine(line)!;
    expect("mark" in r && markLine(r.mark)).toBe(line);
    const { deck, notices } = parseMdReport(`# 構成\n\n${FLOW}\n${line}`);
    expect(notices).toEqual([]);
    expect(deck.slides[0].diagram?.marks).toEqual([{ shape: "circle", node: "db", label: "ここが遅い" }]);
    expect(parseMd(serializeMd(deck)).slides[0].diagram).toEqual(deck.slides[0].diagram);
  });

  it("ノードの位置は図を描く計算と同じ（単独の図・本文の横の図）", async () => {
    for (const md of [`# 構成\n\n${FLOW}\n<!-- mark: rect node=api -->`, `# 構成\n\n- 説明\n\n${FLOW}\n<!-- mark: rect node=api -->`]) {
      const deck = parseMd(md);
      const layout = arrangedLayout(deck.slides[0], layoutOf(deck)); // #1108: 本文の下に置かれることがある
      const region = figureRegions(deck.slides[0], layout.placeholders).find((r) => r.figure.kind === "diagram")!;
      const spec = parseDiagramYaml(deck.slides[0].diagram!.yaml)!;
      const node = diagramNodeBoxes(spec, { omitTitle: true, region: region.solo ? undefined : region.ph!.style })!.get("api")!;
      const box = slideMarkLayers(deck.slides[0], layout.placeholders)[0].marks[0].box!;
      expect(box.x).toBeLessThan(node.x);
      expect(box.x + box.w).toBeGreaterThan(node.x + node.w);
      expect(box.y + box.h / 2).toBeCloseTo(node.y + node.h / 2, 9);
      // the export draws the node at exactly that box (its shape xfrm), and the mark frame around it
      const xml = await slideXml(md);
      expect(xml).toContain(`<a:off x="${E(box.x)}" y="${E(box.y)}"/><a:ext cx="${E(box.w)}" cy="${E(box.h)}"/>`);
      expect(xml).toContain(`<a:off x="${E(node.x)}" y="${E(node.y)}"/>`);
    }
  });

  it("無いノード・ノードの無い種類は描かず mark-target-missing", () => {
    const run = (md: string) => diagnoseDeck(parseMd(md), buildCatalog(tpl), tpl.layouts).filter((i) => i.id === "mark-target-missing").map((i) => i.message);
    expect(run(`# 構成\n\n${FLOW}\n<!-- mark: rect node=cache -->`)).toEqual([expect.stringContaining("ノード「cache」がありません（ある id: web, api, db）")]);
    expect(run("# 円\n\n```diagram\ntype: pie\ntitle: 比率\nslices:\n  - label: A\n    value: 1\n```\n<!-- mark: rect node=a -->")).toHaveLength(1);
  });

  it("node-edge でない種類の一覧は paintDiagram の分岐と一致する", () => {
    const src = readFileSync(resolve(__dirname, "../src/engine/diagram-painter.ts"), "utf8");
    const body = src.slice(src.indexOf("export function paintDiagram("), src.indexOf("nodeEdgeLayout(spec, contentTop, options)"));
    const branches = [...body.matchAll(/if \(spec\.type === "(\w+)"\)/g)].map((m) => m[1]);
    expect(new Set(branches)).toEqual(new Set(SECOND_ENGINE_TYPES));
  });
});
