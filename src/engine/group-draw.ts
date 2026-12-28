/**
 * group-draw.ts — #1109: a card / step / KPI / comparison slide on a template with NO layout for it.
 *
 * Such a slide used to fall back to plain columns: no card, no order, and every item past the 2nd column was lost.
 * Now it takes a one-body layout (template-loader.autoSelectLayout, through `drawsGroups`) and its items are drawn in
 * that body box by the ```layout block painter: native, editable shapes in the theme's colours and typefaces (ADR-0044).
 *
 * `drawnSlide` rewrites the slide only for the consumers that DRAW it (preview, export, diagnostics, all through this one
 * function, R8). The stored slide, its Markdown and the editor's fields keep the items as written. A slide it does not
 * apply to comes back as the same object, so a template that has the layout is untouched. Pure (R2).
 */
import { columnsAsGroups } from "./col-groups";
import { drawsGroups } from "./figure-placement";
import { sectionedSlide } from "./body-sections";
import { withFootNotes } from "./foot-notes";
import { itemBody, readGroupItem } from "./group-form";
import { splitHeadingIcon } from "./group-overlay";
import { isGroupedLayout } from "./group-layout";
import { FILL } from "./body-balance";
import { HEAD_TO_TITLE } from "./panel-settle";
import { titlePtOf } from "./panel-heads";
import { STEP_SCALE } from "./layout-block-flex";
import { readsBadly } from "./layout-block-lines";
import { kpiValueIndex } from "./kpi-value-line";
import { withNumberHeadings } from "./number-heading";
import { beforeAfterRole, takesMark } from "./md-separators";
import { planLayoutBlock, contrastRatio, issueRule, layoutBlockBasePt, layoutBlockBox, layoutColorHex, type LayoutBlockPlan } from "./layout-block-paint";
import type { Laid } from "./layout-block-flex";
import { encodeText, LAYOUT_LANG } from "./layout-block-parse";
import { LUCIDE_ICONS } from "./lucide-icons";
import type { InlineSegment, Paragraph, SlideIR } from "./slide-schema";
import type { LayoutInfo } from "./template-loader";
import { bodyPlaceholders } from "./visual-placement";

type Kind = "card" | "step" | "kpi" | "compare" | "beforeAfter";
type Step = "small" | "medium" | "large" | "1.5em" | "x-large" | "xx-large" | "xxx-large";
interface Item { icon?: string; heading: InlineSegment[]; number?: string; value?: InlineSegment[]; body: Paragraph[]; current: boolean }
/** One way to draw the items: how many stand in a row (0 = one per line, heading left and text right) and the sizes. */
interface Look { cols: number; head: Step; text: Step; value: Step; pad: number; /** more room above, below and between the texts */ airy?: boolean; /** the numbers' colour, as CSS */ ink?: string }

const isItem = (idx: string) => /^[1-9]$/.test(idx);
const itemsOf = (slide: SlideIR) => slide.placeholders.filter((p) => isItem(p.idx)).sort((a, b) => Number(a.idx) - Number(b.idx));

// ── Reading the items ──

/** The diagram icons (icon-catalog) a heading may name → the closest one the block painter has. */
const ICONS: Record<string, string> = {
  router: "cpu", switch: "cpu", firewall: "shield", client: "monitor", internet: "globe", load_balancer: "layers",
  wireless_ap: "globe", storage: "database", printer: "file-text", vpn: "lock",
};
const NUMBERED = /^\s*(?:step\s*)?(\d{1,2})\s*[.．、:：)）]\s*/i;
const hasText = (p: Paragraph) => p.segments.some((s) => s.text.trim() !== "");

function readItem(kind: Kind, idx: string, paragraphs: Paragraph[], currentSteps: readonly number[]): Item {
  const current = takesMark(kind) && currentSteps.includes(Number(idx));
  if (!readGroupItem(kind, paragraphs)) return { heading: [], body: paragraphs.filter(hasText), current }; // two headings: all of it, in order
  const first = paragraphs[0]?.heading ? paragraphs[0] : undefined;
  const split = first && splitHeadingIcon(first);
  let heading = (split ? split.paragraph : first)?.segments ?? [];
  const numbered = kind === "step" ? NUMBERED.exec(heading[0]?.text ?? "") : null;
  if (numbered) heading = [{ ...heading[0], text: heading[0].text.slice(numbered[0].length) }, ...heading.slice(1)];
  const under = first ? paragraphs.slice(1) : paragraphs;
  const value = kind === "kpi" ? under[kpiValueIndex(under)] : undefined;
  return {
    ...(split ? { icon: LUCIDE_ICONS[split.icon] ? split.icon : ICONS[split.icon] ?? "info" } : {}),
    ...(numbered ? { number: numbered[1] } : {}),
    heading, ...(value && hasText(value) ? { value: value.segments } : {}),
    body: (itemBody(kind, paragraphs) ?? []).filter(hasText), current,
  };
}

