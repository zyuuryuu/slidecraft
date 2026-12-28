/**
 * master-consistency.ts — #99: keep the pages of a deck on ONE slide master where the template offers a choice.
 *
 * Masters of one template are often variants of the same set (velis: "Double Title" and "Single Title"). Picking each
 * page's layout on its own merits would mix them, and the title colour would change from page to page. So the master
 * the plain body pages use is the deck's home, and any other page moves to its layout there — but only to one that
 * serves the page as well. A template that keeps its covers on a master of their own has none at home, so they stay.
 *
 * A template with one master never gets past the first line. Pure (R2).
 */
import { pickLayout, type CatalogEntry, type LayoutCatalog } from "./template-catalog";

/** What the slide needs of a layout: body regions (undefined = no say) and picture frames for its images. */
export interface PageNeed { regions: number | undefined; images: number }

/** Can `home` stand in for `picked` with nothing lost (same kind of page, as many boxes, title, picture, extra rows)? */
function servesAsWell(home: CatalogEntry, picked: CatalogEntry, { regions, images }: PageNeed): boolean {
  const off = (e: CatalogEntry) => (regions === undefined ? 0 : Math.abs(e.bodyCount - regions));
  const pictures = (e: CatalogEntry) => e.placeholders.filter((p) => p.role === "picture").length;
  return home.role === picked.role
    && home.groupKind === picked.groupKind && home.groupCount === picked.groupCount
    && off(home) <= off(picked)
    && (home.hasTitle || !picked.hasTitle)
    && (home.hasSubtitle || !picked.hasSubtitle)
    && pictures(home) >= Math.min(pictures(picked), images)
    && (picked.fieldSlots ?? []).every((s) => home.fieldSlots?.some((h) => h.kind === s.kind));
}

/** The layout name `pick` chooses, moved to the deck's home master when that has an equal. */
export function pickOnHomeMaster(catalog: LayoutCatalog | undefined, need: PageNeed, pick: (c: LayoutCatalog | undefined) => string): string {
  const name = pick(catalog);
  if (!catalog?.some((e) => e.master)) return name;
  const picked = catalog.find((e) => e.name === name);
  const home = pickLayout(catalog, "content", 1);
  if (!picked || !home || picked.master === home.master) return name;
  const own = catalog.filter((e) => e.master === home.master);
  const there = pick(own);
  const entry = own.find((e) => e.name === there);
  return entry && servesAsWell(entry, picked, need) ? there : name;
}
