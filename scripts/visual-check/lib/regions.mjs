/**
 * regions.mjs — pure helpers for tier 2/4: turn a grid of "changed cell" flags into a few padded,
 * merged rectangles (the only parts an AI ever needs to look at), and pick a crop scale.
 */

/**
 * @param {Uint8Array} mask  row-major cols×rows, 1 = cell changed
 * @param {number} cols @param {number} rows @param {number} cell  cell size in px
 * @param {{pad?: number, gap?: number, maxRegions?: number, width?: number, height?: number}} [o]
 * @returns {{x:number,y:number,w:number,h:number,cells:number}[]} px rectangles, largest first
 */
export function maskToRegions(mask, cols, rows, cell, o = {}) {
  const { pad = cell, gap = 1, maxRegions = 4, width = cols * cell, height = rows * cell } = o;
  const seen = new Uint8Array(mask.length);
  let boxes = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    // flood fill over 8-neighbours, bridging gaps of up to `gap` empty cells
    let x0 = cols, y0 = rows, x1 = -1, y1 = -1, n = 0;
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop();
      const cx = k % cols, cy = (k - cx) / cols;
      n++;
      x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
      for (let dy = -1 - gap; dy <= 1 + gap; dy++) {
        for (let dx = -1 - gap; dx <= 1 + gap; dx++) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const nk = ny * cols + nx;
          if (mask[nk] && !seen[nk]) { seen[nk] = 1; stack.push(nk); }
        }
      }
    }
    boxes.push({ x: x0 * cell, y: y0 * cell, w: (x1 - x0 + 1) * cell, h: (y1 - y0 + 1) * cell, cells: n });
  }
  boxes = boxes.map((b) => clampBox({ x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad, cells: b.cells }, width, height));
  // merge overlapping padded boxes until stable
  for (let merged = true; merged; ) {
    merged = false;
    outer: for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        if (overlaps(boxes[i], boxes[j])) {
          boxes[i] = union(boxes[i], boxes[j]);
          boxes.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }
  boxes.sort((a, b) => b.w * b.h - a.w * a.h);
  if (boxes.length > maxRegions) {
    // too many islands: one box around all of them is cheaper than many crops
    const all = boxes.reduce(union);
    return [all];
  }
  return boxes;
}

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function union(a, b) {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y, cells: a.cells + b.cells };
}
function clampBox(b, W, H) {
  const x = Math.max(0, b.x), y = Math.max(0, b.y);
  return { x, y, w: Math.min(W, b.x + b.w) - x, h: Math.min(H, b.y + b.h) - y, cells: b.cells };
}

/**
 * Layout for the before/after crop: wide regions are stacked (baseline above current), tall ones
 * side by side, whichever keeps the long edge shorter — then a scale (≤1) so it fits maxEdge.
 */
export function cropLayout(w, h, maxEdge, sep = 6) {
  const side = { W: 2 * w + sep, H: h }, stack = { W: w, H: 2 * h + sep };
  const stacked = Math.max(stack.W, stack.H) < Math.max(side.W, side.H);
  const L = stacked ? stack : side;
  const scale = Math.min(1, maxEdge / Math.max(L.W, L.H));
  return { stacked, scale, sep };
}
