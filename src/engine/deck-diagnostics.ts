/**
 * deck-diagnostics.ts — NON-DESTRUCTIVE review of a deck against the template.
 *
 * The "差し戻し" half of the last-mile harness: instead of silently transforming
 * ambiguous content, flag slide-design issues (overflow, missing title,
 * table-able key-value lists) + the LEVERS that would fix each, so the human (or upstream AI) decides. Changes nothing — it only advises. The 3
 * intensity levels are meant to layer on top (which issues auto-fix vs are flagged).
 *
 * Pure logic (R2): no DOM / Tauri.
 */

import type { DeckIR, SlideIR, Paragraph } from "./slide-schema";
import type { LayoutCatalog } from "./template-catalog";
import { isSectionFooterTarget } from "./template-catalog";
import type { LayoutInfo, ThemeFonts } from "./template-loader";
import { autoSelectLayout, suggestLayouts } from "./template-loader";
import { slideBindingPlan } from "./group-binding";
import { lostStripMessage, planTopStrip, type StripPage } from "./top-strip";
import { drawnSlide } from "./group-draw";
import { contentBodyBox, fitsOnePage, mostLines } from "./distill";
import { IMAGE_MARKDOWN_RE, unrecognizedMetaKey, type SlideParseNotice } from "./parse-notice";
import { materializeDerivedSlides, sectionFooterFor } from "./deck-sections";
import { arrangedLayout, placementIssues } from "./body-arrange-layout";
import { visualOccupancy, visualCollisions, figureRegions, unboundVisuals, type VisualKind } from "./visual-placement";
import { figureDrawRegion } from "./figure-draw-region";
import { placedFigures } from "./figure-placement";
import { barColumns, shareIssues } from "./table-visuals";
import { tableOverflow } from "./table-fit"; // #436/#444: the SAME judgment the auto pick uses (R8)
import { highlightDroppedMessage, tableNotationIssues } from "./table-highlight";
import { isBlankParagraphs, contentHead } from "./placeholder-binding";
import { isFieldIdx, fieldRowName, type FieldKind } from "./field-rows";
import { turnedMessage } from "./figure-arrange";
import { figureTooSmall, parseDiagramYaml, invalidDiagrams } from "./diagram-node-shrink";
import { fitTitle, slideRoleContent, titleSpills } from "./title-fit";
import { kpiValueOverflows } from "./kpi-overflow";
import { codeOverflow, textBoxOverflows } from "./body-box-fit";
import { MARKDOWN_HEADING_RE, oncePerDeck } from "./deck-notices";
import { augmentFixFor, columnAugmentHint } from "./layout-augment-plan";
import { frameRowIssues } from "./frame-row-hint";
import { rescueMessage } from "./field-rescue";
import { FIGURE_KIND_LABEL } from "./slide-figures";
import { markerLayoutMissingHint } from "./slide-marker-hint";
import { RULE_LEVEL, type ReviewRuleId } from "./review-rules";
import { layoutBlockIssues } from "./layout-block-check";
import { isLayoutBlock } from "./layout-block-parse";
import { masterOverrides } from "./slide-masters";
import { slideMarkLayers, markProblems } from "./figure-marks-layout";
import { chartIssues } from "./chart-axis-check";
import { lostTextMessages } from "./figure-lost-text";

export type Lever = "split" | "condense" | "visualize" | "title" | "augment";

export { REVIEW_RULES, type ReviewRuleId, type ReviewRule } from "./review-rules"; // registry split out for R1 (#593)

export interface DeckIssue {
  slideIndex: number;
  title: string;
  level: "warn" | "info";
  message: string;
  levers: Lever[];
  /** Optional so pre-#244 hand-built DeckIssue fixtures in other tests keep compiling (additive
   *  field, ADR-0015-style non-breaking contract). Every issue THIS module produces always sets it. */
  id?: ReviewRuleId;
}

const VISUAL_LABEL: Record<VisualKind, string> = { diagram: "図", mermaid: "図", table: "表", code: "コード", image: "画像" };

function textOf(p: Paragraph | undefined): string {
  return p ? p.segments.map((s) => s.text).join("") : "";
}

const rolePlaceholder = slideRoleContent; // #437: one definition, shared with title-fit (export/preview)

/** The slide's title text, or "" — shared by every issue-producing pass (incl. ParseNotice→DeckIssue). */
function slideTitle(slide: SlideIR): string {
  return textOf(rolePlaceholder(slide, "title")?.paragraphs[0]);
}

