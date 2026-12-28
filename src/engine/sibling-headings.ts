/**
 * sibling-headings.ts — #1193: `##` headings that stand side by side on one page.
 *
 * One `##` under the title is the slide's subtitle. Two or more, each with something below it, are the sections of
 * the page: read as such they are one kind of heading, so none of them may become the subtitle (it would look unlike
 * the rest) and none may print its marker. They are handed on as `###`, the body heading the reader and the writer
 * already know. A first `##` with nothing below it stays the subtitle. Line count and order never change. Pure (R2).
 */
const HEADING = /^\s*##\s+/;

/** `lines` of one page without group markers → the same lines, its sibling `##` written as `###`. */
export function siblingHeadings(lines: string[]): string[] {
  let fenced = false;
  const open = lines.map((l) => {
    const fence = l.trim().startsWith("```");
    if (fence) fenced = !fenced;
    return !fence && !fenced;
  });
  const heads = lines.flatMap((l, i) => (open[i] && HEADING.test(l) ? [i] : []));
  const [first, second] = heads;
  if (second === undefined) return lines;
  const empty = lines.slice(first + 1, second).every((l) => l.trim() === "");
  const sections = new Set(empty ? heads.slice(1) : heads);
  return lines.map((l, i) => (sections.has(i) ? l.replace(HEADING, "### ") : l));
}
