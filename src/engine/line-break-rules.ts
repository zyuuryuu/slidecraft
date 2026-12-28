/**
 * line-break-rules.ts — which characters PowerPoint keeps off the start / end of a line (#928, 禁則処理). Pure (R2).
 *
 * PowerPoint applies these to a paragraph with `eaLnBrk` on (its default) whose text is recorded as Japanese (text-lang); with `hangingPunct` off the
 * punctuation does not hang past the edge — it moves to the next line together with the character before it.
 * The layout-block export writes both attributes (layout-block-ooxml), so this is the rule its text follows.
 * The lists are the Japanese "standard" level; a template that carries its own `<p:kinsoku>` list is not read.
 */
const NO_START = new Set("、。，．・：；？！゛゜ヽヾゝゞ々ー’”）〕］｝〉》」』】°‰′″℃￠％ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ!%),.:;?]}｡｣､･ｧｨｩｪｫｬｭｮｯｰﾞﾟ");
const NO_END = new Set("‘“（〔［｛〈《「『【￥＄$([\\{｢￡");

/** Join the tokens (words, spaces, single CJK characters) that must stay on one line. Their concatenation is unchanged. */
export function joinUnbreakable(tokens: readonly string[]): string[] {
  const out: string[] = [];
  for (const tok of tokens) {
    const prev = out[out.length - 1];
    if (prev !== undefined && prev !== " " && tok !== " " && (NO_START.has([...tok][0]) || NO_END.has([...prev].pop()!))) out[out.length - 1] = prev + tok;
    else out.push(tok);
  }
  return out;
}
