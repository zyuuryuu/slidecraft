/**
 * bullet-indent-shift.ts — Tab/Shift-Tab indent shift for a bullet line in raw editor text (#201).
 *
 * Pure logic (R2): given the full textarea text and a cursor/selection, if the CURRENT line is a
 * bullet (`- ` / `* `, optionally indented), computes the line with its nesting level bumped up
 * (Tab) or down (Shift-Tab) by one, clamped to [0, MAX_NEST_LEVEL] — never grows past level 3,
 * never goes negative (#103 clamp semantics). The level comes from the parser's own reading of the
 * lines above (listLevels), so the key works the same in text indented by 4 columns or tabs (R8).
 *
 * Returns null when the cursor's line isn't a bullet, so the caller can fall back to the browser's
 * default Tab behavior (focus move) instead of hijacking every keypress.
 */
import { matchListItem } from "./list-markers";
import { MAX_NEST_LEVEL, indentForLevel, listLevels } from "./paragraph-nesting";

const BULLET_LINE_RE = /^([ \t]*)([-*])(\s+)(.*)$/;

export interface BulletIndentShiftResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

/** The level the parser gives `line` below the lines of `above`. */
function levelBelow(above: string, line: string): number {
  const levels = listLevels();
  for (const l of above.split("\n")) {
    if (matchListItem(l.trim())) levels.item(l);
    else levels.text(l);
  }
  return levels.item(line);
}

/** The indent that puts an item at `level` below the lines of `above`: the canonical one, or the wider one that text
 *  indented by more than 2 columns a step needs. No indent reaches a level without a parent; then the canonical one. */
function indentAt(above: string, level: number): string {
  const canonical = indentForLevel(level);
  for (let width = canonical.length; width <= canonical.length + 12; width++) {
    if (levelBelow(above, `${" ".repeat(width)}- x`) === level) return " ".repeat(width);
  }
  return canonical;
}

/** Shifts the bullet line under `selectionStart` one nesting level (outdent=true → Shift-Tab).
 *  `selectionEnd` lets a same-line selection survive the shift; a selection spanning past the
 *  line's end collapses to the (shifted) start, since only the cursor's own line is touched. */
export function shiftBulletIndent(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  outdent: boolean,
): BulletIndentShiftResult | null {
  const lineStart = text.lastIndexOf("\n", selectionStart - 1) + 1;
  const nextNewline = text.indexOf("\n", selectionStart);
  const lineEnd = nextNewline === -1 ? text.length : nextNewline;
  const line = text.slice(lineStart, lineEnd);

  const match = line.match(BULLET_LINE_RE);
  if (!match) return null;
  const [, indent, marker, ws, content] = match;

  const above = text.slice(0, lineStart);
  const level = levelBelow(above, line);
  const newLevel = outdent ? Math.max(level - 1, 0) : Math.min(level + 1, MAX_NEST_LEVEL);
  const newIndent = indentAt(above, newLevel);
  const newLine = `${newIndent}${marker} ${content}`;

  const oldPrefixLen = indent.length + marker.length + ws.length;
  const newPrefixLen = newIndent.length + marker.length + 1;
  const shiftPos = (pos: number) => {
    const offset = Math.min(pos - lineStart, line.length);
    return offset <= oldPrefixLen ? newPrefixLen : newPrefixLen + (offset - oldPrefixLen);
  };

  const newSelectionStart = lineStart + shiftPos(selectionStart);
  const newSelectionEnd = selectionEnd <= lineEnd ? lineStart + shiftPos(selectionEnd) : newSelectionStart;

  return {
    text: text.slice(0, lineStart) + newLine + text.slice(lineEnd),
    selectionStart: newSelectionStart,
    selectionEnd: newSelectionEnd,
  };
}
