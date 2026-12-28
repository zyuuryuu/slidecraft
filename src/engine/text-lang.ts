/**
 * text-lang.ts — #1120: the language an exported text is recorded in, which picks PowerPoint's proofing tools. A text
 * with any Japanese in it is Japanese (with English as the other language, as PowerPoint itself writes it); PptxGenJS
 * would call every text English. The ONE rule for table cells and for the figures' shapes (R8). Pure logic (R2).
 */

const JAPANESE = /[\u3001-\u30FF\u31F0-\u31FF\u3400-\u9FFF\uF900-\uFAFF\uFF01-\uFFEF]/;

const EN = `lang="en-US"`;
const JA = `lang="ja-JP" altLang="en-US"`;

/** The `<a:rPr>` language attributes for `text`. */
export const langAttr = (text: string): string => (JAPANESE.test(text) ? JA : EN);

/** Record the Japanese runs of shape XML as Japanese. The paragraph's end follows its last run: what is typed there goes
 *  on from it. */
export function markJapaneseRuns(xml: string): string {
  return xml.replace(/<a:p>[\s\S]*?<\/a:p>/g, (p) => {
    let lang = EN;
    return p.replace(/<a:r>[\s\S]*?<\/a:r>|<a:endParaRPr\b[^>]*>/g, (part) => {
      const text = part.match(/<a:t>([\s\S]*?)<\/a:t>/)?.[1];
      if (text !== undefined) lang = langAttr(text);
      return part.replace(EN, lang);
    });
  });
}
