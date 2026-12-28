/**
 * layout-name.ts — レイアウト名の読み方（#1047）。Pure（R2）。
 *
 * slideLayout の XML では、名前の中の改行や `&` は `&#xA;`・`&amp;` と書かれる。アプリの中では元の文字で持ち、
 * 名前は `<!-- slide: 名前 -->` で 1 行に書くので、改行とタブは空白 1 つにする。
 * 前の版が `&#xA;` のまま書いた原稿・.scft の固定（pin）も同じ関数で読む＝同じレイアウトに当たる。
 * XML へ書き戻すときのエスケープは書く側（layout-augment の escAttr・template-writer の escXml）。
 */
const NAMED: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** 文字参照の番号 → 文字。XML に書けない番号は undefined（元の表記のまま残す）。 */
function charOf(ref: string): string | undefined {
  const n = /^#x/i.test(ref) ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
  const valid = n === 9 || n === 10 || n === 13 || (n >= 0x20 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff));
  return valid ? String.fromCodePoint(n) : undefined;
}

/** XML の属性値（または前の版が書いた pin）→ レイアウト名。実体参照も改行も無い名前はそのまま返す。 */
export function readLayoutName(raw: string): string {
  const decoded = raw.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, ref: string) => (ref[0] === "#" ? charOf(ref) : NAMED[ref]) ?? m);
  return /[\r\n\t]/.test(decoded) ? decoded.replace(/\s*[\r\n\t]\s*/g, " ").trim() : decoded;
}
