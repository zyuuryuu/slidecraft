/**
 * lststyle-level1.ts — 枠の体裁を、PowerPoint が読む形で書く／直す。純粋（R2）。
 *
 * `<a:lstStyle>` の `<a:defPPr>` は、Office が段落の体裁に使わない（[MS-OI29500] 2.1.1383「Office ignores this
 * element」）。LibreOffice とこのアプリのプレビューは読むので、違いに気づけない。0.6.0 までの内蔵テンプレートは枠の
 * 大きさ・色・太字・揃えを defPPr だけに書いていた。書く側（template-writer）は直したが、.scft や手元に保存した
 * テンプレートには残っているので、SlideCraft が作ったテンプレートは開くときに同じ形へ直す（loader）。社外のテンプレートは、
 * PowerPoint での見た目を変えないために触らない。
 *
 * 題名の枠も同じ扱い: 0.6.0 までは `type="body"` で、PowerPoint には「タイトルなし」と見えた（アウトライン・読み上げ・
 * 目次に題名が出ない）。今は `type="title"`。開くときに型を直し、継承元が titleStyle に変わる分の体裁を枠に書く。
 */
import { DEFAULT_EA_FONT } from "./font-stack";
import { boldFace } from "./real-bold";
import { escXml } from "./md-to-ooxml";

/** 見出し／本文の書体。日本語の書体も書く: `<a:ea>` がどの段にも無いと、日本語の文字の書体は開くソフト任せになる
 *  （見出しだけ明朝のテンプレートで、見出しの日本語がゴシックになり得る）。 */
export function typefaceXml(fonts: { major: string; minor: string; majorEa?: string; minorEa?: string }, role: "major" | "minor", bold = false): string {
  const face = (name: string) => escXml(bold ? boldFace(name) : name); // real-bold
  return `<a:latin typeface="${face(fonts[role])}"/><a:ea typeface="${face(fonts[`${role}Ea`] ?? DEFAULT_EA_FONT)}"/>`;
}

/** lvl2〜5 に、lvl1 と同じ揃え・太字・色・書体を足す。段は互いに継承しないので、書かないと入れ子の行だけマスターの色に
 *  戻る。`nested` は段ごとの行間や大きさだけを書いた lvlNpPr の並び（何も変えない枠では空）。足すものが無ければそのまま。 */
export function styledNestedLevels(pPrAttrs: string, rPrAttrs: string, rPrChildren: string, nested: string): string {
  const bold = /\sb="[01]"/.exec(rPrAttrs)?.[0] ?? "";
  if (!pPrAttrs && !rPrChildren && !bold) return nested;
  return [2, 3, 4, 5].map((n) => {
    const own = new RegExp(`<a:lvl${n}pPr>([\\s\\S]*?)</a:lvl${n}pPr>`).exec(nested)?.[1] ?? "";
    const sz = /<a:defRPr( sz="\d+")\/>/.exec(own);
    const rPr = `<a:defRPr${sz?.[1] ?? ""}${bold}${rPrChildren ? `>${rPrChildren}</a:defRPr>` : "/>"}`;
    return `<a:lvl${n}pPr${pPrAttrs}>${sz ? own.replace(sz[0], () => rPr) : own + rPr}</a:lvl${n}pPr>`;
  }).join("");
}

/** 枠の lstStyle（行間を持たない枠。行間を持つ本文の枠は template-spacing）。 */
export function level1LstStyle(pPrAttrs: string, rPrAttrs: string, rPrChildren: string, nested: string): string {
  return `<a:lstStyle><a:lvl1pPr${pPrAttrs}><a:defRPr${rPrAttrs}>${rPrChildren}</a:defRPr></a:lvl1pPr>${styledNestedLevels(pPrAttrs, rPrAttrs, rPrChildren, nested)}</a:lstStyle>`;
}

const LEGACY = /<a:lstStyle><a:defPPr([^>]*)><a:defRPr([^>]*)>((?:(?!<\/a:defRPr>)[\s\S])*)<\/a:defRPr><\/a:defPPr>((?:(?!<\/a:lstStyle>|<a:lvl1pPr)[\s\S])*)<\/a:lstStyle>/g;

/** 0.6.0 までの template-writer が書いた lstStyle を、今の形に直したレイアウトの XML。直すものが無ければ同じ文字列。 */
export function repairDefPPr(xml: string): string {
  return xml.replace(LEGACY, (_m, pPr: string, rPr: string, children: string, nested: string) => level1LstStyle(pPr, rPr, children, nested));
}

/** 本文の型になっている題名の枠（idx 15）を title にする。`bodyStyle` はマスターの本文の体裁（これまでの継承元）。 */
function repairTitleType(xml: string, bodyStyle: string): string {
  const attr = (r: string, name: string) => new RegExp(`<a:defRPr\\b[^>]*?( ${name}="\\w+")`).exec(r)?.[1];
  const child = (r: string, re: RegExp) => re.exec(r)?.[0] ?? "";
  const base = /<a:lvl1pPr\b[\s\S]*?<\/a:lvl1pPr>/.exec(bodyStyle)?.[0] ?? "";
  return xml.replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?<p:ph type="body" idx="15"\/>[\s\S]*?<\/p:sp>/g, (sp) => {
    const own = /<a:lvl1pPr\b[\s\S]*?<\/a:lvl1pPr>/.exec(sp)?.[0] ?? "";
    const rPr = (attr(own, "sz") ?? attr(base, "sz") ?? "") + (attr(own, "b") ?? attr(base, "b") ?? ' b="0"');
    const parts = [/<a:solidFill>[\s\S]*?<\/a:solidFill>/, /<a:latin\b[^>]*\/>/].map((re) => child(own, re) || child(base, re)).join("");
    const algn = / algn="\w+"/.exec(own.slice(0, own.indexOf(">")))?.[0] ?? "";
    return sp.replace('<p:ph type="body" idx="15"/>', '<p:ph type="title" idx="15"/>')
      .replace(/<a:lstStyle\/>|<a:lstStyle>[\s\S]*?<\/a:lstStyle>/, () => `<a:lstStyle><a:lvl1pPr${algn}><a:defRPr${rPr}>${parts}</a:defRPr></a:lvl1pPr></a:lstStyle>`);
  });
}

/** SlideCraft が作ったレイアウト 1 つを、PowerPoint が読む形に直す。今の形なら同じ文字列。 */
export function repairOwnLayout(xml: string, bodyStyle: string): string {
  return repairTitleType(repairDefPPr(xml), bodyStyle);
}
