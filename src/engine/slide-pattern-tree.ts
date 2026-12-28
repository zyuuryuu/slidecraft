/**
 * slide-pattern-tree.ts — the driver-tree page pattern: one total split into its drivers, each box with its change and
 * two small bars (before / now), the notes beside the leaves. Built from nested rows, so no box or line has a position
 * of its own: a branch is as high as its leaves, and the lines between them are thin boxes in the same proportions.
 * Only the inside of a box is a small drawing. Pure (R2).
 */

export interface TreeNode {
  label: string;
  /** Its change, as shown. */
  change: string;
  /** The two values the small bars compare. */
  before: number;
  now: number;
  /** Leaves only: what happened, one line. */
  note?: string;
  /** The box the title talks about. */
  key?: boolean;
  parts?: readonly TreeNode[];
}

const LINE = "background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))";
const TINT = "color-mix(in srgb, var(--accent1) 12%, var(--bg1))";
/** Every box is one small drawing of this shape, so its text follows the box's width on any template (14–20pt)
 *  instead of the body size, and never wraps. The notes are drawn in the same shape, so they get the same size. */
const VIEW = 'viewBox="0 0 200 56"';
/** The height of the largest value's bar. All boxes share ONE scale: a part must not look as big as the total. */
const BAR = 44;

/** A box: filled = up, an empty dashed frame and a down arrow = down (readable without colour), thick frame = the key. */
const box = ({ label, change, before, now, key }: TreeNode, largest: number): string => {
  const bar = (x: number, value: number, fill: string): string => {
    const h = Math.max(2, Math.round((value / largest) * BAR));
    return `<rect x="${x}" y="${50 - h}" width="10" height="${h}" fill="${fill}"/>`;
  };
  const frame = key ? [2, `fill="${TINT}" stroke="var(--accent1)" stroke-width="3"`]
    : now < before ? [1, `fill="var(--bg1)" stroke="var(--tx1)" stroke-width="1.5" stroke-dasharray="5 3"`] : [0, `fill="${TINT}"`];
  const edge = Number(frame[0]);
  return `<svg ${VIEW} style="flex:1"><rect x="${edge}" y="${edge}" width="${200 - 2 * edge}" height="${56 - 2 * edge}" rx="6" ${frame[1]}/>`
    + bar(166, before, "color-mix(in srgb, var(--accent1) 45%, var(--bg1))") + bar(179, now, "var(--accent1)")
    + `<text x="10" y="21" font-size="19">${label}</text><text x="10" y="47" font-size="25" font-weight="bold">${change}${now < before ? " ↓" : ""}</text></svg>`;
};

const noteText = ({ note, key }: TreeNode): string =>
  `<svg ${VIEW} style="flex:1"><text x="0" y="28" dominant-baseline="middle" font-size="19"${key ? ' font-weight="bold"' : ""}>${note}</text></svg>`;

const space = (n: number): string => `<div style="flex:${n}"></div>`;
const across = `<div style="height:2px; ${LINE}"></div>`;
const column = (width: string, inside: string): string => `<div style="${width}; display:flex; flex-direction:column">${inside}</div>`;

/** The lines from a box to its `n` equally high parts, whose middles are at 1, 3, 5 … of 2n. */
const branch = (n: number): string => {
  const ends = Array.from({ length: n }, () => across).join(space(2));
  return `<div style="width:26px; display:flex">${column("width:12px", space(1) + across + space(1))}`
    + `${column("width:2px", `${space(1)}<div style="flex:${2 * n - 2}; ${LINE}"></div>${space(1)}`)}${column("width:12px", space(1) + ends + space(1))}</div>`;
};

/** A node and everything right of it. A leaf row is [box | note]. */
function subtree(node: TreeNode, largest: number): string {
  if (!node.parts) return `<div style="flex:1; display:flex; gap:16px; align-items:center; padding:4px 0px">${box(node, largest)}${noteText(node)}</div>`;
  const rest = node.parts.every((p) => !p.parts) ? 2.07 : 3.2; // keeps the boxes of all three steps equally wide, so their text is equally large
  return `<div style="flex:1; display:flex"><div style="flex:1; display:flex; align-items:center">${box(node, largest)}</div>${branch(node.parts.length)}\n`
    + `<div style="flex:${rest}; display:flex; flex-direction:column">\n${node.parts.map((p) => subtree(p, largest)).join("\n")}\n</div></div>`;
}

export const driverTree = (root: TreeNode, soWhat: string): string =>
  `<div style="flex:1; display:flex; flex-direction:column; gap:12px">
${subtree(root, Math.max(root.before, root.now))}
<div style="background:var(--accent1); border-radius:8px; padding:6px 20px"><p style="color:var(--bg1)"><strong>${soWhat}</strong></p></div>
</div>`;
