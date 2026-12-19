/**
 * xml.mjs — tiny non-validating XML → tree parser for OOXML parts (elements, attributes, text).
 * Namespace prefixes are kept as written ("p:sp"); OOXML producers use the canonical prefixes.
 */

/** @typedef {{ name: string, attrs: Record<string,string>, children: XmlNode[], text: string }} XmlNode */

const ENT = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const decode = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] ?? m));

/** @param {string} src @returns {XmlNode} a synthetic root whose children are the document elements */
export function parseXml(src) {
  const root = { name: "#root", attrs: {}, children: [], text: "" };
  const stack = [root];
  const re = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) { top.text += m[1]; continue; }
    if (m[6] !== undefined) { top.text += decode(m[6]); continue; }
    if (!m[3]) continue; // declaration / comment
    if (m[2] === "/") { if (stack.length > 1) stack.pop(); continue; }
    const attrs = {};
    for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decode(a[2] ?? a[3]);
    const node = { name: m[3], attrs, children: [], text: "" };
    top.children.push(node);
    if (m[5] !== "/") stack.push(node);
  }
  return root;
}

/** First direct child with this name. */
export const child = (n, name) => n?.children.find((c) => c.name === name);
/** All descendants (depth-first) with this name. */
export function findAll(n, name, out = []) {
  for (const c of n?.children ?? []) {
    if (c.name === name) out.push(c);
    findAll(c, name, out);
  }
  return out;
}
/** Follow a path of direct-child names. */
export const path = (n, ...names) => names.reduce((cur, nm) => child(cur, nm), n);
