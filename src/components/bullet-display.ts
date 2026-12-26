/**
 * bullet-display.ts — the generated form shows a list as `• 項目` lines while its value is the bare lines
 * (prototype). Typing Enter adds the mark, Backspace right after a mark joins the line to the one above.
 * Pure functions (no DOM) so the caret arithmetic is testable.
 */
const MARK = "• ";

export function showBullets(value: string): string {
  return value.split("\n").map((l) => { const n = l.length - l.trimStart().length; return l.slice(0, n) + MARK + l.slice(n); }).join("\n");
}

/** The text box's raw text + caret after a keystroke → the bare value and where the caret belongs in
 *  showBullets(value). */
export function readBullets(raw: string, caret: number): { value: string; caret: number } {
  const out: string[] = [];
  let shownLen = 0; // length of showBullets(out), with its line breaks
  let at = 0;
  let next = caret;
  for (const line of raw.split("\n")) {
    const m = line.match(/^(\s*)(•?)( ?)/)!;
    const joined = m[2] !== "" && m[3] === "" && out.length > 0; // the space of the mark was deleted
    const indent = m[2] ? m[1] : "";
    const text = m[2] ? line.slice(m[0].length) : line;
    const inLine = caret >= at && caret <= at + line.length;
    if (joined) {
      if (inLine) next = shownLen - 1 + Math.max(0, caret - at - m[0].length);
      out[out.length - 1] += text;
      shownLen += text.length;
    } else {
      const lead = m[2] ? 0 : line.length - line.trimStart().length;
      const own = indent + text;
      const markAt = m[2] ? indent.length : lead;
      const removed = m[2] ? m[2].length + m[3].length : 0;
      if (inLine) {
        const col = caret - at;
        const bare = col <= markAt ? markAt : Math.max(markAt, col - removed);
        next = shownLen + bare + MARK.length;
      }
      out.push(own);
      shownLen += own.length + MARK.length + 1;
    }
    at += line.length + 1;
  }
  return { value: out.join("\n"), caret: next };
}
