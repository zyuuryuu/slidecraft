/**
 * slide-masters.ts — #99: which slide master (and theme) each layout belongs to, and what a page takes from it.
 *
 * A company template may hold several masters (one for covers, one for body pages …), each with its own theme, text
 * styles, background and logos. A layout names its master in its .rels, a master names its theme the same way. The
 * loader reads the PRIMARY master into TemplateData; a layout of any other master carries that master's values in
 * `LayoutInfo.master`. A template with one master has no such field, so nothing about it changes.
 *
 * Pure (R2).
 */
import type JSZip from "jszip";
import { readEntryString, ZIP_LIMITS } from "./zip-safe";
import type { LayoutInfo, MasterData } from "./template-loader";

export interface MasterPart {
  no: number; // slideMaster${no}.xml
  themePath: string;
}

const MASTER_DIR = "ppt/slideMasters";
export const masterPath = (no: number): string => `${MASTER_DIR}/slideMaster${no}.xml`;
export const masterRelsPath = (no: number): string => `${MASTER_DIR}/_rels/slideMaster${no}.xml.rels`;

/** The template's masters, the primary first: slideMaster1, or the lowest number when there is no slideMaster1. */
export async function listMasters(zip: JSZip): Promise<MasterPart[]> {
  const nos = Object.keys(zip.files)
    .flatMap((p) => p.match(/^ppt\/slideMasters\/slideMaster(\d+)\.xml$/)?.[1] ?? [])
    .map(Number)
    .sort((a, b) => a - b);
  // One master: theme1.xml, the part the template tools (adjust, colours, re-make) read and write as well.
  if (nos.length < 2) return [{ no: nos[0] ?? 1, themePath: "ppt/theme/theme1.xml" }];
  return Promise.all(nos.map(async (no) => {
    const theme = (await readEntryString(zip, masterRelsPath(no), ZIP_LIMITS.xmlEntry)).match(/theme\/(theme\d+\.xml)"/)?.[1];
    return { no, themePath: `ppt/theme/${theme ?? "theme1.xml"}` };
  }));
}

/** The themes the slide masters use, the primary master's first (a theme only the notes use is not listed). */
export async function masterThemes(zip: JSZip): Promise<string[]> {
  return [...new Set((await listMasters(zip)).map((m) => m.themePath))].filter((p) => zip.file(p));
}

/** The master a layout's .rels names, or undefined (a broken .rels → the caller keeps the primary). */
export function masterNoOf(layoutRels: string): number | undefined {
  const no = layoutRels.match(/slideMasters\/slideMaster(\d+)\.xml"/)?.[1];
  return no ? Number(no) : undefined;
}

/**
 * Slides name their layout, and the first layout of a name wins. Masters are often copies of each other, so the same
 * names come up again; a layout of another master gets " (2)", " (3)" … to stay within reach. Names that are unique,
 * and every name of the primary master, are left as they are (existing decks keep their layouts).
 */
export function nameApart(layouts: readonly LayoutInfo[]): void {
  const taken = new Set(layouts.map((l) => l.name));
  const seen = new Set(layouts.filter((l) => !l.master).map((l) => l.name));
  for (const l of layouts) {
    if (!l.master) continue;
    if (seen.has(l.name)) {
      let n = 2;
      while (taken.has(`${l.name} (${n})`)) n++;
      l.name = `${l.name} (${n})`;
      taken.add(l.name);
    }
    seen.add(l.name);
  }
}

type OnMaster = Pick<LayoutInfo, "master" | "recolored" | "hidesMasterShapes">;

/** What a layout changes about the page it is drawn on: its own master's values (#99), in its own
 *  colour mapping (#1188), and none of the master's shapes
 *  when it says so (#1135, showMasterSp="0"; the background still shows). undefined = the primary master as it is. */
export function masterOverrides(layout: OnMaster | undefined): Partial<MasterData> | undefined {
  const own = layout?.recolored ?? layout?.master;
  if (!layout?.hidesMasterShapes) return own;
  return { ...own, masterDecorations: [], masterImages: [], masterStaticTexts: [] };
}

/** What a page on `layout` takes from its master and theme: the layout's own master, else the template's primary. */
export function masterFor(primary: MasterData, layout: OnMaster | undefined): MasterData {
  const own = masterOverrides(layout);
  return own ? { ...primary, ...own } : primary;
}
