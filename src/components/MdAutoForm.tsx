/**
 * MdAutoForm.tsx — a form drawn from whatever Markdown a slide has (prototype). The shape is read by
 * engine/md-form; this file only lays the fields out, following the look agreed for #990.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { addMdItem, deleteMdItem, moveMdItem, type MdBlock, type MdField, type MdItem } from "../engine/md-form";
import MdFormField from "./MdFormField";
import { useFieldLabel } from "./use-field-label";
import { useMdForm, type MdFormState } from "./useMdForm";

type ItemsBlock = Extract<MdBlock, { type: "items" }>;

const CHIP = "px-2 py-1 rounded border border-dashed border-edge2 text-xs text-fg2 hover:border-accent hover:text-fg";
const ICON = "w-6 h-6 flex items-center justify-center rounded border border-edge bg-field text-xs text-fg2 hover:border-accent disabled:opacity-30 disabled:hover:border-edge";

interface Props {
  md: string;
  onChange: (md: string) => void;
  /** The layout picked automatically for this slide: the app writes its pin into `md`, the manuscript has none. */
  autoLayout?: string;
}

export default function MdAutoForm({ md, onChange, autoLayout }: Props) {
  const { t } = useTranslation();
  const label = useFieldLabel();
  const state = useMdForm(md, onChange);
  const [opened, setOpened] = useState<string | null>(null); // the chip just pressed
  const { form } = state;
  const kept = form.kept.filter((k) => k.text !== `<!-- slide: ${autoLayout} -->`);
  const chips = form.addable.filter((f) => f.id !== opened);
  const open = form.addable.find((f) => f.id === opened);
  return (
    <div className="h-full overflow-auto p-3 flex flex-col gap-3" data-testid="md-auto-form">
      {form.head.map((f) => <MdFormField key={f.id} state={state} field={f} strong={f.id === "title"} />)}
      {open?.id === "subtitle" && <MdFormField state={state} field={open} autoFocus />}
      {form.body.map((b) => <Block key={b.id} state={state} block={b} />)}
      {form.tail.map((f) => <MdFormField key={f.id} state={state} field={f} />)}
      {open && open.id !== "subtitle" && <MdFormField state={state} field={open} autoFocus />}
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {t("mdForm.addable")}
          {chips.map((f) => <button key={f.id} type="button" className={CHIP} onClick={() => setOpened(f.id)}>＋ {label(f)}</button>)}
        </div>
      )}
      {kept.length > 0 && (
        <details className="text-[11px] text-faint">
          <summary className="cursor-pointer">{t("mdForm.kept", { n: kept.length })}</summary>
          <ul className="mt-1 font-mono">{kept.map((k, i) => <li key={i} className="truncate">{k.text.slice(0, 120)}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

function Block({ state, block }: { state: MdFormState; block: MdBlock }) {
  const { t } = useTranslation();
  if (block.type === "field") return <MdFormField state={state} field={block.field} />;
  if (block.type === "heading") return <div className="mt-2 pt-2 border-t border-edge"><MdFormField state={state} field={block.field} strong /></div>;
  if (block.type === "table") {
    return (
      <section>
        <h3 className="mb-1 text-sm font-semibold text-fg">{t("mdForm.table")}<span className="ml-2 text-[11px] font-normal text-muted">{t("mdForm.tableSize", { rows: block.rows.length, cols: block.rows[0].length })}</span></h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-max border-separate border-spacing-1"><tbody>
            {block.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={c.id} className="min-w-24"><MdFormField state={state} field={c} strong={i === 0} bare label={`${i + 1}-${k + 1}`} /></td>)}</tr>)}
          </tbody></table>
        </div>
      </section>
    );
  }
  return <Items state={state} block={block} />;
}

function Items({ state, block }: { state: MdFormState; block: ItemsBlock }) {
  const { t } = useTranslation();
  const [whole, setWhole] = useState(false);
  const name = t(`mdForm.shape.${block.shape}`);
  const sides = block.shape === "compare" && block.items.length === 2;
  const oneLine = ["pairs", "values", "schedule", "change", "checks"].includes(block.shape) || block.items.every((i) => i.fields.length === 1);
  const fill = (f: MdField) => t("key" in f.label && f.label.key === "value" ? "mdForm.newValue" : f.kind === "line" && "key" in f.label && ["heading", "name"].includes(f.label.key) ? "mdForm.newHeading" : "mdForm.newText");
  return (
    <section data-shape={block.shape}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-fg">{sides ? name : t("mdForm.count", { name, n: block.items.length })}</h3>
        <div className="flex items-center gap-2">
          {sides && !whole && <button type="button" className={CHIP} onClick={() => state.apply((f) => moveMdItem(f, block.id, 0, 1))}>{t("mdForm.swap")}</button>}
          <button type="button" className="text-[11px] text-faint underline hover:text-fg2" onClick={() => setWhole((w) => !w)}>{t(whole ? "mdForm.toFields" : "mdForm.toWhole")}</button>
        </div>
      </div>
      {whole ? <MdFormField state={state} field={block.raw} bare /> : (
        <>
          <div className={sides ? "grid grid-cols-2 gap-2" : oneLine ? "flex flex-col gap-1.5 p-2.5 rounded-lg border border-edge bg-panel" : "flex flex-col gap-2.5"}>
            {block.items.map((item, k) => oneLine
              ? <LineItem key={k} state={state} block={block} item={item} k={k} />
              : (
                <div key={k} className="min-w-0 p-2.5 rounded-lg border border-edge bg-panel">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-xs font-semibold text-fg">{sides ? t(k === 0 ? "mdForm.left" : "mdForm.right") : `${name} ${k + 1}`}
                      {item.current && <span className="ml-2 px-1.5 rounded bg-accent text-on-accent text-[10px] font-normal">{t("mdForm.current")}</span>}
                    </span>
                    {!sides && <Tools state={state} block={block} k={k} />}
                  </div>
                  <ItemFields state={state} item={item} shape={block.shape} />
                </div>
              ))}
          </div>
          {!sides && <button type="button" className={`mt-2 ${CHIP}`} onClick={() => state.apply((f) => addMdItem(f, block.id, fill))}>{t("mdForm.add", { name })}</button>}
        </>
      )}
    </section>
  );
}

/** Heading on its own row; a KPI's name and value share one; named rows sit two to a row. */
function ItemFields({ state, item, shape }: { state: MdFormState; item: MdItem; shape: ItemsBlock["shape"] }) {
  const [first, second, ...rest] = item.fields;
  if (shape === "kpi" && second?.kind === "line") {
    return (
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-[1fr_9rem] gap-2"><MdFormField state={state} field={first} /><MdFormField state={state} field={second} strong /></div>
        {rest.map((f) => <MdFormField key={f.id} state={state} field={f} />)}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <MdFormField state={state} field={first} />
      <div className={shape === "records" ? "grid grid-cols-2 gap-2" : "contents"}>{item.fields.slice(1).map((f) => <MdFormField key={f.id} state={state} field={f} />)}</div>
    </div>
  );
}

const COLUMNS: Record<number, string> = { 1: "grid-cols-1", 2: "grid-cols-[1fr_2fr]", 3: "grid-cols-[1.2fr_1fr_1.4fr]" };

function LineItem({ state, block, item, k }: { state: MdFormState; block: ItemsBlock; item: MdItem; k: number }) {
  const label = useFieldLabel();
  const check = block.shape === "checks";
  return (
    <div>
      {k === 0 && !check && item.fields.length > 1 && (
        <div className="mb-0.5 flex gap-2 pr-21"><div className={`flex-1 grid gap-2 text-[11px] text-muted ${COLUMNS[item.fields.length]}`}>{item.fields.map((f) => <span key={f.id}>{label(f)}</span>)}</div></div>
      )}
      <div className="flex items-center gap-2">
        {item.fields.length === 1 && <span className="w-5 text-right text-xs text-muted">{k + 1}</span>}
        <div className={`flex-1 min-w-0 grid gap-2 items-center ${check ? "grid-cols-[auto_1fr]" : COLUMNS[item.fields.length]}`}>
          {item.fields.map((f) => <MdFormField key={f.id} state={state} field={f} bare strong={"key" in f.label && f.label.key === "value"} />)}
        </div>
        <Tools state={state} block={block} k={k} />
      </div>
    </div>
  );
}

function Tools({ state, block, k }: { state: MdFormState; block: ItemsBlock; k: number }) {
  const { t } = useTranslation();
  const n = block.items.length;
  return (
    <div className="flex shrink-0 gap-1">
      <button type="button" className={ICON} title={t("mdForm.up")} aria-label={t("mdForm.up")} disabled={k === 0} onClick={() => state.apply((f) => moveMdItem(f, block.id, k, -1))}>↑</button>
      <button type="button" className={ICON} title={t("mdForm.down")} aria-label={t("mdForm.down")} disabled={k === n - 1} onClick={() => state.apply((f) => moveMdItem(f, block.id, k, 1))}>↓</button>
      <button type="button" className={ICON} title={t("mdForm.delete")} aria-label={t("mdForm.delete")} disabled={n < 2} onClick={() => state.apply((f) => deleteMdItem(f, block.id, k))}>🗑</button>
    </div>
  );
}