// ── Writing the block ──

const div = (style: string, ...kids: string[]) => `<div style="${style}">${kids.join("")}</div>`;
const inline = (segs: readonly InlineSegment[]) => segs.map((s) => {
  const text = encodeText(s.text);
  const bold = s.bold ? `<strong>${text}</strong>` : text;
  return s.italic ? `<em>${bold}</em>` : bold;
}).join("");
const tint = (pct: number) => `color-mix(in srgb, var(--accent1) ${pct}%, white)`;
const CARD_TINT = 12;
const column = (gap: number) => `display:flex; flex-direction:column; gap:${gap}px`;

function bodyHtml(body: readonly Paragraph[], size: Step, align = ""): string {
  const listed = body.filter((p) => p.bullet).length > 1;
  let n = 0;
  return body.map((p) => {
    if (p.heading) return `<h3 style="font-size:${size}${align}">${inline(p.segments)}</h3>`;
    const mark = !listed || !p.bullet ? "" : p.ordered ? `${++n}. ` : "・"; // layout-block-list hangs it
    const line = `<p style="font-size:${size}${align}">${mark}${inline(p.segments)}</p>`;
    return listed && p.level ? div(`padding:0 0 0 ${p.level * 20}px`, line) : line;
  }).join("");
}

const headingHtml = (it: Item, look: Look, style = "") => (it.heading.length ? `<h3 style="font-size:${look.head}${style}">${inline(it.heading)}</h3>` : "");
const iconHtml = (it: Item) => (it.icon ? `<icon name="${it.icon}" style="color:var(--accent1); width:40px"/>` : "");
const badge = (n: string) => div("background:var(--accent1); border-radius:22px; width:44px; height:44px; display:flex; flex-direction:column; justify-content:center", `<h3 style="font-size:medium; text-align:center">${n}</h3>`);

/** A page with little text: the room goes between the texts of the cards, not under them. */
const AIRY = { pad: 32, gap: 22, room: 1.05 };
const padding = (look: Look) => `padding:${look.airy ? `${AIRY.pad}px ${look.pad}px` : `${look.pad}px`}`;

/** One item as a card. */
function cardHtml(kind: Kind, it: Item, i: number, look: Look, marked: boolean): string {
  const card = `flex:1; background:${tint(CARD_TINT)}; border-radius:10px${it.current ? "; border:3px solid var(--accent1)" : ""}`;
  const pad = padding(look), gap = (px: number) => column(look.airy ? AIRY.gap : px);
  if (kind === "kpi") {
    const center = "; text-align:center";
    return div(`${card}; ${pad}; ${gap(8)}; justify-content:center`,
      it.icon ? div("display:flex; justify-content:center", iconHtml(it)) : "",
      it.heading.length ? `<p style="font-size:${look.head}${center}">${inline(it.heading)}</p>` : "",
      it.value ? `<h2 style="font-size:${look.value}${center}${look.ink ?? ""}">${inline(it.value)}</h2>` : "", bodyHtml(it.body, look.text, center));
  }
  if (kind === "compare" || kind === "beforeAfter") {
    // The strong band is the "after", the marked option, or — with none marked — every option.
    const pale = kind === "beforeAfter" ? i === 0 : marked && !it.current;
    const name = it.heading.length ? headingHtml(it, look, "; text-align:center") : kind === "beforeAfter" ? `<h3 style="font-size:${look.head}; text-align:center">${beforeAfterRole(i + 1) === "before" ? "Before" : "After"}</h3>` : "";
    return div(`${card}; ${column(0)}`,
      name && div(`background:${pale ? tint(35) : "var(--accent1)"}; border-radius:10px; padding:10px 16px`, name),
      div(`${pad}; ${gap(10)}`, iconHtml(it), bodyHtml(it.body, look.text)));
  }
  const top = kind === "step" ? div("display:flex; gap:12px; align-items:center", badge(it.number ?? String(i + 1)), iconHtml(it), div("flex:1", headingHtml(it, look))) : iconHtml(it) + headingHtml(it, look);
  return div(`${card}; ${pad}; ${gap(12)}`, top, bodyHtml(it.body, look.text));
}

