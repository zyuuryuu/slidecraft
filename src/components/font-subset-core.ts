/**
 * font-subset-core.ts — the harfbuzz (hb-subset) calls that cut a font down to the glyphs a text needs,
 * given an ALREADY-instantiated harfbuzz-subset.wasm (#833). Split out of font-subsetter.ts so the two
 * hosts share ONE subsetting meaning (R8) and differ only in how they load the wasm:
 *  - font-subsetter.ts: Vite's `?init` import (WebView export, dev server, vitest) — async;
 *  - mcp/font-subset-node.ts: the wasm file read from disk and instantiated synchronously (the MCP
 *    server's esbuild bundle has no `?init`, and its page assembly is synchronous).
 * No DOM / no fetch / no Vite-only import here, so both can use it. Synchronous: every harfbuzz call is a
 * plain C-ABI export.
 */

// HB_MEMORY_MODE_WRITABLE (harfbuzz's hb-blob.h) — the wasm heap copy we hand to hb_blob_create
// may be mutated/freed by harfbuzz itself.
const HB_MEMORY_MODE_WRITABLE = 2;
// HB_SUBSET_SETS_LAYOUT_FEATURE_TAG (harfbuzz's hb-subset.h) — used to keep all OpenType layout
// features (equivalent to hb-subset CLI's `--font-features=*`).
const HB_SUBSET_SETS_LAYOUT_FEATURE_TAG = 6;

/** 4-byte OpenType tag → the uint32 harfbuzz's C API expects (e.g. hb_tag_t HB_TAG('w','g','h','t')). */
function hbTag(tag: string): number {
  return tag.split("").reduce((acc, ch) => (acc << 8) + ch.charCodeAt(0), 0);
}

export interface HbExports {
  memory: WebAssembly.Memory;
  malloc(size: number): number;
  free(ptr: number): void;
  hb_blob_create(data: number, length: number, mode: number, userData: number, destroy: number): number;
  hb_blob_destroy(blob: number): void;
  hb_blob_get_data(blob: number, length: number): number;
  hb_blob_get_length(blob: number): number;
  hb_face_create(blob: number, index: number): number;
  hb_face_destroy(face: number): void;
  hb_face_reference_blob(face: number): number;
  hb_subset_input_create_or_fail(): number;
  hb_subset_input_destroy(input: number): void;
  hb_subset_input_set(input: number, setType: number): number;
  hb_subset_input_unicode_set(input: number): number;
  hb_set_clear(set: number): void;
  hb_set_invert(set: number): void;
  hb_set_add(set: number, value: number): void;
  hb_subset_input_pin_axis_location(input: number, face: number, axisTag: number, value: number): number;
  hb_subset_or_fail(face: number, input: number): number;
}

export interface SubsetOptions {
  /** Pin a variable font's `wght` axis to this value (e.g. 400 for Regular, 700 for Bold) before
   *  subsetting, so the result is a static-weight font instead of inheriting whatever instance the
   *  source font defaults to. Ignored (harmless) if the source font isn't a variable font / has no
   *  `wght` axis. */
  wght?: number;
}


/** Subset `sourceFont` down to the glyphs required to render `text`, returned as raw sfnt (TTF) bytes
 *  (no WOFF2 — see font-subsetter.ts). Throws only on a structurally-invalid source font — never on
 *  characters in `text` that the font doesn't contain (those are simply excluded from the result).
 *  Without `opts.wght` a variable font stays variable (every weight, one face). */
export function subsetWithHarfbuzz(hb: HbExports, sourceFont: Uint8Array, text: string, opts: SubsetOptions = {}): Uint8Array {
  const heap = () => new Uint8Array(hb.memory.buffer);

  const fontPtr = hb.malloc(sourceFont.byteLength);
  heap().set(sourceFont, fontPtr);
  const blob = hb.hb_blob_create(fontPtr, sourceFont.byteLength, HB_MEMORY_MODE_WRITABLE, 0, 0);
  const face = hb.hb_face_create(blob, 0);
  hb.hb_blob_destroy(blob);

  const input = hb.hb_subset_input_create_or_fail();
  if (input === 0) {
    hb.hb_face_destroy(face);
    hb.free(fontPtr);
    throw new Error("hb_subset_input_create_or_fail returned 0 (harfbuzz init failure)");
  }

  if (opts.wght != null) {
    hb.hb_subset_input_pin_axis_location(input, face, hbTag("wght"), opts.wght);
  }

  // Keep every OpenType layout feature (ligatures, vertical forms, etc.) — equivalent to
  // hb-subset's `--font-features=*`.
  const layoutFeatures = hb.hb_subset_input_set(input, HB_SUBSET_SETS_LAYOUT_FEATURE_TAG);
  hb.hb_set_clear(layoutFeatures);
  hb.hb_set_invert(layoutFeatures);

  const unicodes = hb.hb_subset_input_unicode_set(input);
  for (const ch of text) hb.hb_set_add(unicodes, ch.codePointAt(0)!);

  let subsetFace = 0;
  let sfntBuffer: Uint8Array;
  try {
    subsetFace = hb.hb_subset_or_fail(face, input);
    if (subsetFace === 0) {
      throw new Error("hb_subset_or_fail returned 0 — source font may be corrupt or unsupported");
    }

    const resultBlob = hb.hb_face_reference_blob(subsetFace);
    try {
      const offset = hb.hb_blob_get_data(resultBlob, 0);
      const length = hb.hb_blob_get_length(resultBlob);
      if (length === 0) throw new Error("harfbuzz produced an empty subset blob");
      sfntBuffer = heap().slice(offset, offset + length);
    } finally {
      hb.hb_blob_destroy(resultBlob);
    }
  } finally {
    hb.hb_subset_input_destroy(input);
    if (subsetFace !== 0) hb.hb_face_destroy(subsetFace);
    hb.hb_face_destroy(face);
    hb.free(fontPtr);
  }

  return sfntBuffer;
}
