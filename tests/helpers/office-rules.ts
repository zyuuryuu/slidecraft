/**
 * office-rules.ts — 書き出した PPTX の中の「PowerPoint が無視する・LibreOffice と読み方が違う」書き方を探す検査。
 *
 * プレビューも LibreOffice もこれらを正しく描いてしまうので、見た目の確認では気づけない。規則を足すときは、
 * 根拠の節番号（[MS-OI29500] = Office の実装メモ）を書き、office-rules.test.ts に「違反を見つける」例も足す。
 */
import JSZip from "jszip";

type Parts = Map<string, string>;
const all = (xml: string, re: RegExp) => [...xml.matchAll(re)].map((m) => m[0]);
const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
const relsOf = (parts: Parts, path: string) => parts.get(path.replace(/([^/]+)$/, "_rels/$1.rels")) ?? "";
const target = (rels: string, id: string) => all(rels, /<Relationship\b[^>]*>/g).find((r) => attr(r, "Id") === id)?.match(/Target="([^"]*)"/)?.[1];

/** 枠（プレースホルダ）の外の文字は書体・色・大きさを受け継がない。自分で言わないと、既定の書体と 18pt になる。 */
function freeRuns(xml: string): string[] {
  const free = [...all(xml, /<p:sp>[\s\S]*?<\/p:sp>/g).filter((sp) => !/<p:ph\b/.test(sp)), ...all(xml, /<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g)];
  return free.flatMap((s) => all(s, /<a:r>[\s\S]*?<\/a:r>/g)).filter((r) => !/<a:t>\s*<\/a:t>/.test(r)).flatMap((r) => {
    const pr = /<a:rPr\b[^>]*(?:\/>|>[\s\S]*?<\/a:rPr>)/.exec(r)?.[0] ?? "";
    const lacks = [["大きさ", /^<a:rPr\b[^>]*\bsz="/], ["色", /<a:solidFill>/], ["欧文の書体", /<a:latin /], ["日本語の書体", /<a:ea /]].filter(([, re]) => !(re as RegExp).test(pr)).map(([n]) => n);
    return lacks.length ? [`枠の外の文字に${lacks.join("・")}が無い: ${/<a:t>([^<]*)/.exec(r)?.[1]}`] : [];
  });
}

/** 2.1.1424 / 2.1.1426 / 2.1.1427: 列の数・行の高さ・内側の罫線（Office は左右・上下の一方しか読まない）。 */
function table(xml: string): string[] {
  const bad: string[] = [];
  const cols = all(xml, /<a:gridCol\b/g).length;
  const rows = all(xml, /<a:tr\b[\s\S]*?<\/a:tr>/g).map((tr) => ({ h: Number(attr(tr, "h")), cells: all(tr, /<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g) }));
  const line = (tc: string | undefined, side: string) => tc && new RegExp(`<a:${side}\\b([^>]*)>([\\s\\S]*?)</a:${side}>`).exec(tc)?.slice(1).join("|");
  rows.forEach(({ h, cells }, r) => {
    if (cells.length !== cols) bad.push(`表の ${r + 1} 行目のセルが ${cells.length} 個（列は ${cols}）`);
    cells.forEach((tc, c) => {
      const pr = /<a:tcPr\b[^>]*>/.exec(tc)?.[0] ?? "";
      if (h <= Number(attr(pr, "marT") ?? 45720) + Number(attr(pr, "marB") ?? 45720) + 25400) bad.push(`表の ${r + 1} 行目が余白より低い`);
      if (c && line(tc, "lnL") !== line(cells[c - 1], "lnR")) bad.push(`表の内側の縦線が左右で違う (${r + 1}, ${c + 1})`);
      if (r && line(tc, "lnT") !== line(rows[r - 1].cells[c], "lnB")) bad.push(`表の内側の横線が上下で違う (${r + 1}, ${c + 1})`);
    });
  });
  return bad;
}

/** 2.1.1456: ラベルの位置は、グラフの種類ごとに使える値が決まっている。 */
const POSITIONS: Record<string, string[]> = {
  pie: ["bestFit", "outEnd", "inEnd", "ctr"], bar: ["inBase", "inEnd", "outEnd", "ctr"], stacked: ["inBase", "inEnd", "ctr"],
  line: ["l", "r", "t", "b", "ctr"], scatter: ["l", "r", "t", "b", "ctr"], bubble: ["l", "r", "t", "b", "ctr"],
};

export function chartViolations(xml: string): string[] {
  const bad: string[] = [];
  for (const g of all(xml, /<c:(\w+)Chart>[\s\S]*?<\/c:\1Chart>/g)) {
    const kind = /<c:(\w+)Chart>/.exec(g)![1];
    const outside = g.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, "");
    if (/<c:dLbls>(?:(?!<\/c:dLbls>)[\s\S])*<c:(?:numFmt|txPr|spPr|dLbl|showLeaderLines)\b/.test(outside)) bad.push(`${kind}: 種類の直下の dLbls に、Office が認めない項目がある（2.1.1457）`);
    if (!["pie", "doughnut"].includes(kind) && /<c:showLeaderLines\b/.test(g)) bad.push(`${kind}: showLeaderLines は円とドーナツだけ（2.1.1549）`);
    const allowed = POSITIONS[kind === "bar" && /<c:grouping val="(?:s|percentS)tacked"/.test(g) ? "stacked" : kind] ?? [];
    for (const p of new Set(all(g, /<c:dLblPos val="\w+"/g))) if (!allowed.includes(attr(p, "val")!)) bad.push(`${kind}: ラベルの位置 ${attr(p, "val")} は使えない（2.1.1456）`);
    if (kind === "pie" || kind === "doughnut") {
      for (const l of all(g.replace(/<c:dLbl>(?:(?!<\/c:dLbl>)[\s\S])*<c:tx>[\s\S]*?<\/c:dLbl>/g, ""), /<c:numFmt formatCode="[^"]*"/g)) {
        if (/<c:showPercent val="1"/.test(g) && /<c:showVal val="1"/.test(g) && /formatCode="0%"/.test(l) && !/<c:rich>/.test(g)) bad.push(`${kind}: 値と割合を両方出すラベルの書式が、割合だけのもの`);
      }
    }
  }
  // 実物の PowerPoint 2021 で確認: 条件つきの空の書式に負の数が当たると、符号の「-」だけが残る
  for (const ax of all(xml, /<c:valAx>[\s\S]*?<\/c:valAx>/g)) {
    if (Number(attr(/<c:min\b[^>]*>/.exec(ax)?.[0] ?? "", "val") ?? 0) < 0 && /<c:numFmt formatCode="\[(?:&lt;|&gt;|<|>)/.test(ax)) bad.push("負の数まである軸の目盛りを、条件つきの書式で隠している（「-」が残る）");
  }
  if (all(xml, /<a:latin [^>]*>(?!\s*<a:ea )/g).length) bad.push("グラフの文字に日本語の書体が無い");
  if (!/<c:roundedCorners val="0"\/>/.test(xml)) bad.push("roundedCorners=0 が無い（省略・1 は角丸の枠）");
  const beforePlot = xml.slice(0, xml.indexOf("<c:plotArea>"));
  if (!/<c:title>/.test(beforePlot) && !/<c:autoTitleDeleted val="1"\/>/.test(beforePlot)) bad.push("題名の無いグラフに autoTitleDeleted=1 が無い（系列名が題名になる・2.1.1561）");
  return bad;
}

export function slideViolations(xml: string, layoutXml: string): string[] {
  const bad = [...freeRuns(xml), ...all(xml, /<a:tbl>[\s\S]*?<\/a:tbl>/g).flatMap(table)];
  const phs = (x: string) => all(x, /<p:ph\b[^>]*>/g).map((p) => `${attr(p, "type") ?? "obj"}#${attr(p, "idx") ?? 0}`);
  const mine = phs(xml);
  for (const p of mine) if (!phs(layoutXml).includes(p)) bad.push(`レイアウトに無い枠 ${p}（体裁を受け継がない・2.1.1127）`);
  if (new Set(mine).size !== mine.length) bad.push("同じ枠が 2 つある");
  const ids = all(xml, /<p:cNvPr\b[^>]*>/g).map((c) => attr(c, "id"));
  if (new Set(ids).size !== ids.length) bad.push("図形の番号が重なっている");
  return bad;
}

/** どのパートにも掛かる規則。 */
export function textViolations(xml: string): string[] {
  const bad: string[] = [];
  if (all(xml, /<a:p>[\s\S]*?<\/a:p>/g).some((p) => /<\/a:r>[\s\S]*<a:pPr\b|<a:br\/><a:pPr\b/.test(p))) bad.push("段落の途中に pPr がある（CT_TextParagraph は先頭に 1 つだけ。修復を求められる）");
  if (/<a:defPPr\b/.test(xml)) bad.push("defPPr は Office が読まない（2.1.1383）");
  for (const h of all(xml, /<a:hlinkClick\b[^>]*?(?:\/>|>[\s\S]*?<\/a:hlinkClick>)/g)) if (!/hlinkClr\b[^>]*val="tx"/.test(h)) bad.push("リンクがテーマのリンク色になる（hlinkClr が無い）");
  if (/<a:(?:ea|cs) [^>]*charset="-?(?:122|120|134|136)"/.test(xml)) bad.push("日本語の書体に中国語の文字セットが付いている（2.1.1397）");
  return bad;
}

export function notesMasterViolations(xml: string): string[] {
  const bad: string[] = [];
  if (!/<p:ph type="sldImg"/.test(xml)) bad.push("ノートのマスターにスライドの絵の枠が無い");
  for (let n = 1; n <= 9; n++) if (!new RegExp(`<a:lvl${n}pPr\\b[^>]*><a:defRPr\\b[^>]*\\bsz="`).test(xml)) bad.push(`ノートの ${n} 段目に大きさが無い（18pt になる・2.1.1388）`);
  return bad;
}

/** ZIP の中の空のフォルダの項目（Office が作るファイルには無い・#1199）。 */
export async function folderEntries(bytes: Uint8Array): Promise<string[]> {
  return Object.values((await JSZip.loadAsync(bytes)).files).filter((f) => f.dir).map((f) => f.name);
}

/** 書き出した PPTX 全体 → 違反の一覧（パート名つき）。 */
export async function officeViolations(bytes: Uint8Array): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const parts: Parts = new Map();
  for (const p of Object.keys(zip.files)) if (/\.(?:xml|rels)$/.test(p)) parts.set(p, await zip.file(p)!.async("string"));
  const out = (await folderEntries(bytes)).map((f) => `${f}: 空のフォルダの項目がある（#1199）`);
  for (const [path, xml] of parts) {
    if (path.endsWith(".rels")) continue;
    const found = textViolations(xml);
    if (/^ppt\/slides\//.test(path)) {
      const layout = /slideLayouts\/[^"]+/.exec(relsOf(parts, path))?.[0];
      found.push(...slideViolations(xml, parts.get(`ppt/${layout}`) ?? ""));
      for (const blip of all(xml, /<a:blip\b[^>]*>/g)) {
        const file = target(relsOf(parts, path), attr(blip, "r:embed") ?? "") ?? "（無し）";
        if (!/\.(?:png|jpe?g|gif|bmp|webp)$/.test(file)) found.push(`r:embed の画像 ${file} を PowerPoint が表示できない`);
      }
    }
    if (/^ppt\/charts\/chart/.test(path)) found.push(...chartViolations(xml));
    if (/^ppt\/notesMasters\//.test(path)) found.push(...notesMasterViolations(xml));
    if (/^ppt\/notesSlides\//.test(path) && !/<p:ph type="sldImg"/.test(xml)) found.push("ノートにスライドの絵が無い");
    out.push(...[...new Set(found)].map((f) => `${path}: ${f}`));
  }
  return out;
}