/** One item as a full-width line: its heading (and KPI value) on the left, its text on the right. */
function lineHtml(kind: Kind, it: Item, i: number, look: Look): string {
  const lead = kind === "step" ? badge(it.number ?? String(i + 1)) : iconHtml(it);
  const value = it.value ? `<h2 style="font-size:${look.head}${look.ink ?? ""}">${inline(it.value)}</h2>` : "";
  return div(`flex:1; background:${tint(CARD_TINT)}; border-radius:10px; ${padding(look)}; display:flex; gap:20px; align-items:center${it.current ? "; border:3px solid var(--accent1)" : ""}`,
    lead, div("flex:2", headingHtml(it, look)), value && div("flex:1", value), div(`flex:5; ${column(4)}`, bodyHtml(it.body, look.text)));
}

/** The block; `size` = the style that sets its height ("" = as tall as its text). */
function blockHtml(kind: Kind, items: readonly Item[], look: Look, size: string): string {
  if (look.cols === 0) return div(`${size}${column(12)}`, ...items.map((it, i) => lineHtml(kind, it, i, look)));
  const arrows = (kind === "step" || kind === "beforeAfter") && look.cols >= items.length;
  const rows: string[] = [];
  for (let r = 0; r < items.length; r += look.cols) {
    const cells = items.slice(r, r + look.cols).map((it, k) => cardHtml(kind, it, r + k, look, items.some((x) => x.current)));
    while (rows.length > 0 && cells.length < look.cols) cells.push(div("flex:1")); // the last row keeps the column width
    const arrow = div(`${column(0)}; justify-content:center`, '<icon name="arrow-right" style="color:var(--accent1); width:28px"/>');
    rows.push(div(`flex:1; display:flex; gap:${arrows ? 8 : 16}px`, cells.join(arrows ? arrow : "")));
  }
  return div(`${size}${column(16)}`, ...rows);
}

/** The looks to try, roomiest first. A KPI row starts with its numbers three times the text: they are the page. */
function looks(kind: Kind, n: number): Look[] {
  const wide = n <= 5 ? [n] : [];
  const grid = n >= 7 ? [4, 3] : n >= 5 ? [3] : n === 4 ? [2] : [];
  const lines = n <= 6 ? [0] : [];
  const sizes: Omit<Look, "cols">[] = [
    { head: "large", text: "medium", value: "xx-large", pad: 20 },
    { head: "medium", text: "small", value: "x-large", pad: 16 },
  ];
  const tight: Omit<Look, "cols"> = { head: "medium", text: "small", value: "large", pad: 8 };
  const hero: Look[] = kind === "kpi" && n <= 4 ? [{ cols: n, head: "large", text: "medium", value: "xxx-large", pad: 24 }] : [];
  return [...hero, ...sizes.flatMap((s) => [...wide, ...grid, ...lines].map((cols) => ({ ...s, cols }))), ...[...wide, ...grid, ...lines].map((cols) => ({ ...tight, cols }))];
}

/** KPI numbers take the template's main colour where it reads on the card it tints (WCAG's 3:1 for large text). */
function numberInk(themeColors: Record<string, string> | undefined): string {
  if (!themeColors?.accent1) return "";
  const [ink, card] = [{ token: "accent1" }, { token: "accent1", mix: { pct: CARD_TINT, with: "white" } }].map((c) => layoutColorHex(c, themeColors));
  return contrastRatio(ink, card) >= 3 ? "; color:var(--accent1)" : "";
}

const PX_PER_IN = 96;
const ROOM = 1.15; // the height of the cards, in heights of their text
const heightOf = (plan: LayoutBlockPlan) => plan.laid.kids[0]?.h ?? 0;
const fits = (plan: LayoutBlockPlan, h: number) => heightOf(plan) <= h && !plan.issues.some((i) => issueRule(i) !== "layout-block-unsupported");
/** Big numbers stay on one line, with room to spare (a machine without the template's typeface draws them wider), and so
 *  do short headings. */
function readsWell(l: Laid): boolean {
  if (l.node.t !== "text") return l.kids.every(readsWell);
  const lines = l.lines ?? [];
  if (l.node.tag === "h2") return lines.length <= 1 && l.natW * 1.12 <= l.w;
  return l.node.tag !== "h3" || lines.length <= 1 || [...l.node.text].length > 8;
}

/** How badly the texts of the cards break: 2 for a cut word, 1 for a line more than plain wrapping needs. */
const badBreaks = (l: Laid): number => (l.node.t === "text" ? (readsBadly((l.lines ?? []).join(""), l.lines ?? []) ? 2 : Number(!!l.longer)) : l.kids.reduce((n, k) => n + badBreaks(k), 0));
const NARROW_PAD = 0.7; // of the look's own padding

/** Cards of a comparison, KPIs and steps whose text leaves the body emptier than FILL are read with text 1.25 times as
 *  large, as on the bundled templates (panel-settle, MAX_ENLARGE); the numbers of a KPI are large already. Plain cards are not. */
