/**
 * real-bold.ts — 太字を、太字の字形を持つ書体で書く（純粋ロジック R2）。
 *
 * 游ゴシック Medium は太さ 1 つだけの書体で、Windows の太字（游ゴシック Bold）は「游ゴシック」という名前の側に付いている
 * （https://learn.microsoft.com/typography/font-list/yu-gothic）。Medium のまま太字にすると、開くソフトが字形を横へ
 * ずらして太く見せるので、縦線だけが太く、横線は細いままになる。太字の文字だけ「游ゴシック」と書けば、本物の太字が出る。
 * 本文の太さ（Medium）は変えない。
 */
const FACES: Readonly<Record<string, string>> = { "Yu Gothic Medium": "Yu Gothic", "游ゴシック Medium": "游ゴシック" };

/** 太字で描くときの書体の名前。太字の字形を自分で持つ書体は、そのまま。 */
export const boldFace = (name: string): string => FACES[name] ?? name;

/** 游ゴシック・游明朝の「−」（U+2212）は、数字より細い線を全角の幅の中央に置いた字形で、「−75%」が欠けて見える。数字の前の
 *  「−」だけを、数字と同じ太さと幅の字形を持ち、線の形も合う書体（ゴシックには Arial、明朝には Cambria）で書く。 */
const SIGN_FACES: ReadonlyArray<[RegExp, string]> = [[/^(Yu Gothic|游ゴシック)/, "Arial"], [/^(Yu Mincho|游明朝)/, "Cambria"]];
export const signFace = (latin: string): string | undefined => SIGN_FACES.find(([re]) => re.test(latin))?.[1];
/** 数字の前の「−」と、それ以外に分ける。 */
export const signParts = (text: string): string[] => text.split(/(−(?=\d))/).filter((t) => t !== "");
export const SIGN = "−";

const THEME_REF = /^\+mn-(lt|ea)$/;

/**
 * XML の太字の文字（`b="1"` の rPr・defRPr・endParaRPr）の書体を boldFace に替える。`body` = テーマの本文の書体で、
 * 参照（`+mn-lt`・`+mn-ea`）で書かれた太字は、替える必要があるときだけ名前に直す。
 */
export function withRealBold(xml: string, body?: { latin: string; ea: string }): string {
  return xml.replace(/<a:(rPr|defRPr|endParaRPr)\b(?=[^>]*\sb="1")[^>]*[^/]>[\s\S]*?<\/a:\1>/g, (run) =>
    run.replace(/(<a:(?:latin|ea|cs) typeface=")([^"]*)"/g, (all, head: string, name: string) => {
      const ref = THEME_REF.exec(name)?.[1];
      const real = ref ? (ref === "lt" ? body?.latin : body?.ea) ?? name : name;
      const bold = boldFace(real);
      return bold === real ? all : `${head}${bold}"`;
    }));
}

/** 表のセルの数字の前の「−」を signFace の書体で書く。文字の色・大きさ・太字は、もとの数字のまま。 */
export function withTableSigns(xml: string, latin: string): string {
  const sign = signFace(latin);
  if (!sign || !xml.includes("<a:tbl>")) return xml;
  return xml.replace(/<a:tbl>[\s\S]*?<\/a:tbl>/g, (tbl) =>
    tbl.replace(/<a:r>(<a:rPr\b[^>]*[^/]>[\s\S]*?<\/a:rPr>)<a:t>([^<]*)<\/a:t><\/a:r>/g, (all, rPr: string, text: string) => {
      const parts = signParts(text);
      if (!parts.includes(SIGN)) return all;
      const signPr = rPr.replace(/(<a:(?:latin|ea) typeface=")[^"]*"/g, `$1${sign}"`);
      return parts.map((t) => `<a:r>${t === SIGN ? signPr : rPr}<a:t>${t}</a:t></a:r>`).join("");
    }));
}
