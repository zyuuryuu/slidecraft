/**
 * TextFields.tsx — the slide form's text inputs. This file decides WHICH fields there are and their order (#990):
 * title and subtitle first, then the items of a KPI / step / card / comparison slide (GroupItems) or the body
 * boxes (BodyField: one field each, written freely), then takeaway, source, category, date … Optional fields nobody filled are offered as "＋ 副題" instead
 * of an empty box. Text the slide carries is never left out (#989): with no box in the layout it still gets its
 * field and a line saying it is not drawn; under a visual it is listed as a GuideRow.
 */
import { keepTextAbove } from "../../engine/text-above";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { buildFieldMap, applyFieldEdit, type FieldSlot } from "../../engine/placeholder-binding";
import { arrangedLayout } from "../../engine/body-arrange-layout";
import { visualOccupancy } from "../../engine/visual-placement";
import { groupEditorPlan, slideBindingPlan } from "../../engine/group-binding";
import { columnsAsGroups } from "../../engine/col-groups";
import { drawnSlide } from "../../engine/group-draw";
import { writtenLayout } from "../../engine/body-sections";
import { paragraphsToText } from "../../engine/field-text";
import { readFieldText } from "../../engine/field-read";
import { slideNotations, textNotation } from "../../engine/slide-notations";
import { FIELD_ROWS, fieldRowName, fieldSlotOf, isFieldIdx } from "../../engine/field-rows";
import { isGroupedSlide } from "../../engine/slide-markers";
import { hasText } from "../../engine/slide-roles";
import { slideFigures } from "../../engine/slide-figures";
import { withFigures } from "../../engine/slide-figure-edit";
import type { Paragraph, SlideIR } from "../../engine/slide-schema";
import type { LayoutInfo } from "../../engine/template-loader";
import BodyField from "./BodyField";
import GroupItems from "./GroupItems";
import GuideRow from "./GuideRow";
import PlaceholderField from "./PlaceholderField";
import { fieldName, roleOrder, type FieldName } from "./placeholder-label";
import type { SectionProps } from "./section";

const isItemIdx = (idx: string) => /^[1-9]$/.test(idx);

/** The contents this layout draws nowhere: no box, and no fixed fallback place either (field-rescue). */
function notDrawnIdxs(slide: SlideIR, layout: LayoutInfo | undefined): Set<string> {
  if (!layout) return new Set();
  const plan = slideBindingPlan(drawnSlide(slide, layout), layout);
  const rescued = new Set(plan.rescued?.map((r) => r.content.idx));
  return new Set(plan.unbound.map((u) => u.idx).filter((idx) => !rescued.has(idx)));
}

/** Would a `Takeaway:` / `Source:` … row be drawn if the slide had one? (`layout` is arranged for the slide as it
 *  is; a slide of visuals only makes room for its takeaway once it has one, so the probe is arranged again.) */
function rowIsDrawn(slide: SlideIR, layout: LayoutInfo | undefined, idx: string): boolean {
  const probe: SlideIR = { ...slide, placeholders: [...slide.placeholders, { idx, paragraphs: [{ segments: [{ text: "x" }] }] }] };
  return !notDrawnIdxs(probe, arrangedLayout(drawnSlide(probe, layout), layout)).has(idx);
}

interface TextField { phIdx?: string; contentIdx: string; name: FieldName; filled: boolean }

