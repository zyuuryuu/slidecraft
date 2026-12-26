/**
 * notes-escape.ts — #992: speaker notes typed in the form must stay notes. Three plain lines mean something to
 * the Markdown reader even below `<!-- note -->`, so the writer puts a `\` before them and the reader takes it off:
 *
 *  - `---`                      would end the slide and turn the rest of the notes into a new one
 *  - ``` with no closing ```    would swallow every following slide into the notes
 *  - a comment-only line        would be dropped (#147; the one-comment case is already escaped by #165)
 *
 * Lines inside a closed ``` pair are content to the reader too, so they are left alone. Notes only: elsewhere a
 * leading `\` stays literal. Pure (R2).
 */
import { COMMENT_ONLY_RE } from "./md-comments";
import { isSlideSeparator } from "./md-separators";

const isFence = (line: string) => line.trim().startsWith("```");
const ESCAPED_RE = /^\\(?=---$|```)/;

/** Notes lines as the serializer produced them → lines the parser reads back as the same text. */
export function escapeNoteLines(lines: string[]): string[] {
  const fences = lines.flatMap((l, i) => (isFence(l) ? [i] : []));
  const unclosed = fences.length % 2 === 1 ? fences[fences.length - 1] : -1;
  let inFence = false;
  return lines.map((line, i) => {
    if (i !== unclosed && isFence(line)) {
      inFence = !inFence;
      return line;
    }
    const t = line.trim();
    const special = i === unclosed || (!inFence && (isSlideSeparator(t) || COMMENT_ONLY_RE.test(t)));
    return special ? `\\${t}` : line;
  });
}

/** The parser's inverse for `---` and ``` (an escaped `<` is taken off with the body's own, #165). */
export function unescapeNoteLine(line: string): string {
  return line.trim().replace(ESCAPED_RE, "") === line.trim() ? line : line.trim().slice(1);
}
