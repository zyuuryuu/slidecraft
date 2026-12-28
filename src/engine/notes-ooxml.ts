/**
 * notes-ooxml.ts — スピーカーノートの OOXML パート生成（#150 / ADR-0032 D1）。
 *
 * PPTX 主経路（placeholder-filler generatePptx）は自前 OOXML 組み立てなので、notesSlide /
 * notesMaster もここで文字列として生成する。呼び出し規約（ADR-0032 の構造担保）:
 * notes が空のスライドにはどのパートも生成しない — 「作らない」ことがノート無しデッキの
 * 出力不変の担保になる。Pure logic（R2）。
 */

import type { Paragraph } from "./slide-schema";
import { BODY_FONT_XML, paragraphToOoxml, type LinkResolver } from "./md-to-ooxml";

const NS =
  `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"` +
  ` xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"` +
  ` xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"`;

const REL_NS = `xmlns="http://schemas.openxmlformats.org/package/2006/relationships"`;
const REL_T = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

export const NOTES_SLIDE_CT =
  "application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml";
export const NOTES_MASTER_CT =
  "application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml";

const EMU_PER_PT = 12700;
const LEVEL_PT = 36; // 入れ子 1 段の字下げ（PowerPoint の既定のノートと同じ 457200 EMU）
const HANG_PT = 18;

/** ノートの段落。箇条書きの記号と字下げはここで書く: ノートのマスターの既定（notesStyle）には記号が無く、PowerPoint の
 *  新規ファイルもそうなっているので、受け継ぎに任せると「- 」の行が普通の行と見分けられない。 */
function noteParagraph(p: Paragraph, link?: LinkResolver): string {
  const xml = paragraphToOoxml(p, link);
  if (!p.bullet) return xml;
  const lvl = p.level ? ` lvl="${p.level}"` : "";
  const mark = p.ordered ? `<a:buFontTx/><a:buAutoNum type="arabicPeriod"/>` : `<a:buFont typeface="Arial"/><a:buChar char="•"/>`;
  const pPr = `<a:pPr marL="${((p.level ?? 0) * LEVEL_PT + HANG_PT) * EMU_PER_PT}" indent="${-HANG_PT * EMU_PER_PT}"${lvl}>${mark}</a:pPr>`;
  return xml.replace(/^<a:p>(?:<a:pPr\b[^>]*\/>|<a:pPr\b[\s\S]*?<\/a:pPr>)?/, `<a:p>${pPr}`);
}

