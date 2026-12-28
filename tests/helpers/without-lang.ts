/** 言語の指定（text-lang）を除いた XML。文字と体裁だけを確かめるテストが使う。言語は text-lang.test.ts が見る。 */
export const withoutLang = (xml: string): string => xml
  .replace(/(<a:(?:rPr|endParaRPr)\b[^>]*)/g, (tag) => tag.replace(/ (?:lang|altLang)="[^"]*"/g, ""))
  .replace(/<a:rPr\/>/g, "").replace(/<a:br><\/a:br>/g, "<a:br/>");
