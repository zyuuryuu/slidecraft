/**
 * pptx-structure.mjs — tier 1 for PPTX: read the deck as TEXT (no rendering, no image tokens).
 * extractDeck() gives every slide's shapes with absolute boxes (inches, group transforms and
 * placeholder inheritance from layout → master resolved), text and explicit font sizes.
 */
import { readZip } from "./zip.mjs";
import { parseXml, child, findAll, path } from "./xml.mjs";
import { themeColors, backgroundOf, shapeFill, textColor } from "./pptx-color.mjs";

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

/** A layout/master part: placeholder boxes keyed "idx:N" / "type:T", static shapes (solid fill and/or fixed text), background. */
function partInfo(files, part, theme) {
  const map = new Map();
  const pt = new Map(); // same keys → the placeholder's level-1 default size (lstStyle), when it declares one
  const deco = [];
  if (!part || !files.has(part)) return { map, pt, deco, bg: undefined };
  const master = part.includes("slideMaster");
  const el = path(parseXml(dec(files.get(part))), master ? "p:sldMaster" : "p:sldLayout");
  if (master) { // master text styles: the last fallback for title / body placeholders
    const lvl1 = (style) => sizeOf(path(el, "p:txStyles", style, "a:lvl1pPr", "a:defRPr"));
    for (const [k, v] of [["type:title", lvl1("p:titleStyle")], ["style:body", lvl1("p:bodyStyle")]]) if (v) pt.set(k, v);
  }
  const tree = path(el, "p:cSld", "p:spTree");
  for (const sp of findAll(tree, "p:sp")) {
    const ph = findAll(sp, "p:ph")[0];
    const box = xfrmBox(path(sp, "p:spPr", "a:xfrm"));
    if (!box) continue;
    if (!ph) {
      const fill = shapeFill(sp, theme);
      const text = textOf(path(sp, "p:txBody")).text;
      if (fill || text) deco.push({ box: mapIn(box), fill: fill ?? null, ...(text ? { text } : {}) });
      continue;
    }
    const lst = path(sp, "p:txBody", "a:lstStyle");
    const size = sizeOf(path(lst, "a:lvl1pPr", "a:defRPr")) ?? sizeOf(path(lst, "a:defPPr", "a:defRPr"));
    for (const k of [ph.attrs.idx !== undefined ? `idx:${ph.attrs.idx}` : null, `type:${ph.attrs.type ?? "body"}`]) {
      if (!k) continue;
      map.set(k, box);
      if (size) pt.set(k, size);
    }
  }
  return { map, pt, deco, bg: backgroundOf(el, theme) };
}

/** a:defRPr / a:rPr sz (hundredths of a point) → pt, or null. */
const sizeOf = (rPr) => (rPr?.attrs.sz ? +rPr.attrs.sz / 100 : null);

