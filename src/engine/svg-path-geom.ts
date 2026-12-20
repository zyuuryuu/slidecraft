/**
 * svg-path-geom.ts — SVG geometry (path `d`, circle, rect, line, polyline, polygon, ellipse) → a flat list of
 * ABSOLUTE M / L / C / Z segments (#824 spike). The one shape both draw targets understand: the SVG preview
 * writes it back as `d`, the PPTX writer as `<a:custGeom>` (moveTo / lnTo / cubicBezTo / close), so an icon
 * is the same curve in both outputs (R8).
 *
 * Arcs (A) and quadratics (Q/T) are converted to cubics here, so the targets never need an arc primitive.
 * Pure logic (R2).
 */

export type PathSeg =
  | { op: "M"; x: number; y: number }
  | { op: "L"; x: number; y: number }
  | { op: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { op: "Z" };

/** An SVG element as lucide stores it: [tag, attributes]. */
export type SvgNode = [string, Record<string, string | number>];

const NUM = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

/** Tokenize `d` into [command, numbers[]] pairs. Arc flags may be written without separators ("a1 1 0 01.5.5"),
 *  so A/a arguments are read with a flag-aware scanner. */
function tokenize(d: string): Array<[string, number[]]> {
  const out: Array<[string, number[]]> = [];
  const re = /([MmLlHhVvCcSsQqTtAaZz])([^MmLlHhVvCcSsQqTtAaZz]*)/g;
  for (let m = re.exec(d); m; m = re.exec(d)) {
    const cmd = m[1];
    const body = m[2];
    if (cmd === "A" || cmd === "a") out.push([cmd, arcArgs(body)]);
    else out.push([cmd, (body.match(NUM) ?? []).map(Number)]);
  }
  return out;
}

function arcArgs(body: string): number[] {
  const out: number[] = [];
  let i = 0;
  const skip = () => { while (i < body.length && /[\s,]/.test(body[i])) i++; };
  while (i < body.length) {
    skip();
    if (i >= body.length) break;
    const slot = out.length % 7;
    if (slot === 3 || slot === 4) { // large-arc / sweep flags: a single 0 or 1
      out.push(body[i] === "1" ? 1 : 0);
      i++;
      continue;
    }
    NUM.lastIndex = i;
    const m = NUM.exec(body);
    if (!m || m.index !== i) break;
    out.push(Number(m[0]));
    i += m[0].length;
  }
  return out;
}

/** Endpoint-parameterised arc → cubic segments (SVG 1.1 F.6.5 centre conversion, ≤90° per cubic). */
function arcToCubics(x1: number, y1: number, rx: number, ry: number, phiDeg: number, fa: number, fs: number, x2: number, y2: number): PathSeg[] {
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return [{ op: "L", x: x2, y: y2 }];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = (phiDeg * Math.PI) / 180;
  const cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy, yp = -sin * dx + cos * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  const co = (fa === fs ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI;
  if (fs && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const step = dt / n;
  const k = (4 / 3) * Math.tan(step / 4);
  const pt = (t: number) => {
    const ex = rx * Math.cos(t), ey = ry * Math.sin(t);
    return { x: cos * ex - sin * ey + cx, y: sin * ex + cos * ey + cy };
  };
  const der = (t: number) => {
    const ex = -rx * Math.sin(t), ey = ry * Math.cos(t);
    return { x: cos * ex - sin * ey, y: sin * ex + cos * ey };
  };
  const out: PathSeg[] = [];
  for (let i = 0; i < n; i++) {
    const a = t1 + i * step, b = a + step;
    const p0 = pt(a), p3 = pt(b), d0 = der(a), d3 = der(b);
    out.push({ op: "C", x1: p0.x + k * d0.x, y1: p0.y + k * d0.y, x2: p3.x - k * d3.x, y2: p3.y - k * d3.y, x: p3.x, y: p3.y });
  }
  const last = out[out.length - 1] as Extract<PathSeg, { op: "C" }>;
  last.x = x2; last.y = y2; // land exactly on the endpoint (no float drift between joined segments)
  return out;
}

type Pt = { x: number; y: number };

/** Parse an SVG path `d` into absolute segments. Unknown input is skipped, never thrown. */
export function parsePathD(d: string): PathSeg[] {
  const out: PathSeg[] = [];
  let cx = 0, cy = 0, sx = 0, sy = 0;
  let lastC = null as Pt | null; // reflected control for S
  let lastQ = null as Pt | null; // reflected control for T
  for (const [cmd, a] of tokenize(d)) {
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ox = () => (rel ? cx : 0), oy = () => (rel ? cy : 0);
    let i = 0;
    const more = (n: number) => i + n <= a.length;
    if (C === "Z") { out.push({ op: "Z" }); cx = sx; cy = sy; lastC = lastQ = null; continue; }
    do {
      let nextC = null as Pt | null, nextQ = null as Pt | null;
      if (C === "M" && more(2)) {
        cx = a[i] + ox(); cy = a[i + 1] + oy(); i += 2;
        // Extra pairs after a moveto are implicit linetos (SVG spec).
        if (i === 2) { out.push({ op: "M", x: cx, y: cy }); sx = cx; sy = cy; } else out.push({ op: "L", x: cx, y: cy });
      } else if (C === "L" && more(2)) {
        cx = a[i] + ox(); cy = a[i + 1] + oy(); i += 2; out.push({ op: "L", x: cx, y: cy });
      } else if (C === "H" && more(1)) {
        cx = a[i] + ox(); i += 1; out.push({ op: "L", x: cx, y: cy });
      } else if (C === "V" && more(1)) {
        cy = a[i] + oy(); i += 1; out.push({ op: "L", x: cx, y: cy });
      } else if ((C === "C" || C === "S") && more(C === "C" ? 6 : 4)) {
        let x1: number, y1: number;
        if (C === "C") { x1 = a[i] + ox(); y1 = a[i + 1] + oy(); i += 2; } else { x1 = lastC ? 2 * cx - lastC.x : cx; y1 = lastC ? 2 * cy - lastC.y : cy; }
        const x2 = a[i] + ox(), y2 = a[i + 1] + oy(), x = a[i + 2] + ox(), y = a[i + 3] + oy();
        i += 4;
        out.push({ op: "C", x1, y1, x2, y2, x, y });
        nextC = { x: x2, y: y2 }; cx = x; cy = y;
      } else if ((C === "Q" || C === "T") && more(C === "Q" ? 4 : 2)) {
        let qx: number, qy: number;
        if (C === "Q") { qx = a[i] + ox(); qy = a[i + 1] + oy(); i += 2; } else { qx = lastQ ? 2 * cx - lastQ.x : cx; qy = lastQ ? 2 * cy - lastQ.y : cy; }
        const x = a[i] + ox(), y = a[i + 1] + oy();
        i += 2;
        out.push({ op: "C", x1: cx + (2 / 3) * (qx - cx), y1: cy + (2 / 3) * (qy - cy), x2: x + (2 / 3) * (qx - x), y2: y + (2 / 3) * (qy - y), x, y });
        nextQ = { x: qx, y: qy }; cx = x; cy = y;
      } else if (C === "A" && more(7)) {
        const x = a[i + 5] + ox(), y = a[i + 6] + oy();
        out.push(...arcToCubics(cx, cy, a[i], a[i + 1], a[i + 2], a[i + 3], a[i + 4], x, y));
        i += 7; cx = x; cy = y;
      } else break;
      lastC = nextC; lastQ = nextQ;
    } while (i < a.length);
  }
  return out;
}

const n = (v: string | number | undefined, d = 0) => (v === undefined ? d : Number(v));

/** Ellipse as four cubic quarter-arcs (κ = 0.5523). */
function ellipseSegs(cx: number, cy: number, rx: number, ry: number): PathSeg[] {
  const k = 0.5522847498;
  return [
    { op: "M", x: cx + rx, y: cy },
    { op: "C", x1: cx + rx, y1: cy + k * ry, x2: cx + k * rx, y2: cy + ry, x: cx, y: cy + ry },
    { op: "C", x1: cx - k * rx, y1: cy + ry, x2: cx - rx, y2: cy + k * ry, x: cx - rx, y: cy },
    { op: "C", x1: cx - rx, y1: cy - k * ry, x2: cx - k * rx, y2: cy - ry, x: cx, y: cy - ry },
    { op: "C", x1: cx + k * rx, y1: cy - ry, x2: cx + rx, y2: cy - k * ry, x: cx + rx, y: cy },
    { op: "Z" },
  ];
}

/** One SVG element → segments (unknown tags → none). */
export function svgNodeToSegs([tag, at]: SvgNode): PathSeg[] {
  switch (tag) {
    case "path": return parsePathD(String(at.d ?? ""));
    case "circle": return ellipseSegs(n(at.cx), n(at.cy), n(at.r), n(at.r));
    case "ellipse": return ellipseSegs(n(at.cx), n(at.cy), n(at.rx), n(at.ry));
    case "line": return [{ op: "M", x: n(at.x1), y: n(at.y1) }, { op: "L", x: n(at.x2), y: n(at.y2) }];
    case "polyline":
    case "polygon": {
      const v = (String(at.points ?? "").match(NUM) ?? []).map(Number);
      const segs: PathSeg[] = [];
      for (let i = 0; i + 1 < v.length; i += 2) segs.push({ op: i === 0 ? "M" : "L", x: v[i], y: v[i + 1] });
      if (tag === "polygon" && segs.length) segs.push({ op: "Z" });
      return segs;
    }
    case "rect": {
      const x = n(at.x), y = n(at.y), w = n(at.width), h = n(at.height);
      const r = Math.min(n(at.rx, n(at.ry)), w / 2, h / 2);
      if (r <= 0) return [{ op: "M", x, y }, { op: "L", x: x + w, y }, { op: "L", x: x + w, y: y + h }, { op: "L", x, y: y + h }, { op: "Z" }];
      return parsePathD(`M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`);
    }
    default: return [];
  }
}

/** Map every point of `segs` through (x, y) → (ox + x·s, oy + y·s). */
export function scaleSegs(segs: readonly PathSeg[], s: number, ox: number, oy: number): PathSeg[] {
  const X = (v: number) => ox + v * s, Y = (v: number) => oy + v * s;
  return segs.map((g) => {
    if (g.op === "Z") return g;
    if (g.op === "C") return { op: "C", x1: X(g.x1), y1: Y(g.y1), x2: X(g.x2), y2: Y(g.y2), x: X(g.x), y: Y(g.y) };
    return { op: g.op, x: X(g.x), y: Y(g.y) };
  });
}

/** Bounding box of every point (control points included — a safe outer bound for the custGeom frame). */
export function segsBounds(segs: readonly PathSeg[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x: number, y: number) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
  for (const g of segs) {
    if (g.op === "Z") continue;
    if (g.op === "C") { add(g.x1, g.y1); add(g.x2, g.y2); }
    add(g.x, g.y);
  }
  return { minX, minY, maxX, maxY };
}
