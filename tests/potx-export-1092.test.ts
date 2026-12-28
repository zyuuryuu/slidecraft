/**
 * potx-export-1092.test.ts — テンプレート形式（.potx）を元にしても、書き出すのは普通のプレゼンテーション（#1092）。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { loadTemplate } from "../src/engine/template-loader";
import { generatePptx } from "../src/engine/placeholder-filler";
import { parseMd } from "../src/engine/md-parser";
import { isTemplateFile, stripTemplateExt } from "../src/shared/template-file";

const PPTX = readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx"));
const CT = "[Content_Types].xml";
const PRESENTATION = "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml";
const TEMPLATE = "application/vnd.openxmlformats-officedocument.presentationml.template.main+xml";
const deck = parseMd("# 表紙\n\n---\n\n# 本文\n\n- 項目");
const contentTypes = async (bytes: Uint8Array) => (await JSZip.loadAsync(bytes)).file(CT)!.async("string");

describe("#1092 .potx", () => {
  it("書き出した .pptx の本体の種類は presentation。.pptx を元にしたときの内容と一字も違わない", async () => {
    const zip = await JSZip.loadAsync(PPTX);
    const ct = await zip.file(CT)!.async("string");
    expect(ct).toContain(PRESENTATION);
    zip.file(CT, ct.replace(PRESENTATION, TEMPLATE));
    const potx = await zip.generateAsync({ type: "uint8array" });
    expect(await contentTypes(potx)).toContain(TEMPLATE);

    const fromPotx = await contentTypes(await generatePptx(deck, await loadTemplate(potx)));
    expect(fromPotx).not.toContain("template.main");
    expect(fromPotx).toBe(await contentTypes(await generatePptx(deck, await loadTemplate(PPTX))));
  });

  it("テンプレートとして受け取る拡張子は .pptx と .potx。名前からはどちらも外す", () => {
    expect(["a.pptx", "a.POTX", "a.scft", "a.ppt", "potx"].map(isTemplateFile)).toEqual([true, true, false, false, false]);
    expect(["わが社の型.potx", "型.PPTX", "v1.2"].map(stripTemplateExt)).toEqual(["わが社の型", "型", "v1.2"]);
  });
});
