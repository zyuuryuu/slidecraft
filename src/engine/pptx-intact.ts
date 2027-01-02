/**
 * pptx-intact.ts — #1339: is this .pptx whole? JSZip does not compare an entry with the checksum (CRC-32) the ZIP keeps
 * for it, so a template with a wrong byte (a base64 copied wrongly, a broken download) used to be taken in without a word
 * and went, unread, into an export PowerPoint cannot open. Asked where a template comes IN (MCP newProject, the app's
 * import) — not by loadTemplate: a saved .scft must stay openable. JSZip's own `checkCRC32` unpacks everything into
 * memory at once; here each entry is streamed and nothing is kept (zip-safe.ts).
 */
import type JSZip from "jszip";
import { entryCrc32, loadZipSafe, readEntryString, ZIP_LIMITS } from "./zip-safe";

/** `part`: the entry that is broken or missing; absent = the file as a whole is not a readable ZIP. */
export class DamagedPptxError extends Error {
  readonly part: string | undefined;
  constructor(part?: string) {
    super(`ファイルが壊れています${part ? `（${part}）` : ""}`);
    this.name = "DamagedPptxError";
    this.part = part;
  }
}

const ROOT_RELS = "_rels/.rels";
const CONTENT_TYPES = "[Content_Types].xml";
/** Unpacked bytes checked at most; what is left after that is not looked at (a huge file is no reason to refuse it). */
const CHECK_BYTES = 512 * 1024 * 1024;

const isXml = (name: string): boolean => /\.(xml|rels)$/i.test(name);

/** Throws DamagedPptxError when an entry does not match its checksum, or the package does not lead to its presentation. */
export async function assertIntactPptx(bytes: ArrayBuffer | Uint8Array, budget = CHECK_BYTES): Promise<void> {
  if (bytes.byteLength > ZIP_LIMITS.templatePptx) return; // loadTemplate says why (also for too many entries)
  const zip = await loadZipSafe(bytes, { maxEntries: Infinity }).catch(() => { throw new DamagedPptxError(); });
  const entries = Object.values(zip.files).filter((f) => !f.dir);
  entries.sort((a, b) => Number(isXml(b.name)) - Number(isXml(a.name))); // the budget goes to the structure first
  let left = budget;
  for (const f of entries) {
    const got = await entryCrc32(f, left).catch(() => { throw new DamagedPptxError(f.name); });
    if (!got) break;
    if (!got.matches) throw new DamagedPptxError(f.name);
    left -= got.size;
  }
  if (!zip.file(CONTENT_TYPES)) throw new DamagedPptxError(CONTENT_TYPES);
  if (!(await leadsToPresentation(zip))) throw new DamagedPptxError(ROOT_RELS);
}

/** PowerPoint opens the part that _rels/.rels names as the "officeDocument". */
async function leadsToPresentation(zip: JSZip): Promise<boolean> {
  const rels = await readEntryString(zip, ROOT_RELS, ZIP_LIMITS.xmlEntry);
  const rel = (rels.match(/<(?:\w+:)?Relationship\b[^>]*>/g) ?? []).find((r) => /\bType=["'][^"']*\/officeDocument["']/.test(r));
  const target = rel?.match(/\bTarget=["']\/?([^"']+)["']/)?.[1].toLowerCase();
  return !!target && Object.keys(zip.files).some((n) => n.toLowerCase() === target);
}
