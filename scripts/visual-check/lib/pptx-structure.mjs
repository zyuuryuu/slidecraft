/**
 * pptx-structure.mjs — tier 1 for PPTX: read the deck as TEXT (no rendering, no image tokens).
 * extractDeck() gives every slide's shapes with absolute boxes (inches, group transforms and
 * placeholder inheritance from layout → master resolved), text and explicit font sizes.
 */
import { readZip } from "./zip.mjs";
import { parseXml, child, findAll, path } from "./xml.mjs";

const EMU_PER_IN = 914400;
const r2 = (v) => Math.round(v * 100) / 100;

function relsOf(files, part) {
  const i = part.lastIndexOf("/");
  const relPath = `${part.slice(0, i)}/_rels/${part.slice(i + 1)}.rels`;
  const xml = files.get(relPath);
  const map = new Map();
  if (!xml) return map;
  for (const r of findAll(parseXml(dec(xml)), "Relationship")) {
    map.set(r.attrs.Id, { type: r.attrs.Type ?? "", target: resolveTarget(part, r.attrs.Target ?? "") });
  }
  return map;
}
const dec = (b) => new TextDecoder().decode(b);
function resolveTarget(part, target) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = part.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

function xfrmBox(xfrm) {
  const off = child(xfrm, "a:off");
  const ext = child(xfrm, "a:ext");
  if (!off || !ext) return null;
  return { x: +off.attrs.x, y: +off.attrs.y, w: +ext.attrs.cx, h: +ext.attrs.cy };
}

/** Placeholder boxes of a layout/master part, keyed by "idx:N" and "type:T". */
function placeholderBoxes(files, part) {
  const map = new Map();
  if (!part || !files.has(part)) return map;
  const tree = path(parseXml(dec(files.get(part))), part.includes("slideMaster") ? "p:sldMaster" : "p:sldLayout", "p:cSld", "p:spTree");
  for (const sp of findAll(tree, "p:sp")) {
    const ph = findAll(sp, "p:ph")[0];
    const box = xfrmBox(path(sp, "p:spPr", "a:xfrm"));
    if (!ph || !box) continue;
    if (ph.attrs.idx !== undefined) map.set(`idx:${ph.attrs.idx}`, box);
    map.set(`type:${ph.attrs.type ?? "body"}`, box);
  }
  return map;
}

function textOf(txBody) {
  if (!txBody) return { text: "", paras: 0, sizes: [], autofit: null };
  const paras = findAll(txBody, "a:p");
  const lines = paras.map((p) => findAll(p, "a:t").map((t) => t.text).join(""));
  const sizes = [...findAll(txBody, "a:rPr"), ...findAll(txBody, "a:endParaRPr"), ...findAll(txBody, "a:defRPr")]
    .map((r) => +r.attrs.sz).filter((n) => n > 0).map((n) => n / 100);
  const bodyPr = child(txBody, "a:bodyPr");
  const norm = child(bodyPr, "a:normAutofit");
  const autofit = norm ? `norm${norm.attrs.fontScale ? `:${+norm.attrs.fontScale / 1000}%` : ""}` : child(bodyPr, "a:spAutoFit") ? "shape" : null;
  return { text: lines.filter((l) => l.length).join("\n"), paras: paras.length, sizes, autofit };
}

