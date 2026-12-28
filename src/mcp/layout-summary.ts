/**
 * layout-summary.ts — ADR-0051: a template's layouts as an AI needs them to choose one. A company template can bring
 * dozens of layouts; the raw catalog (every placeholder, every box in inches) cost ~700 tokens per layout. One line per
 * layout here, the raw entry of ONE layout on request (get_template_capabilities({layout})).
 */
import type { CatalogEntry, LayoutCatalog } from "../engine/template-catalog";

/** How to read `bodies` — said once beside the list, not on every row. */
export const LAYOUT_LEGEND = "bodies＝本文の枠ごとの「1 行の全角字数x行数」（書く順）。fields＝置き場のある行（callout=Takeaway: / source=Source: / kicker=Kicker:）。1 つの詳しい寸法は get_template_capabilities({layout})";

export interface LayoutSummary {
  name: string;
  role: string;
  bodies?: string[];
  subtitle?: true;
  noTitle?: true;
  group?: string;
  fields?: string[];
  master?: number;
}

export function summarizeLayout(e: CatalogEntry): LayoutSummary {
  const bodies = e.placeholders.filter((p) => p.role === "body").sort((a, b) => a.order - b.order).map((p) => `${p.charsPerLine}x${p.maxLines}`);
  return {
    name: e.name,
    role: e.role,
    ...(bodies.length ? { bodies } : {}),
    ...(e.hasSubtitle ? { subtitle: true as const } : {}),
    ...(e.hasTitle ? {} : { noTitle: true as const }),
    ...(e.groupKind ? { group: `${e.groupKind}x${e.groupCount ?? 1}` } : {}),
    ...(e.fieldSlots?.length ? { fields: e.fieldSlots.map((f) => f.kind) } : {}),
    ...(e.master ? { master: e.master } : {}),
  };
}

export const summarizeLayouts = (catalog: LayoutCatalog): LayoutSummary[] => catalog.map(summarizeLayout);

/** The raw entry (placeholders and boxes) of one layout, without what only the engine uses. */
export function layoutDetail(e: CatalogEntry) {
  return { ...e, stack: undefined, placeholders: e.placeholders.map((p) => ({ ...p, style: undefined })) };
}
