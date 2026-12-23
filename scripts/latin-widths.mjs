// Print the advance widths of printable ASCII (1/1000 em) of a TrueType/OpenType font, in the row format of
// src/engine/latin-widths.ts (#884). No dependencies.
//   node scripts/latin-widths.mjs <font.ttf|.otf|.ttc> [index in the .ttc, default 0]
import { readFileSync } from "node:fs";

const [file, idx = "0"] = process.argv.slice(2);
if (!file) { console.error("usage: node scripts/latin-widths.mjs <font.ttf|.otf|.ttc> [index]"); process.exit(1); }
const b = readFileSync(file);
const base = b.toString("latin1", 0, 4) === "ttcf" ? b.readUInt32BE(12 + 4 * Number(idx)) : 0;
const table = {};
for (let i = 0, n = b.readUInt16BE(base + 4); i < n; i++) {
  const r = base + 12 + 16 * i;
  table[b.toString("latin1", r, r + 4)] = b.readUInt32BE(r + 8);
}
const upm = b.readUInt16BE(table.head + 18);
const nHm = b.readUInt16BE(table.hhea + 34);

// The Windows Unicode BMP cmap (platform 3, format 4).
let sub = -1;
for (let i = 0, n = b.readUInt16BE(table.cmap + 2); i < n; i++) {
  const r = table.cmap + 4 + 8 * i, at = table.cmap + b.readUInt32BE(r + 4);
  if (b.readUInt16BE(r) === 3 && b.readUInt16BE(at) === 4) sub = at;
}
if (sub < 0) { console.error("no Windows Unicode cmap (format 4)"); process.exit(1); }
const segX2 = b.readUInt16BE(sub + 6);
function glyph(ch) {
  for (let j = 0; j < segX2; j += 2) {
    if (b.readUInt16BE(sub + 14 + j) < ch) continue;
    const start = b.readUInt16BE(sub + 16 + segX2 + j);
    if (start > ch) return 0;
    const delta = b.readUInt16BE(sub + 16 + 2 * segX2 + j), roAt = sub + 16 + 3 * segX2 + j, ro = b.readUInt16BE(roAt);
    const g = ro === 0 ? ch : b.readUInt16BE(roAt + ro + 2 * (ch - start));
    return ro !== 0 && g === 0 ? 0 : (g + delta) & 0xffff;
  }
  return 0;
}
const row = [];
for (let ch = 0x20; ch < 0x7f; ch++) row.push(Math.round((b.readUInt16BE(table.hmtx + 4 * Math.min(glyph(ch), nHm - 1)) * 1000) / upm));
console.log(row.join(" "));