/** Walk a spTree, mapping child coordinates through each group's chOff/chExt. */
function walk(node, map, ctx, out) {
  for (const c of node.children) {
    if (c.name === "p:grpSp") {
      const x = path(c, "p:grpSpPr", "a:xfrm");
      const box = xfrmBox(x);
      const chOff = child(x, "a:chOff"), chExt = child(x, "a:chExt");
      let inner = map;
      if (box && chOff && chExt) {
        const sx = +chExt.attrs.cx ? box.w / +chExt.attrs.cx : 1, sy = +chExt.attrs.cy ? box.h / +chExt.attrs.cy : 1;
        const ox = +chOff.attrs.x, oy = +chOff.attrs.y;
        inner = (b) => map({ x: box.x + (b.x - ox) * sx, y: box.y + (b.y - oy) * sy, w: b.w * sx, h: b.h * sy });
      }
      if (!ctx.group && box) {
        // A top-level group is one composed figure (chart drawn as shapes, diagram): list its outer
        // box so overlap/diff rules can see it as a single object.
        const g = child(path(c, "p:nvGrpSpPr"), "p:cNvPr");
        out.push({ id: g?.attrs.id ?? "?", name: g?.attrs.name ?? "", kind: "figure", ph: null, box: mapIn(map(box)), inherited: false, group: 0, text: "", paras: 0, sizes: [], autofit: null });
      }
      walk(c, inner, { ...ctx, group: (ctx.group ?? 0) + 1 }, out);
      continue;
    }
    if (!["p:sp", "p:pic", "p:graphicFrame", "p:cxnSp"].includes(c.name)) continue;
    const nv = c.children.find((k) => k.name.startsWith("p:nv"));
    const cNvPr = child(nv, "p:cNvPr");
    const ph = findAll(nv, "p:ph")[0];
    const xfrm = c.name === "p:graphicFrame" ? child(c, "p:xfrm") : path(c, "p:spPr", "a:xfrm");
    let box = xfrmBox(xfrm), inherited = false;
    if (!box && ph) {
      box = ctx.lookupPh(ph);
      inherited = !!box;
    }
    const kind = c.name === "p:pic" ? "pic" : c.name === "p:graphicFrame"
      ? (findAll(c, "a:tbl").length ? "table" : findAll(c, "c:chart").length ? "chart" : "frame")
      : c.name === "p:cxnSp" ? "line" : "shape";
    const t = textOf(child(c, "p:txBody"));
    if (kind === "table") {
      const cells = findAll(c, "a:tc").map((tc) => textOf(child(tc, "a:txBody")));
      t.text = cells.map((x) => x.text).filter(Boolean).join(" | ");
      t.sizes = cells.flatMap((x) => x.sizes);
    }
    out.push({
      id: cNvPr?.attrs.id ?? "?",
      name: cNvPr?.attrs.name ?? "",
      kind,
      ph: ph ? (ph.attrs.type ?? "body") + (ph.attrs.idx !== undefined ? `#${ph.attrs.idx}` : "") : null,
      box: box ? mapIn(map(box)) : null,
      inherited,
      group: ctx.group ?? 0,
      ...t,
    });
  }
}
const mapIn = (b) => ({ x: r2(b.x / EMU_PER_IN), y: r2(b.y / EMU_PER_IN), w: r2(b.w / EMU_PER_IN), h: r2(b.h / EMU_PER_IN) });

/** @param {Uint8Array} bytes .pptx bytes */
export function extractDeck(bytes) {
  const files = readZip(bytes);
  const presPart = "ppt/presentation.xml";
  const pres = path(parseXml(dec(files.get(presPart))), "p:presentation");
  const sz = child(pres, "p:sldSz");
  const slideW = r2(+sz.attrs.cx / EMU_PER_IN), slideH = r2(+sz.attrs.cy / EMU_PER_IN);
  const presRels = relsOf(files, presPart);
  const ids = findAll(child(pres, "p:sldIdLst"), "p:sldId");
  const slides = ids.map((sid, i) => {
    const part = presRels.get(sid.attrs["r:id"])?.target;
    const rels = relsOf(files, part);
    const layoutPart = [...rels.values()].find((r) => r.type.endsWith("/slideLayout"))?.target;
    const masterPart = layoutPart ? [...relsOf(files, layoutPart).values()].find((r) => r.type.endsWith("/slideMaster"))?.target : undefined;
    const lay = placeholderBoxes(files, layoutPart), mas = placeholderBoxes(files, masterPart);
    const lookupPh = (ph) => {
      const keys = [ph.attrs.idx !== undefined ? `idx:${ph.attrs.idx}` : null, `type:${ph.attrs.type ?? "body"}`].filter(Boolean);
      for (const m of [lay, mas]) for (const k of keys) if (m.has(k)) return m.get(k);
      return null;
    };
    const root = parseXml(dec(files.get(part)));
    const tree = path(root, "p:sld", "p:cSld", "p:spTree");
    const shapes = [];
    walk(tree, (b) => b, { lookupPh }, shapes);
    const layoutName = layoutPart ? path(parseXml(dec(files.get(layoutPart))), "p:sldLayout", "p:cSld")?.attrs.name ?? "" : "";
    const hidden = path(root, "p:sld")?.attrs.show === "0";
    return { index: i + 1, part, layout: layoutName, hidden, shapes };
  });
  return { slideW, slideH, slides };
}
