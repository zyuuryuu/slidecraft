/**
 * text-lang.ts — the language every exported text is recorded in (#1120). Pure logic (R2).
 *
 * PowerPoint picks two things by it: the proofing tools, and the line-break rules. A Japanese text without `ja-JP` is
 * wrapped as if it were not Japanese, so a line can begin with 、 or 。 (seen in PowerPoint 2021), whatever `eaLnBrk`
 * says. The ONE rule for the text boxes, notes, tables, captions, figures and charts (R8):
 *
 *  - a run with any Japanese in it is Japanese, with the other language as `altLang`, as PowerPoint itself writes it;
 *  - a run with letters only is in the other language: the one the template writes in, else English;
 *  - a run with no letters (numbers, marks) follows its paragraph.
 */
const JAPANESE = /[\u3001-\u30FF\u31F0-\u31FF\u3400-\u9FFF\uF900-\uFAFF\uFF01-\uFFEF]/;
const LETTER = /\p{L}/u;
const DEFAULT_OTHER = "en-US";

const TEXT = /<a:t>([^<]*)<\/a:t>/g;
/** The text of XML, without the entities (`&amp;` is no word). */
const textIn = (xml: string) => [...xml.matchAll(TEXT)].map((m) => m[1].replace(/&[#\w]+;/g, " ")).join("");

/** The language the template's own text is in, when it is not an East Asian one: `en-GB` for a British template. */
export function templateLang(masterXml: string): string {
  const count = new Map<string, number>();
  for (const [, lang] of masterXml.matchAll(/\blang="([A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*)"/g)) {
    if (!/^(?:ja|zh|ko)\b/i.test(lang)) count.set(lang, (count.get(lang) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? DEFAULT_OTHER;
}

/** Give an `<a:rPr>` / `<a:endParaRPr>` tag this language, whatever it said before. */
const inLang = (tag: string, attrs: string) => tag.replace(/ (?:lang|altLang)="[^"]*"/g, "").replace(/^<a:\w+/, `$& ${attrs}`);

/** Record the language of every run, line break and paragraph end in the XML. A break and the end follow the run before
 *  them: what is typed there goes on from it. `other`: see templateLang. */
export function withLanguages(xml: string, other = DEFAULT_OTHER): string {
  const ja = `lang="ja-JP" altLang="${other}"`;
  const plain = `lang="${other}"`;
  return xml.replace(/<a:p>[\s\S]*?<\/a:p>/g, (p) => {
    const japanese = JAPANESE.test(textIn(p));
    let attrs: string | undefined;
    return p.replace(/<a:(r|br|fld)\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/a:\1>)|<a:endParaRPr\b[^>]*>/g, (part, kind: string | undefined) => {
      if (kind === "r" || kind === "fld") {
        const text = textIn(part);
        attrs = JAPANESE.test(text) || (japanese && !LETTER.test(text)) ? ja : plain;
      }
      const lang = attrs ?? (japanese ? ja : undefined); // a break before any run; an empty paragraph says nothing
      if (!lang) return part;
      if (kind === undefined) return inLang(part, lang);
      if (/<a:rPr\b/.test(part)) return part.replace(/<a:rPr\b[^>]*>/, (tag) => inLang(tag, lang));
      return part.endsWith("/>") ? `<a:${kind}><a:rPr ${lang}/></a:${kind}>` : part.replace(/^<[^>]*>/, `$&<a:rPr ${lang}/>`);
    });
  });
}
