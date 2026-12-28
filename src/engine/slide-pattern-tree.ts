/**
 * slide-pattern-tree.ts — the driver-tree page pattern: one total split into its drivers, each box with its change and
 * two small bars (before / now), the notes beside the leaves. Built from nested rows, so no box or line has a position
 * of its own: a branch is as high as its leaves, and the lines between them are thin boxes in the same proportions.
 * Pure (R2).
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
/** Last year's bars: a neutral grey, which reads on a tinted box of light and dark templates alike. */
const BEFORE = "color-mix(in srgb, var(--tx1) 45%, var(--bg1))";
const NOW = "var(--accent1)";
/** The height of the largest value's bar, in px. All boxes share ONE scale: a part must not look as big as the total. */
const BAR = 48;

/** A box: filled = up, an empty frame and a down arrow = down (readable without colour), thick frame = the key. */
const box = ({ label, change, before, now, key }: TreeNode, largest: number): string => {
  // Not rounded to whole px: +1 and −5 would look alike.
  const bar = (value: number, fill: string) => `<div style="width:12px; height:${Number(((value / largest) * BAR).toFixed(2))}px; background:${fill}"></div>`;
  const down = now < before;
  // More space above than below: PowerPoint draws the text high in its line. The arrow's typeface takes more room below.
  const look = key ? `border:3px solid var(--accent1); background:${TINT}` : down ? `border:2px solid ${BEFORE}; background:var(--bg1)` : `background:${TINT}`;
  return `<div style="flex:1; ${look}; border-radius:8px; padding:${down ? "5px 12px 1px" : "6px 12px 0px"}; display:flex; gap:8px; align-items:center">`
    + `<div style="flex:1"><p>${label}</p><h3>${change}${down ? " ↓" : ""}</h3></div>`
    + `<div style="height:${BAR}px; display:flex; gap:4px; align-items:end">${bar(before, BEFORE)}${bar(now, NOW)}</div></div>`;
};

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
function subtree(node: TreeNode, largest: number, own = box(node, largest)): string {
  if (!node.parts) {
    return `<div style="flex:1; display:flex; gap:16px; align-items:center; padding:3px 0px"><div style="flex:1; display:flex">${own}</div>`
      + `<div style="flex:1"><p>${node.key ? `<strong>${node.note}</strong>` : node.note}</p></div></div>`;
  }
  const rest = node.parts.every((p) => !p.parts) ? 2.07 : 3.2; // keeps the boxes of all three steps equally wide
  return `<div style="flex:1; display:flex"><div style="flex:1; display:flex; align-items:center">${own}</div>${branch(node.parts.length)}\n`
    + `<div style="flex:${rest}; display:flex; flex-direction:column">\n${node.parts.map((p) => subtree(p, largest)).join("\n")}\n</div></div>`;
}

const swatch = (fill: string, name: string): string =>
  `<div style="display:flex; gap:6px; align-items:center"><div style="width:12px; height:12px; background:${fill}"></div><p>${name}</p></div>`;

/** The total, with the bars' key above it and the unit below. Both are one line high, so the box stays in the middle. */
const total = (root: TreeNode, largest: number, { before, now, unit }: TreeKey): string =>
  `<div style="flex:1; height:100%; display:flex; flex-direction:column"><div style="flex:1; display:flex; gap:16px; align-items:center">${swatch(BEFORE, before)}${swatch(NOW, now)}</div>`
  + `<div style="display:flex">${box(root, largest)}</div><div style="flex:1; display:flex; align-items:center"><p>${unit}</p></div></div>`;

/** What the two bars and the numbers are. */
export interface TreeKey { before: string; now: string; unit: string }

export const driverTree = (root: TreeNode, key: TreeKey, soWhat: string): string => {
  const largest = Math.max(root.before, root.now);
  return `<div style="flex:1; display:flex; flex-direction:column; gap:10px">
${subtree(root, largest, total(root, largest, key))}
<div style="background:var(--accent1); border-radius:8px; padding:5px 12px"><p style="color:var(--bg1)"><strong>${soWhat}</strong></p></div>
</div>`;
};