// A bullet is "table-worthy key-value" only when the value is short and free of
// parenthetical context: "比率: 73%" yes, "比率: 73%（目標 90%）" no — the latter
// carries explanation and reads better as a bullet, so we don't nudge it to a table.
function isCleanKeyValue(text: string): boolean {
  const m = text.match(/^[^:：\n]{1,24}[:：]\s*(.+)$/);
  if (!m) return false;
  const value = m[1].trim();
  return !/[（(]/.test(value) && [...value].length <= 16;
}

export function diagnoseDeck(deck: DeckIR, catalog?: LayoutCatalog, layouts?: readonly LayoutInfo[], themeColors?: Record<string, string>, themeFonts?: ThemeFonts, page: StripPage = { masterBgColor: "FFFFFF" }): DeckIssue[] {
  const measured = !!(layouts && layouts.length > 0 && catalog && catalog.length > 0); // every text is measured in its own box below
  const box = catalog && !measured ? contentBodyBox(catalog) : undefined;
  const issues: DeckIssue[] = [];

  deck.slides.forEach((slide, i) => {
    const title = slideTitle(slide);
    const add = (id: ReviewRuleId, message: string, levers: Lever[]) =>
      issues.push({ slideIndex: i, title, id, level: RULE_LEVEL[id], message, levers });

    const isVisual = !!(slide.diagram || slide.mermaidBlock || slide.table);
    const body = rolePlaceholder(slide, "body");

    if (!title.trim() && (body || isVisual)) add("missing-title", "タイトルが無い", ["title"]);

    // #435 never-silent: a `<!-- slide: X -->` pin THIS template lacks. Read off the SAME resolution
    // export/preview draw with (autoSelectLayout honors a pin the catalog has, degrades one it lacks —
    // so `resolved !== slide.layout` iff the pin is unknown; R8, no second membership check). Needs only
    // the catalog, so the GUI's diagnoseDeck(deck, catalog) surfaces it too.
    if (catalog && catalog.length > 0 && slide.layout !== "auto") {
      const resolved = autoSelectLayout(slide, i, deck.slides.length, catalog);
      if (resolved !== slide.layout) {
        const alts = suggestLayouts(slide, i, deck.slides.length, catalog, 4).filter((n) => n !== resolved);
        const others = alts.length > 0 ? `（他の候補: ${alts.join(" / ")}）` : "";
        add("unknown-layout-pin", `レイアウト「${slide.layout}」はこのテンプレートにありません。auto 選択で「${resolved}」に代替しました${others}`, []);
      }
    }
    const markerHint = catalog && markerLayoutMissingHint(slide, i, deck.slides.length, catalog); // #593 never-silent
    if (markerHint) add("marker-layout-missing", markerHint, []);

    const allParas = slide.placeholders.flatMap((ph) => ph.paragraphs);

    // #148: a paragraph carrying literal `![alt](src)` Markdown means an image line fell through to
    // body text (a 2nd+ image, or one with an unsupported src) — never rendered, just dead text.
    if (allParas.some((p) => IMAGE_MARKDOWN_RE.test(textOf(p)))) {
      add("image-markdown-leftover", "画像記法（![alt](src)）が本文テキストとして残っています（2枚目以降の画像、または未対応の画像パスの可能性）", []);
    }

    // A heading mark where no heading is read (`# 37件` below `<!-- kpi -->`) is drawn as it is written.
    const mark = allParas.map(textOf).find((s) => MARKDOWN_HEADING_RE.test(s));
    if (mark) add("markdown-leftover", `見出しの記号がそのまま表示されます:「${mark.slice(0, 24)}」。先頭の # を消すか、項目の見出しは ### で書いてください`, []);

    // #148: a non-bullet/non-heading paragraph shaped like the parser's own recognized-field regex
    // (`Key: Value`), but whose key ISN'T Category/Date/Footer, means it fell through unrecognized.
    for (const p of allParas) {
      if (p.bullet || p.heading) continue;
      const key = unrecognizedMetaKey(textOf(p));
      if (key) add("unrecognized-meta-key", `「${key}:」は認識されないメタキーのため本文テキスト化されました（Category/Date/Footer のみ対応）`, []);
    }

    // #587 never-silent: a figure DiagramSpecSchema rejects (e.g. `type: flow`) renders as nothing —
    // report the zod reason instead of skipping it as "not a figure" (same parse path as export, R8).
    for (const { message } of invalidDiagrams([slide])) add("diagram-invalid", message, []);
    for (const c of chartIssues(slide)) add(c.id, c.message, []); // #1057 / #1062 never-silent
    for (const message of lostTextMessages(slide)) add("figure-text-lost", message, []); // #1118 never-silent

    // #473 never-silent: a SOLO figure (a lone diagram at body ordinal 1, figure-placement) fills the slide
    // as laid out — export paints computeLayout's result as-is, so the shrink is readable without a
    // template. Read off that same result (diagramNodeShrink, R8). A region-bound figure needs its
    // region → the layouts pass below.
    const solo = placedFigures(slide).find((p) => p.solo && p.figure.kind === "diagram")?.figure;
    if (solo?.kind === "diagram") {
      const spec = parseDiagramYaml(solo.yaml);
      const small = spec && figureTooSmall(spec, undefined, "スライド");
      if (small) add("diagram-node-shrink", small, ["split"]);
    }

    if (isVisual || !body) return;

    // Overflow: the body does not fit one page however it is set (blank lines at its end are not text).
    const written = body.paragraphs.slice(0, body.paragraphs.findLastIndex((p) => textOf(p).trim() !== "") + 1);
    if (box && !fitsOnePage(written, box)) {
      add("body-overflow", `本文が枠に収まりません（文字を下限まで小さくしても最大 ${mostLines(box)} 行）。短くする・スライドを分ける・枠の大きいレイアウトにする`, ["split", "condense", "visualize"]);
    }

    const bullets = body.paragraphs.filter((p) => p.bullet);

    // Suggest a table only for a real spec list on a SINGLE-body slide: 3+ bullets,
    // all clean short pairs. Skip multi-region layouts (columns / comparison / KPI /
    // process) — a table doesn't render inside a column, and a comparison reads fine
    // as bullets. Detect via extra body placeholders OR the layout directive's name.
    const multiRegion =
      slide.placeholders.some((p) => p.idx === "2" || p.idx === "3" || p.idx === "4") ||
      /column|comparison|process|kpi/i.test(slide.layout);
    const cleanKv = bullets.filter((p) => isCleanKeyValue(textOf(p))).length;
    if (!multiRegion && bullets.length >= 3 && cleanKv === bullets.length) add("key-value-table", "key-value形式 → 表にできます", ["visualize"]);
  });

  // ADR-0030 stage A — SURFACE content the resolved layout cannot hold (no-silent-drop / #97 ②a). Runs
  // ONLY when the raw layouts are supplied (a template is loaded), so every existing 2-arg call stays
  // byte-identical. Resolves each slide's layout exactly as export does (autoSelectLayout), then observes
  // the SAME binding dispatch export runs (slideBindingPlan) — so a warn appears iff content would truly
  // vanish. On a healthy deck all content binds → unbound is empty → not one diagnostic is added.
  // #870: the slides walked here are the ones export draws (chapter list / toc filled in, chapter pages pinned).
  if (layouts && layouts.length > 0 && catalog && catalog.length > 0) {
    const layoutByName = new Map(layouts.map((l) => [l.name, l] as const));
    materializeDerivedSlides(deck, catalog).slides.forEach((stored, i) => {
      const resolved = layoutByName.get(autoSelectLayout(stored, i, deck.slides.length, catalog));
      if (!resolved) return;
      const slide = drawnSlide(stored, resolved); // #1109: items with no layout of their own are drawn as shapes
      // #855: the layout as the slide draws it (an arranged slide splits its body) — export / preview read the same.
      const layout = arrangedLayout(slide, resolved);
      for (const a of placementIssues(slide, resolved)) issues.push({ slideIndex: i, title: slideTitle(slide), id: a.id, level: RULE_LEVEL[a.id], message: `${a.message}（${layout.name}）`, levers: a.id === "arrange-cramped" ? ["condense", "split"] : [] });
      const plan = slideBindingPlan(slide, layout);
      // #397/#398: a field row with no slot gets its own message naming the row. #597: a row drawn at its
      // fixed fallback (plan.rescued, the SAME plan export draws from) is an info instead of a warn.
      const rescued = new Set((plan.rescued ?? []).map((r) => r.content));
      const add = (id: ReviewRuleId, message: string, levers: Lever[] = []) => issues.push({ slideIndex: i, title: slideTitle(slide), id, level: RULE_LEVEL[id], message, levers });
      const lost = plan.unbound.filter((u) => !rescued.has(u.content));
      const rows = lost.filter((u) => isFieldIdx(u.idx));
      const others = lost.filter((u) => !isFieldIdx(u.idx));
      // #97: name WHAT vanishes (head of the first unbound item), not just how many.
      // #972: when 「テンプレートを強化」 adds a layout that holds them all, say so (only body cells: it adds no other box).
      const fix = others.length > 0 && others.every((u) => /^[1-9]$/.test(u.idx)) ? augmentFixFor(slide, i, deck.slides.length, catalog, layouts) : undefined;
      if (others.length > 0) add("unbound-content", `内容 ${others.length} 件（先頭「${contentHead(others[0].content)}」）がこのレイアウト（${layout.name}）に入りません（出力時に消えます）${fix ? `。「テンプレートを強化」で ${fix}のレイアウトを追加すると入ります` : ""}`, fix ? ["augment"] : []);
      if (rows.length > 0) add("unbound-content", `${rows.map((u) => `${fieldRowName(u.idx as FieldKind)}:`).join(" / ")} 行の置き場（専用枠）がこのレイアウト（${layout.name}）にありません（出力時に消えます）。本文に書くか、枠のあるテンプレートを使ってください`);
      for (const r of plan.rescued ?? []) if (r.via !== "strip") add("field-row-rescued", rescueMessage(r, layout.name));

      const strip = planTopStrip(slide, layout, new Map(plan.assignments.map((a) => [a.placeholder.idx, a.content.content])), { ...page, themeColors });
      const noStrip = lostStripMessage(strip.lost, layout.name);
      if (noStrip) add("unbound-content", noStrip);

      // #390 never-silent: body text that DID bind, but to a placeholder a visual replaces (table /
      // figure / image) or overwrites (code) — export never draws it. Reads the SAME occupancy map the
      // export skips by (visualOccupancy, R8). The parser keeps table/code beside body text at ordinal
      // 2, so this stays silent on parsed Markdown; it guards hand-built / legacy IR and future paths.
      const occupied = visualOccupancy(slide, layout.placeholders);
      // #820 never-silent: body text bound to a box too small for it (body-box-fit.ts, same plan/occupancy).
      for (const o of textBoxOverflows(slide, layout, plan, occupied)) {
        const where = `${o.what}がこのレイアウト（${layout.name}）の枠（${o.placeholder.name}）`;
        const size = `（推定 ${o.lines} 行 > 枠 ${o.maxLines} 行）`;
        if (o.slight) add("text-tight", `${where}から少しはみ出すことがあります。ほかの文字に掛かって見えるときは短くしてください`, ["condense"]);
        else if (o.main) add("body-overflow", `${where}に収まりません${size}。短くする・スライドを分ける・枠の大きいレイアウトにする`, ["split", "condense", "visualize"]);
        else add("body-box-overflow", `${where}に収まりません${size}。短くするか、枠の大きいレイアウトを指定してください`, ["condense"]);
      }
      const hidden = plan.assignments.filter((a) => occupied.has(a.placeholder.idx) && !isBlankParagraphs(a.content.content.paragraphs));
      if (hidden.length > 0) {
        const kinds = [...new Set(hidden.map((a) => occupied.get(a.placeholder.idx)))].join("/");
        issues.push({ slideIndex: i, title: slideTitle(slide), id: "visual-shadowed-content", level: RULE_LEVEL["visual-shadowed-content"], message: `本文 ${hidden.length} 件がビジュアル（${kinds}）と同じ枠に入り出力時に表示されません（${layout.name}）`, levers: [] });
      }

      // #434 never-silent: 2+ visuals resolved to ONE placeholder (e.g. 本文＋表＋図 → table and figure
      // both at ordinal 2). Read off the SAME claims visualOccupancy is built from (R8). Placement is
      // unchanged (#392 resolves it); the message states what export/preview do today.
      for (const c of visualCollisions(slide, layout.placeholders)) {
        const what = [...new Set(c.kinds.map((k) => VISUAL_LABEL[k]))].join("と");
        const name = layout.placeholders.find((p) => p.idx === c.idx)?.name ?? c.idx;
        issues.push({ slideIndex: i, title: slideTitle(slide), id: "visual-collision", level: RULE_LEVEL["visual-collision"], message: `${what}が同じ枠（${name}）に割り当てられ、出力（PPTX）では重なって描画されます（プレビューでは一方のみ表示）。<!-- col --> で分けるか別スライドに分割してください（${layout.name}）`, levers: ["split"] });
      }

      // Every body visual's region on this layout — the SAME placement export/preview draw by (R8).
      const regions = figureRegions(slide, layout.placeholders);

      // #392 段 2 / #666 never-silent: a visual this layout has no region for is not drawn (it stays in the
      // Markdown) — on a lone-visual slide too (#666). unboundVisuals is that ONE judgment (段 3, R8); it
      // already leaves out the solo diagram (drawn full-slide) and the behind image (a layer, no region).
      const lostFigs = unboundVisuals(slide, layout.placeholders);
      if (lostFigs.length > 0) {
        const what = [...new Set(lostFigs.map((r) => FIGURE_KIND_LABEL[r.kind]))].join("・");
        issues.push({ slideIndex: i, title: slideTitle(slide), id: "figure-dropped", level: RULE_LEVEL["figure-dropped"], message: `${what}（${lostFigs.length}個）はこのレイアウト（${layout.name}）に置き場（本文の枠）が無く、出力（PPTX/プレビュー）に描画されません（Markdown には保持されます）。枠の多いレイアウトにするか、スライドを分けてください`, levers: ["split"] });
      }

      // #436 never-silent: PowerPoint grows each table row to fit its 11pt text, so a long table runs
      // past its box. Same box the export places it in (figureRegions), estimate from table-layout (R8).
      for (const r of regions) {
        if (r.figure.kind === "code" && r.ph && !isLayoutBlock(r.figure)) {
          const long = codeOverflow(r.figure.content, r.ph.style);
          if (long) add("body-overflow", `コードがこのレイアウト（${layout.name}）の枠に収まりません（推定 ${long.lines} 行 > 枠 ${long.maxLines} 行）。大事な行だけにするか、スライドを分けてください`, ["condense"]);
        }
        if (r.figure.kind !== "table") continue;
        const over = r.ph && tableOverflow(r.figure.rows, r.ph.style, barColumns(r.figure));
        if (over) issues.push({ slideIndex: i, title: slideTitle(slide), id: "table-overflow", level: RULE_LEVEL["table-overflow"], message: `表 ${r.figure.rows.length} 行（見出し含む）はこのレイアウト（${layout.name}）の枠に収まりません（推定 ${over.fit} 行まで）。出力（PPTX）では行が文字に合わせて伸び枠の下へはみ出します。スライドの分割を検討してください`, levers: ["split"] });
        // Never-silent: `<<` / `^^` that joins nothing (ADR-0046), a highlight that points nowhere (ADR-0050).
        for (const { id, message } of [...tableNotationIssues(r.figure), ...shareIssues(r.figure, r.ph?.style)]) issues.push({ slideIndex: i, title: slideTitle(slide), id, level: RULE_LEVEL[id], message, levers: [] });
      }

      // #473 never-silent: a region-bound figure is confined to its body placeholder (placeholder-filler
      // → paintDiagram region → fitTransform), shrinking it again. Same region (figureRegions) and same fit
      // (diagramNodeShrink, R8). An unresolved region means export drops the figure — reported as
      // unbound / figure-dropped, not here.
      for (const r of regions) {
        const region = r.figure.kind === "diagram" ? figureDrawRegion(r) : undefined;
        if (r.figure.kind !== "diagram" || !region) continue;
        const spec = parseDiagramYaml(r.figure.yaml);
        const [small, turned] = spec ? [figureTooSmall(spec, region, "枠"), turnedMessage(spec, region)] : [];
        if (turned) issues.push({ slideIndex: i, title: slideTitle(slide), id: "diagram-turned", level: RULE_LEVEL["diagram-turned"], message: turned, levers: ["split"] });
        // #917: a solo figure moved into its frame — this is the size drawn, so it replaces the full-slide reading.
        const full = r.solo ? issues.findIndex((x) => x.slideIndex === i && x.id === "diagram-node-shrink") : -1;
        if (full >= 0) issues.splice(full, 1);
        if (small) issues.push({ slideIndex: i, title: slideTitle(slide), id: "diagram-node-shrink", level: RULE_LEVEL["diagram-node-shrink"], message: small, levers: ["split"] });
      }

      for (const it of layoutBlockIssues(regions, layout, masterOverrides(layout)?.themeColors ?? themeColors, layout.master?.themeFonts ?? themeFonts, slide === stored ? undefined : "並べた項目")) { // #854: a ```layout block's own
        issues.push({ slideIndex: i, title: slideTitle(slide), id: it.id, level: RULE_LEVEL[it.id], message: it.message, levers: it.id === "layout-block-fit" ? ["condense", "split"] : [] });
      }
      // #858 never-silent: a red circle / box outside its figure, or a label with no room in it (same layers export draws).
      for (const p of markProblems(slideMarkLayers(slide, layout.placeholders))) issues.push({ slideIndex: i, title: slideTitle(slide), id: p.id, level: RULE_LEVEL[p.id], message: p.message, levers: [] });

      // #292: never-silent visibility for the section-footer auto-inject (#168) — the SAME
      // eligibility check (isSectionFooterTarget) and the SAME "did binding leave it empty"
      // signal (plan.unfilled) that placeholder-filler.buildSlideXml / SlideCard actually use, so
      // this info diagnostic appears iff the injection would truly happen (R8, no 2nd judgment).
      const sectionFooterText = sectionFooterFor(deck, i);
      if (sectionFooterText != null) {
        for (const u of plan.unfilled) {
          const ph = layout.placeholders.find((p) => p.idx === u.idx);
          if (!ph || !isSectionFooterTarget(ph, layout.name)) continue;
          issues.push({
            slideIndex: i,
            title: slideTitle(slide),
            id: "section-footer-injected",
            level: RULE_LEVEL["section-footer-injected"],
            message: `章名フッタ「${sectionFooterText}」がこの枠（${ph.name}）に自動注入されます（明示 Footer: 未指定）`,
            levers: [],
          });
        }
      }

      // #568: an N-column slide on a template with no N-column layout → guide to 「テンプレを強化」 (guide only).
      const hint = layout.sectionsOf ? undefined : columnAugmentHint(slide, i, deck.slides.length, catalog, layouts, layout.name);
      if (hint) issues.push({ slideIndex: i, title: slideTitle(slide), id: "missing-column-layout", level: RULE_LEVEL["missing-column-layout"], message: hint, levers: [] });

      // #437 never-silent: an over-long title is SHRUNK to its box by export/preview (title-fit, R7) —
      // this warns only when even the floor (TITLE_MIN_SCALE) leaves it overflowing. Same box (the
      // placeholder the title content binds to, by reference) and the same fitTitle (R8).
      const titleC = rolePlaceholder(slide, "title");
      const titleA = titleC && plan.assignments.find((a) => a.content.content === titleC);
      const titlePh = titleA && layout.placeholders.find((p) => p.idx === titleA.placeholder.idx);
      const fit = titlePh && fitTitle(titleC.paragraphs, titlePh.style);
      if (fit && !fit.fits && titleSpills(titleC.paragraphs, titlePh.style, fit)) {
        issues.push({
          slideIndex: i,
          title: slideTitle(slide),
          id: "title-overflow",
          level: RULE_LEVEL["title-overflow"],
          message: `タイトルがこのレイアウト（${layout.name}）のタイトル枠に収まりません（${fit.basePt}pt→下限 ${fit.fontPt}pt まで縮小しても推定 ${fit.lines}行 > 枠 ${fit.maxLines}行）。はみ出して表示されます。タイトルを短くしてください`,
          levers: ["condense"],
        });
      }

      // #643 never-silent: a KPI value that wraps in its value box (same box / plan / width estimate, R8).
      for (const o of kpiValueOverflows(slide, layout, plan, layout.master?.themeFonts ?? themeFonts)) {
        const where = `KPI の値「${o.text}」がこのレイアウト（${layout.name}）の値の枠（${o.placeholder.name}）`;
        if (o.tight) add("text-tight", `${where}の幅いっぱいです（${o.fontPt}pt）。開くアプリによっては 2 行に折れます`, ["condense"]);
        else add("kpi-value-overflow", `${where}に 1 行で収まりません（${o.fontPt}pt。1 行に入るのは約 ${Math.floor(o.fitPt)}pt まで）。値を短くしてください（単位や補足は次の行へ）`, ["condense"]);
      }
    });
  }

  return oncePerDeck([...issues, ...frameRowIssues(deck)]);
}

/** Turn the parser's ParseNotice[] (#148 — drops only IT could see, e.g. a dropped 2nd table) into
 *  DeckIssue[] so they read like every other diagnostic. Called at the point notices were captured
 *  (parse time) AND on every later re-read (the caller persists the result — deck-diagnostics itself
 *  has nothing left to reconstruct these from, per the ParseNotice module doc). */
export function parseNoticesToIssues(deck: DeckIR, notices: readonly SlideParseNotice[]): DeckIssue[] {
  return notices.map((n) => {
    const slide = deck.slides[n.slideIndex];
    const title = slide ? slideTitle(slide) : "";
    const base = { slideIndex: n.slideIndex, title, levers: [] as Lever[] };
    switch (n.kind) {
      case "table-dropped":
        return { ...base, id: "table-dropped" as const, level: RULE_LEVEL["table-dropped"], message: "2つ目以降の表があり、残らなかった表（とその前後の内容）が変換時に失われました（ネイティブ表として保持されるのは1つのみ。本文では最初の表、<!-- col --> では最後の列の表が残ります）" };
      case "image-dropped":
        return { ...base, id: "image-dropped" as const, level: RULE_LEVEL["image-dropped"], message: "画像記法（![alt](src)）を含む内容が2つ目以降の表と衝突し変換時に失われました" };
      case "meta-key-dropped":
        return { ...base, id: "meta-key-dropped" as const, level: RULE_LEVEL["meta-key-dropped"], message: `「${n.detail ?? "?"}:」等の認識されないメタキーを含む内容が2つ目以降の表と衝突し変換時に失われました（Category/Date/Footer のみ対応）` };
      case "mark-dropped":
        return { ...base, id: "mark-dropped" as const, level: RULE_LEVEL["mark-dropped"], message: `赤丸・赤枠の指定（<!-- mark: … -->）を描けません: ${n.detail ?? "書式が違います"}。書式は <!-- mark: circle 62% 40% 14% 10% "ラベル" --> で、画像の行のすぐ下に置きます` };
      case "column-width-invalid":
        return { ...base, id: "column-width-not-applied" as const, level: RULE_LEVEL["column-width-not-applied"], message: "列の幅の指定を読めません。<!-- col width=40% --> のように、10%〜90% で書きます" };
      case "highlight-dropped":
        return { ...base, id: "table-highlight-invalid" as const, level: RULE_LEVEL["table-highlight-invalid"], message: highlightDroppedMessage(n.detail) };
      case "pre-separator-dropped": {
        // detail is the parser's SeparatorType — the before/after family's first marker is `<!-- before -->`.
        const marker = `<!-- ${n.detail === "beforeAfter" ? "before" : n.detail ?? "col"} -->`;
        return { ...base, id: "pre-separator-dropped" as const, level: RULE_LEVEL["pre-separator-dropped"], message: `最初の ${marker} より前に書かれた本文が変換時に失われました（各区切りの内容はその区切りコメントの後に書きます。1つ目の内容の前にも ${marker} を置いてください）` };
      }
    }
  });
}

/** #148: turn distillDeckReport's `offsets` (offsets[k] = where ORIGINAL slide k's first resulting
 *  part landed) into one info DeckIssue per split — "this overflowing slide became N slides" — so a
 *  split (split_overflowing_slides) isn't silent. `deck` must be the
 *  POST-split deck (title reads clean off the run's first slide — only continuations past it carry
 *  the "（続き）" marker).
 *
 *  MUST derive run boundaries from `offsets`, NOT by grouping `newIndices` into contiguous runs: two
 *  back-to-back ORIGINAL slides that both split produce ADJACENT post-split ranges (e.g. slide0→[0,1],
 *  slide1→[2,3]), so `newIndices=[0,1,2,3]` is indistinguishable, by contiguity alone, from ONE
 *  4-part split — offsets keeps each original slide's boundary explicit regardless of adjacency. */
export function splitInfoIssues(deck: DeckIR, offsets: readonly number[]): DeckIssue[] {
  const issues: DeckIssue[] = [];
  offsets.forEach((start, k) => {
    const end = k + 1 < offsets.length ? offsets[k + 1] : deck.slides.length;
    const count = end - start;
    if (count <= 1) return;
    issues.push({
      slideIndex: start,
      title: slideTitle(deck.slides[start]),
      level: "info",
      message: `スライドはテンプレート容量に収まらず ${count} 枚に分割されました`,
      levers: [],
    });
  });
  return issues;
}
