/**
 * slide-pattern-tree.ts — the driver-tree page pattern: one total split into its drivers, each box with its change and
 * two small bars (before / now), the notes beside the leaves. Built from nested rows, so no coordinate is written:
 * a branch is as high as its leaves, and the lines between them are thin boxes in the same proportions. Pure (R2).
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
/** The taller of a box's two bars, in px. */
const BAR = 40;

const bar = (value: number, max: number, fill: string): string =>
  `<div style="width:12px; height:${Math.max(2, Math.round((value / max) * BAR))}px; background:${fill}"></div>`;

const box = ({ label, change, before, now, key }: TreeNode): string => {
  const max = Math.max(before, now);
  return `<div style="flex:1; ${key ? "border:3px solid var(--accent1); " : ""}background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:8px; padding:4px 12px; display:flex; gap:8px; align-items:center">`
    + `<div style="flex:1"><p>${label}</p><h3>${change}</h3></div>`
    + `<div style="display:flex; gap:4px; align-items:end">${bar(before, max, "color-mix(in srgb, var(--accent1) 45%, var(--bg1))")}${bar(now, max, "var(--accent1)")}</div></div>`;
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
function subtree(node: TreeNode): string {
  if (!node.parts) {
    return `<div style="flex:1; display:flex; gap:16px; align-items:center; padding:3px 0px"><div style="flex:1; display:flex">${box(node)}</div><div style="flex:1"><p>${node.key ? `<strong>${node.note}</strong>` : node.note}</p></div></div>`;
  }
  const [own, rest] = node.parts.every((p) => !p.parts) ? [1, 2.1] : [1, 3.4]; // the leaves' column needs room for the notes
  return `<div style="flex:1; display:flex"><div style="flex:${own}; display:flex; align-items:center">${box(node)}</div>${branch(node.parts.length)}\n`
    + `<div style="flex:${rest}; display:flex; flex-direction:column">\n${node.parts.map(subtree).join("\n")}\n</div></div>`;
}

export const driverTree = (root: TreeNode, soWhat: string): string =>
  `<div style="flex:1; display:flex; flex-direction:column; gap:8px">
${subtree(root)}
<div style="background:var(--accent1); border-radius:8px; padding:6px 20px"><p style="color:var(--bg1)"><strong>${soWhat}</strong></p></div>
</div>`;
