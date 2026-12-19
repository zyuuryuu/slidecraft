/**
 * scripts/spike-824/arrange-demo.ts — #824 spike: picture of body-arrange's modes (text + one figure in ONE
 * body region). Writes an HTML page of SVG panels; screenshot it with a headless Chrome.
 * Usage: npx tsx scripts/spike-824/arrange-demo.ts <out.html>
 */
import { writeFileSync } from "fs";
import { renderPaintToSvg } from "../../src/engine/svg-writer";
import { wrapToWidth } from "../../src/engine/draw-target";
import { arrangeBody, type ArrangeMode } from "../../src/engine/body-arrange";

const BOX = { x: 0.6, y: 1.7, w: 12.1, h: 5 };
const PT = 18;
const SHORT = ["売上は前年比 12% 増。", "主因は新規顧客の獲得と、既存顧客の単価上昇。"];
const LONG = Array.from({ length: 13 }, (_, i) => `論点${i + 1}：背景と課題、対応方針、期待効果、残るリスクを説明。`);
const lines = (paras: string[], w: number) => paras.flatMap((p) => wrapToWidth(p, w * 72, PT));
const hFor = (paras: string[]) => (w: number) => (lines(paras, w).length * PT * 1.25) / 72;

function panel(title: string, paras: string[], aspect: number, figLabel: string, mode: ArrangeMode): string {
  const a = arrangeBody({ box: BOX, textHeight: hFor(paras), aspect }, mode);
  const svg = renderPaintToSvg((t) => {
    t.shape("rect", { x: 0, y: 0, w: 13.333, h: 7.5 }, { fill: "FFFFFF", line: { color: "CBD5E1", width: 1 } });
    t.text([{ text: title, fontSize: 28, fontFace: "sans-serif", color: "0B5A8A", bold: true }], { x: 0.6, y: 0.5, w: 12, h: 0.8 }, { align: "left", valign: "top" });
    t.shape("rect", BOX, { fill: null, line: { color: "94A3B8", width: 1, dash: true } });
    t.text(lines(paras, a.text.w).map((text) => ({ text, fontSize: PT, fontFace: "sans-serif", color: "1E293B", bold: false })), a.text, { align: "left", valign: "top", lineHeight: 1.25 });
    t.shape("rounded_rect", a.drawn, { fill: "DBEAFE", line: { color: "2563EB", width: 1.5 }, rectRadius: 0.08 });
    t.text([{ text: figLabel, fontSize: 20, fontFace: "sans-serif", color: "1D4ED8", bold: true }], a.drawn, { align: "center", valign: "middle" });
  });
  const note = a.issues.length ? ` ⚠ ${a.issues.join(" / ")}` : "";
  return `<figure><div class="s">${svg}</div><figcaption>${mode}: ${title}${note}</figcaption></figure>`;
}

const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:12px;font:14px sans-serif;display:grid;grid-template-columns:repeat(3,400px);gap:12px;background:#fff}
figure{margin:0}.s{width:400px;height:225px}figcaption{padding:4px 0}</style>
${panel("短い本文＋横長の表", SHORT, 3, "表（横長）", "side")}
${panel("短い本文＋横長の表", SHORT, 3, "表（横長）", "stack")}
${panel("短い本文＋横長の表", SHORT, 3, "表（横長）", "fill")}
${panel("長い本文＋縦長の図", LONG, 0.8, "図（縦長）", "side")}
${panel("長い本文＋縦長の図", LONG, 0.8, "図（縦長）", "stack")}
${panel("長い本文＋縦長の図", LONG, 0.8, "図（縦長）", "fill")}`;
writeFileSync(process.argv[2] ?? "/tmp/arrange-demo.html", html);