/** スライドの縮小画像の枠。これが無いとノートのページと「ノート」印刷にスライドの絵が出ない。 */
const slideImageSp = (id: number, spPr: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Slide Image Placeholder ${id - 1}"/>` +
  `<p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr>` +
  `<p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr>${spPr}</p:sp>`;

/** notesSlideN.xml — スライドの縮小画像（sldImg）とノート本文（body placeholder idx=1）。
 *  `link`: ノート内リンク（#393）の rId 解決（hyperlink-rels — rId は NOTES_FIRST_LINK_RID から）。 */
export function notesSlideXml(notes: Paragraph[], link?: LinkResolver): string {
  return (
    `<?xml version='1.0' encoding='UTF-8' standalone='yes'?>` +
    `<p:notes ${NS}>` +
    `<p:cSld><p:spTree>` +
    `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr/>` +
    slideImageSp(2, "<p:spPr/>") +
    `<p:sp>` +
    `<p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/>` +
    `<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>` +
    `<p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>` +
    `<p:spPr/>` +
    `<p:txBody><a:bodyPr/><a:lstStyle/>${notes.map((p) => noteParagraph(p, link)).join("")}</p:txBody>` +
    `</p:sp>` +
    `</p:spTree></p:cSld>` +
    `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>` +
    `</p:notes>`
  );
}

/** notesSlide rels の固定枠（rId1 notesMaster・rId2 親スライド）の次＝ノート内ハイパーリンクの先頭 rId。 */
export const NOTES_FIRST_LINK_RID = 3;

/** notesSlideN.xml.rels — notesMaster と親スライドの両方を参照（PowerPoint 実出力と同型）。
 *  `linkRels`: ノート内リンクの External hyperlink rels（無ければ空＝出力不変）。 */
export function notesSlideRels(slideNum: number, notesMasterNum: number, linkRels = ""): string {
  return (
    `<?xml version='1.0' encoding='UTF-8' standalone='yes'?>` +
    `<Relationships ${REL_NS}>` +
    `<Relationship Id="rId1" Type="${REL_T}/notesMaster"` +
    ` Target="../notesMasters/notesMaster${notesMasterNum}.xml"/>` +
    `<Relationship Id="rId2" Type="${REL_T}/slide"` +
    ` Target="../slides/slide${slideNum}.xml"/>` +
    linkRels +
    `</Relationships>`
  );
}

/** presentation.xml のスライドの縦横比（幅 ÷ 高さ）。読めなければ 16:9。 */
export function slideAspect(presentationXml: string): number {
  const size = presentationXml.match(/<p:sldSz\b[^>]*>/)?.[0] ?? "";
  const n = (name: string) => Number(size.match(new RegExp(`\\b${name}="(\\d+)"`))?.[1]);
  return n("cx") / n("cy") || 16 / 9;
}

// ノートのページ（6858000 × 9144000 EMU）での位置。PowerPoint の新規ファイルと同じ。
const PAGE_W = 6858000;
const IMAGE = { y: 1143000, w: 5486400, h: 3086100 };
const BODY = { x: 685800, y: 4400550, w: 5486400, h: 3600450 };
const spPr = (x: number, y: number, w: number, h: number, line = "") =>
  `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${line}</p:spPr>`;

/** 段は同じ段からしか受け継がない（[MS-OI29500] 2.1.1388）ので、9 段すべてに大きさを書く。書かない段は 18pt になる。
 *  紙は白・文字は黒に固定する: 暗い色のテンプレートは文字の色（tx1）が明るく、ノートを刷ると読めない。 */
const NOTES_STYLE = Array.from({ length: 9 }, (_, i) =>
  `<a:lvl${i + 1}pPr marL="${i * LEVEL_PT * EMU_PER_PT}" algn="l"><a:defRPr sz="1200"><a:solidFill><a:srgbClr val="000000"/></a:solidFill>${BODY_FONT_XML}</a:defRPr></a:lvl${i + 1}pPr>`).join("");

/** notesMaster1.xml — ノートページのマスター（スライドの縮小画像・本文・notesStyle）。画像の枠はスライドの縦横比に合わせる。 */
export function notesMasterXml(aspect = 16 / 9): string {
  const w = Math.min(IMAGE.w, Math.round(IMAGE.h * aspect));
  const h = Math.round(w / aspect);
  return (
    `<?xml version='1.0' encoding='UTF-8' standalone='yes'?>` +
    `<p:notesMaster ${NS}>` +
    `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>` +
    `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr/>` +
    slideImageSp(2, spPr(Math.round((PAGE_W - w) / 2), IMAGE.y, w, h, `<a:noFill/><a:ln w="12700"><a:solidFill><a:srgbClr val="7F7F7F"/></a:solidFill></a:ln>`)) +
    `<p:sp>` +
    `<p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/>` +
    `<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>` +
    `<p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>` +
    spPr(BODY.x, BODY.y, BODY.w, BODY.h) +
    `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr/></a:p></p:txBody>` +
    `</p:sp>` +
    `</p:spTree></p:cSld>` +
    `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2"` +
    ` accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink"` +
    ` folHlink="folHlink"/>` +
    `<p:notesStyle>${NOTES_STYLE}</p:notesStyle>` +
    `</p:notesMaster>`
  );
}

/** notesMaster1.xml.rels — テーマ参照のみ（`themeTarget` 例: "../theme/theme2.xml"）。 */
export function notesMasterRels(themeTarget: string): string {
  return (
    `<?xml version='1.0' encoding='UTF-8' standalone='yes'?>` +
    `<Relationships ${REL_NS}>` +
    `<Relationship Id="rId1" Type="${REL_T}/theme" Target="${themeTarget}"/>` +
    `</Relationships>`
  );
}
