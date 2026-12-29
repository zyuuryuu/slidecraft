// @vitest-environment jsdom
/**
 * export-broken-figure-1093.test.tsx — #1093: one figure that is not valid stopped the PPTX with an English sentence
 * and no slide number, and the PDF was written without the figure and without a word.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import i18n from "../src/i18n";
import * as S from "../src/mcp/session";
import { run } from "../src/mcp/tool-result";
import { parseMd } from "../src/engine/md-parser";
import { parseDiagramYamlResult } from "../src/engine/diagram-node-shrink";
import { validateDiagramSource } from "../src/engine/mermaid-to-diagram";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";

const saved = vi.hoisted(() => ({ names: [] as string[] }));
vi.mock("../src/ipc/commands", async (orig) => ({ ...(await orig<object>()), saveBinaryFile: async (_b: Uint8Array, name: string) => { saved.names.push(name); return true; } }));
vi.mock("../src/components/deck-export", () => ({ renderDeckToPptxBytes: async () => new Uint8Array([1]) }));
vi.mock("../src/components/deck-html-export", () => ({ renderDeckToHtml: async () => "<html></html>" }));
vi.mock("../src/ipc/print-pdf", () => ({ printHtmlAsPdf: async () => ({ kind: "file", bytes: new Uint8Array([1]) }), printHtmlAsPngZip: async () => ({ kind: "noBrowser" }) }));
import { useDeckIO } from "../src/components/useDeckIO";

const TEMPLATE = readFileSync(resolve(__dirname, "../public/templates/slide/エグゼクティブ_Executive_TemplateOnly.pptx"));
const chart = (values: string) => `\`\`\`diagram\ntype: xychart\nnodes: []\nxychart:\n  categories: [4月, 5月]\n  series:\n    - {kind: bar, name: 売上, values: [${values}]}\n\`\`\``;
const BAD = chart('"1,200", "1,350"');
const deckMd = (figure: string) => `# 表紙\n\n---\n\n# 本文\n\n- a\n\n---\n\n# 売上\n\n${figure}`;
const open = async (md: string) => {
  const s = S.createSession(null);
  await S.newProject(s, TEMPLATE, md);
  return s;
};

describe("#1093 the reason is in Japanese and says what to write", () => {
  it.each([
    ['type: xychart\nnodes: []\nxychart: {series: [{kind: bar, values: ["1,200"]}]}', "「1,200」は 1200 と書きます"],
    ['type: xychart\nnodes: []\nxychart: {series: [{kind: bar, values: ["12"]}]}', "引用符で囲まず、12 と書きます"],
    ["type: xychart\nnodes: []\nxychart: {series: [{kind: bar, values: [多い]}]}", "数値で書きます（今は「多い」）"],
    ["type: flow\nnodes: []", "「flow」は使えません。使えるもの: flowchart"],
    ["type: pie", "nodes: 並び（[ ] か行頭の -）が必要ですが、書かれていません"],
    ["type: pie\nnodes: [\n", "YAML の書き方が正しくありません（図の "],
  ])("%j", (yaml, text) => {
    const r = parseDiagramYamlResult(yaml);
    expect(r.ok ? "" : r.error).toContain(text);
  });
});

it("#1093 the figure's own editor gives the same reason as the export", () => {
  const yaml = 'type: xychart\nnodes: []\nxychart: {series: [{kind: bar, values: ["1,200"]}]}';
  const r = parseDiagramYamlResult(yaml);
  expect(validateDiagramSource(yaml, "yaml")).toBe(r.ok ? "" : r.error);
});

describe("#1093 MCP", () => {
  it("export_pptx names the slide, as a modeled refusal", async () => {
    const s = await open(deckMd(BAD));
    const reply = await run(() => S.exportPptxBytes(s));
    expect(reply.isError).toBeUndefined();
    const body = JSON.parse((reply.content[0] as { text: string }).text);
    expect(body).toMatchObject({ ok: false, code: "diagram-invalid", slideIndex: 2, diagramErrors: [{ slideIndex: 2 }] });
    expect(body.error).toContain("スライド 3 の図が正しくないため");
    expect(body.error).toContain("1200 と書きます");
  });

  it("finds a second figure of a slide too", async () => {
    const s = await open(deckMd(`${chart("1, 2")}\n\n${BAD}`));
    expect(S.validate(s).diagramErrors.map((e) => e.slideIndex)).toEqual([2]);
    await expect(S.exportPptxBytes(s)).rejects.toThrow("スライド 3");
  });

  it("PDF / PNG results name the figure that is missing, and nothing when all are drawn", async () => {
    expect(S.missingFigures(S.getDeck(await open(deckMd(BAD)))).diagramErrors).toMatchObject([{ slideIndex: 2 }]);
    expect(S.missingFigures(S.getDeck(await open(deckMd(chart("1, 2")))))).toEqual({});
  });
});

describe("#1093 the app", () => {
  let tpl: TemplateData;
  beforeEach(async () => {
    saved.names = [];
    tpl = await loadTemplate(TEMPLATE);
    await i18n.changeLanguage("ja");
  });
  async function io(md: string) {
    const notify = vi.fn();
    const setParseError = vi.fn();
    let api!: ReturnType<typeof useDeckIO>;
    const deck = parseMd(md);
    const none = () => {};
    function Probe() {
      api = useDeckIO({ mdText: md, deck, templateData: tpl, catalog: undefined, parseMdText: none, setMdText: none, setParseError, notify, templateName: "", filePath: "売上報告.scft", setFilePath: none, onSaved: none, openDoc: () => "" });
      return null;
    }
    const host = document.createElement("div");
    await act(async () => createRoot(host).render(<Probe />));
    return { notify, setParseError, call: (f: (a: typeof api) => unknown) => act(async () => { await f(api); }) };
  }

  it("stops the PPTX, says why and goes to the slide, with the preview still there", async () => {
    const { notify, setParseError, call } = await io(deckMd(BAD));
    await call((a) => a.handleGenerate());
    expect(saved.names).toEqual([]);
    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/スライド 3 の図に誤りがあるため、PPTX を書き出せません[^]*1200 と書きます/), 2);
    expect(setParseError).not.toHaveBeenCalled();
  });

  it("writes the PDF and says which figure is not in it", async () => {
    const { notify, call } = await io(deckMd(BAD));
    await call((a) => a.handleExportPdf());
    expect(saved.names).toEqual(["売上報告.pdf"]);
    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("スライド 3 の図は、誤りがあるため含まれていません"), 2);
  });

  it("a deck without a broken figure is saved under its own name, without a word", async () => {
    const { notify, call } = await io(deckMd(chart("1, 2")));
    await call((a) => a.handleGenerate());
    await call((a) => a.handleExportPdf());
    expect(saved.names).toEqual(["売上報告.pptx", "売上報告.pdf"]);
    expect(notify).not.toHaveBeenCalled();
  });
});