/** `<!-- col -->` columns drawn as the layout's items (#1267) get the items' fields; the slide itself stays plain columns. */
export default function TextFields({ slide: stored, layout, onChange: onStored, onEditMarkdown }: SectionProps) {
  const slide = columnsAsGroups(stored, layout);
  const onChange = (updated: SlideIR) => {
    const next = { ...updated };
    if (!stored.groupKind) delete next.groupKind;
    onStored(next);
  };
  const { t } = useTranslation();
  // Optional fields the user opened or typed in stay, even while empty.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [focus, setFocus] = useState<string>();
  // A slide opened with body text shows the boxes that hold it; its empty body boxes are offered below, so that an
  // empty "本文 1" never stands before the text. A slide opened blank shows every box, and keeps them while typing.
  const [hadBody] = useState(() => slide.placeholders.some((p) => isItemIdx(p.idx) && hasText(p)));
  // A body the user is writing stays that same field. Emptied, or with its first letters, the slide can get a layout where
  // the text is a subtitle or has no box at all; another input there would take the caret away.
  const [writing, setWriting] = useState<ReadonlySet<string>>(new Set());
  const open = (idx: string) => setOpened((o) => (o.has(idx) ? o : new Set([...o, idx])));
  const content = (idx: string) => slide.placeholders.find((p) => p.idx === idx);
  const update = (idx: string, paragraphs: Paragraph[]) => {
    open(idx);
    // Clearing a field DROPS its placeholder (applyFieldEdit) instead of leaving an empty paragraph.
    onChange(keepTextAbove(slide, { ...slide, placeholders: applyFieldEdit(slide.placeholders, idx, paragraphs) }));
  };

  // Beside the columns' text a table stays in its column; on a page of one body it follows the text, as read from Markdown.
  const addTable = (idx: string, rows: string[][]) => {
    const columns = slide.placeholders.some((p) => /^[2-9]$/.test(p.idx) && hasText(p));
    const placeholderIdx = columns ? idx : hasText(content("1")) ? "2" : "1";
    onChange(withFigures(slide, [...slideFigures(slide), { kind: "table", rows, header: true, placeholderIdx }]));
  };

  // The field map: a VERIFIED 1:1 between the layout's editable placeholders and the content idxs this editor
  // reads/writes. Each field owns exactly one content slot, so editing one can NEVER touch another (no bleed),
  // and what you type role-binds back to that placeholder (buildFieldMap proves both, for every bundled
  // template). With no template loaded, fall back to the slide's own placeholders (identity map).
  // A GROUPED slide's items (content idx 1..N) are GroupItems' — here only its title / date / ….
  const grouped = isGroupedSlide(slide);
  const groupPlan = layout ? groupEditorPlan(slide, layout) : null;
  const map: FieldSlot[] = (layout
    ? buildFieldMap(slide, groupPlan?.metaPhs ?? writtenLayout(slide, layout).placeholders)
    : slide.placeholders.map((p) => ({ phIdx: p.idx, contentIdx: p.idx }))
  ).filter((f) => !(grouped && isItemIdx(f.contentIdx)));

  // The placeholders a visual takes over (every visual, #392 段 3 — not only the first of each kind): the
  // SAME placement the preview + export use (visualOccupancy, R8). A text field there would sit OVER the
  // visual and what you type would be hidden on export. A behind image occupies none (body stays editable).
  const visualIdx = new Set(layout ? visualOccupancy(slide, layout.placeholders).keys() : []);
  const covered = new Set(map.filter((f) => visualIdx.has(f.phIdx)).map((f) => f.contentIdx));
  const mapped = new Set(map.map((f) => f.contentIdx));
  const notDrawn = notDrawnIdxs(slide, layout);
  const uses = slideNotations(slide).filter((u): u is typeof u & { idx: string } => u.idx !== undefined && u.id !== "group");

  const field = (contentIdx: string, phIdx?: string): TextField => ({
    contentIdx, ...(phIdx !== undefined ? { phIdx } : {}),
    name: writing.has(contentIdx) ? { ...fieldName(phIdx, contentIdx, layout), role: "body", label: t("slideForm.role.body") } : fieldName(phIdx, contentIdx, layout), filled: hasText(content(contentIdx)),
  });
  const boxOf = (idx: string) => layout?.placeholders.find((p) => p.idx === idx);
  const all: TextField[] = [
    ...map.filter((f) => !visualIdx.has(f.phIdx)).map((f) => field(f.contentIdx, layout ? f.phIdx : undefined))
      // An empty takeaway / source box is offered as its own row below, never as a stray body text.
      .filter((f) => f.filled || isFieldIdx(f.contentIdx) || !f.phIdx || !fieldSlotOf(boxOf(f.phIdx)!)),
    // The body being written, while the layout has no box for it.
    ...[...writing].filter((idx) => !grouped && !mapped.has(idx) && !hasText(content(idx))).map((idx) => field(idx)),
    // Text with no box in this layout, and rows that were opened here.
    ...uses.filter((u) => !mapped.has(u.idx)).map((u) => field(u.idx)),
    ...FIELD_ROWS.map((r) => r.kind).filter((k) => !mapped.has(k) && !hasText(content(k)) && (opened.has(k) || rowIsDrawn(slide, layout, k))).map((k) => field(k)),
  ].filter((f) => f.filled || f.name.role); // an empty box of an unknown role (a picture frame) is no text field

  const at = (f: TextField) => (f.phIdx !== undefined ? boxOf(f.phIdx)?.style : undefined);
  all.sort((a, b) => {
    const d = roleOrder(a.name.role) - roleOrder(b.name.role);
    if (d !== 0) return d;
    const [p, q] = [at(a), at(b)];
    if (!p || !q) return p ? -1 : q ? 1 : 0;
    return Math.abs(p.y - q.y) > 0.5 ? p.y - q.y : p.x - q.x;
  });
  const always = (f: TextField) => f.name.role === "title" || (f.name.role === "body" && !hadBody);
  const shown = all.filter((f) => f.filled || always(f) || opened.has(f.contentIdx));
  const addable = all.filter((f) => !shown.includes(f));
  // Two of a kind are told apart by number (本文 1 / 本文 2), the ones on screen first.
  const same = new Map<string, TextField[]>();
  for (const f of [...shown, ...addable]) same.set(f.name.label, [...(same.get(f.name.label) ?? []), f]);
  const label = (f: TextField) => {
    const twins = same.get(f.name.label)!;
    return twins.length > 1 ? t("slideForm.role.numbered", { label: f.name.label, n: twins.indexOf(f) + 1 }) : f.name.label;
  };

  const isHead = (f: TextField) => f.name.role === "title" || f.name.role === "subtitle";
  const row = (f: TextField) => {
    const paragraphs = content(f.contentIdx)?.paragraphs ?? [];
    const field = {
      notation: textNotation(slide, f.contentIdx),
      contentIdx: f.contentIdx,
      name: { ...f.name, label: label(f) },
      notDrawn: notDrawn.has(f.contentIdx),
      autoFocus: focus === f.contentIdx,
    };
    return f.name.role === "body"
      ? <BodyField key={f.contentIdx} {...field} paragraphs={paragraphs} onParagraphs={(p) => { setWriting((w) => (w.has(f.contentIdx) ? w : new Set([...w, f.contentIdx]))); update(f.contentIdx, p); }} onTable={(rows) => addTable(f.contentIdx, rows)} />
      : <PlaceholderField key={f.contentIdx} {...field} text={paragraphsToText(paragraphs)} onText={(text) => update(f.contentIdx, readFieldText(f.contentIdx, text))} />;
  };
  const coveredText = (idx: string) => {
    const line = paragraphsToText(content(idx)?.paragraphs ?? []).split("\n").find((l) => l.trim()) ?? "";
    return isFieldIdx(idx) ? `${fieldRowName(idx)}: ${line}` : line;
  };

  return (
    <>
      {shown.filter(isHead).map(row)}
      {grouped && <GroupItems slide={slide} onChange={onChange} notDrawn={notDrawn} {...(!stored.groupKind ? { plainColumns: groupPlan?.columns } : {})} />}
      {shown.filter((f) => !isHead(f)).map(row)}
      {uses.filter((u) => covered.has(u.idx)).map((u) => (
        <GuideRow key={`covered-${u.idx}`} use={u} label={t("slideForm.text.noField")} detail={coveredText(u.idx)} onEditMarkdown={onEditMarkdown} />
      ))}
      {addable.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <span>{t("slideForm.text.addable")}</span>
          {addable.map((f) => (
            <button
              key={f.contentIdx}
              type="button"
              title={f.name.internal}
              onClick={() => { open(f.contentIdx); setFocus(f.contentIdx); }}
              className="px-2.5 py-1 rounded border border-dashed border-edge2 text-fg2 hover:border-accent/60"
            >
              ＋ {label(f)}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