const ENLARGED: Partial<Record<Step, Step>> = { medium: "large", large: "1.5em" };
const enlarged = (kind: Kind, look: Look): Look | undefined =>
  kind !== "card" && ENLARGED[look.head] && look.text === "medium" ? { ...look, head: ENLARGED[look.head]!, text: "large" } : undefined;
const lineCounts = (l: Laid): number[] => (l.node.t === "text" ? [l.lines?.length ?? 0] : l.kids.flatMap(lineCounts));

/** The slide as it is DRAWN on `layout`: its items as one ```layout block in the only body box, or the slide itself.
 *  `themeColors` only colours it: a caller that reads places alone may leave it out. */
export function drawnSlide(stored: SlideIR, layout: LayoutInfo | undefined, themeColors?: Record<string, string>): SlideIR {
  if (!layout) return stored;
  const slide = sectionedSlide(withNumberHeadings(withFootNotes(columnsAsGroups(stored, layout))), layout); // notes under the body, and long text in sections
  if (!drawsGroups(slide, []) || isGroupedLayout(layout)) return slide;
  const bodies = bodyPlaceholders(layout.placeholders);
  if (bodies.length !== 1 || !(bodies[0].style.w > 0 && bodies[0].style.h > 0)) return slide;
  const kind = slide.groupKind as Kind; // drawsGroups: a repeated group
  const items = itemsOf(slide).map((p) => readItem(kind, p.idx, p.paragraphs, slide.currentSteps ?? []));
  const opts = { basePt: layoutBlockBasePt(bodies[0]), checkContrast: false };
  const box = layoutBlockBox(bodies[0]);
  const fullSize = (p: LayoutBlockPlan) => p.basePt >= opts.basePt; // an arrangement that needs no smaller text comes first
  const ink = kind === "kpi" ? numberInk(themeColors) : "";
  const plannedAs = (look: Look) => ({ look, plan: planLayoutBlock(blockHtml(kind, items, look, ""), box, opts) });
  const tried = looks(kind, items.length).map((l) => ({ ...l, ink })).map((look) => plannedAs(look));
  /** The same cards with less space beside the text, when that is what the words lack. */
  const narrower = (t: { look: Look; plan: LayoutBlockPlan }) => {
    const less = plannedAs({ ...t.look, pad: Math.round(t.look.pad * NARROW_PAD) });
    return fits(less.plan, box.h) && less.plan.basePt >= t.plan.basePt && badBreaks(less.plan.laid) < badBreaks(t.plan.laid) ? less : t;
  };
  const chosen = tried.find((t) => fits(t.plan, box.h) && fullSize(t.plan) && readsWell(t.plan.laid)) ?? tried.find((t) => fits(t.plan, box.h) && fullSize(t.plan)) ??
    tried.find((t) => fits(t.plan, box.h)) ?? tried[tried.length - 1]; // none fits: the review says so (layout-block-fit)
  const larger = (t: { look: Look; plan: LayoutBlockPlan }) => {
    const look = enlarged(kind, t.look);
    if (!look || heightOf(t.plan) > box.h * FILL || items.some((it) => it.body.some((p) => p.bullet && p.level))) return t;
    if (STEP_SCALE[look.head] * opts.basePt > titlePtOf(slide, layout) * HEAD_TO_TITLE) return t;
    const before = lineCounts(t.plan.laid), big = plannedAs(look);
    const same = lineCounts(big.plan.laid).every((n, i) => n <= before[i]);
    return same && fits(big.plan, box.h) && big.plan.basePt >= t.plan.basePt && readsWell(big.plan.laid) ? big : t;
  };
  const best = larger(chosen);
  const settled = badBreaks(best.plan.laid) > 0 ? narrower(best) : best;
  const airy = heightOf(settled.plan) <= box.h * FILL ? plannedAs({ ...settled.look, airy: true }) : settled;
  const { look, plan } = heightOf(airy.plan) <= box.h * FILL ? airy : settled;
  // From the top of the body, as tall as the text and a little room: taller cards stand empty below their text.
  const height = Math.min(box.h, heightOf(plan) * (look.airy ? AIRY.room : ROOM));
  const px = Math.floor(height * PX_PER_IN);
  const content = blockHtml(kind, items, look, `height:${px}px; `);
  const drawn: SlideIR = { ...slide, placeholders: slide.placeholders.filter((p) => !isItem(p.idx)), code: { lang: LAYOUT_LANG, content, placeholderIdx: "1" } };
  delete drawn.groupKind;
  delete drawn.currentSteps;
  return drawn;
}