function textOf(txBody) {
  if (!txBody) return { text: "", paras: 0, sizes: [], autofit: null, inset: null, wrap: true };
  const paras = findAll(txBody, "a:p");
  const lines = paras.map((p) => findAll(p, "a:t").map((t) => t.text).join(""));
  const sizes = [...findAll(txBody, "a:rPr"), ...findAll(txBody, "a:endParaRPr"), ...findAll(txBody, "a:defRPr")]
    .map((r) => +r.attrs.sz).filter((n) => n > 0).map((n) => n / 100);
  const bodyPr = child(txBody, "a:bodyPr");
  const norm = child(bodyPr, "a:normAutofit");
  const autofit = norm ? `norm${norm.attrs.fontScale ? `:${+norm.attrs.fontScale / 1000}%` : ""}` : child(bodyPr, "a:spAutoFit") ? "shape" : null;
  // text insets (inches); OOXML defaults are 0.1in left/right, 0.05in top/bottom
  const ins = (k, d) => (bodyPr?.attrs[k] !== undefined ? +bodyPr.attrs[k] : d) / EMU_PER_IN;
  const inset = { x: r2(ins("lIns", 91440) + ins("rIns", 91440)), y: r2(ins("tIns", 45720) + ins("bIns", 45720)) };
  return { text: lines.filter((l) => l.length).join("\n"), paras: paras.length, sizes, autofit, inset, wrap: bodyPr?.attrs.wrap !== "none" };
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
        out.push({ id: g?.attrs.id ?? "?", name: g?.attrs.name ?? "", kind: "figure", ph: null, box: mapIn(map(box)), inherited: false, group: 0, text: "", paras: 0, sizes: [], autofit: null, inset: null, wrap: true, fill: undefined, color: null });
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
      // size the text gets when its runs carry none (inherited); sizes stays the slide's own (golden views print it)
      baseSize: ph && kind === "shape" ? ctx.lookupPt(ph) : null,
      fill: c.name === "p:sp" ? shapeFill(c, ctx.theme) : c.name === "p:pic" ? "pic" : undefined,
      color: textColor(child(c, "p:txBody"), ctx.theme),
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
  const themePart = [...presRels.values()].find((r) => r.type.endsWith("/theme"))?.target;
  const theme = themePart && files.has(themePart) ? themeColors(parseXml(dec(files.get(themePart)))) : {};
  const ids = findAll(child(pres, "p:sldIdLst"), "p:sldId");
  const slides = ids.map((sid, i) => {
    const part = presRels.get(sid.attrs["r:id"])?.target;
    const rels = relsOf(files, part);
    const layoutPart = [...rels.values()].find((r) => r.type.endsWith("/slideLayout"))?.target;
    const masterPart = layoutPart ? [...relsOf(files, layoutPart).values()].find((r) => r.type.endsWith("/slideMaster"))?.target : undefined;
    const layI = partInfo(files, layoutPart, theme), masI = partInfo(files, masterPart, theme);
    const lookupPh = (ph) => {
      const keys = [ph.attrs.idx !== undefined ? `idx:${ph.attrs.idx}` : null, `type:${ph.attrs.type ?? "body"}`].filter(Boolean);
      for (const m of [layI.map, masI.map]) for (const k of keys) if (m.has(k)) return m.get(k);
      return null;
    };
    // inherited level-1 size: layout placeholder → master placeholder → master title/body text style
    // (the layout placeholder is the one matched by idx when there is one, else by type; the master's by type)
    const lookupPt = (ph) => {
      const type = ph.attrs.type ?? "body";
      const idx = ph.attrs.idx !== undefined ? `idx:${ph.attrs.idx}` : null;
      const lk = idx && layI.map.has(idx) ? idx : `type:${type}`;
      const title = type === "title" || type === "ctrTitle";
      return layI.pt.get(lk) ?? masI.pt.get(title ? "type:title" : `type:${type}`) ?? masI.pt.get(title ? "type:title" : "style:body") ?? null;
    };
    const root = parseXml(dec(files.get(part)));
    const tree = path(root, "p:sld", "p:cSld", "p:spTree");
    const shapes = [];
    walk(tree, (b) => b, { lookupPh, lookupPt, theme }, shapes);
    const own = backgroundOf(path(root, "p:sld"), theme);
    // first declared background wins (slide → layout → master); null = not a solid colour (unknown)
    const declared = [own, layI.bg, masI.bg].find((b) => b !== undefined);
    const background = declared === undefined ? (theme.lt1 ?? "FFFFFF") : declared;
    const decorations = [...masI.deco, ...layI.deco]; // drawn under the slide's shapes, master first
    const layoutName = layoutPart ? path(parseXml(dec(files.get(layoutPart))), "p:sldLayout", "p:cSld")?.attrs.name ?? "" : "";
    const hidden = path(root, "p:sld")?.attrs.show === "0";
    return { index: i + 1, part, layout: layoutName, hidden, shapes, background, decorations };
  });
  return { slideW, slideH, slides };
}
