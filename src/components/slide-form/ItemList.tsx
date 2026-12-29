/**
 * ItemList.tsx — the frame around a list of items in the slide form: its name, the move / delete buttons of each
 * item, "add one more" and, for two sides, "swap". What an item looks like inside is the caller's.
 */
import type { MouseEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";

const BTN = "w-6 h-6 flex items-center justify-center rounded bg-field border border-edge text-fg2 text-xs shrink-0 disabled:opacity-40";
export const ADD_BTN = "w-fit px-2.5 py-1 rounded border border-dashed border-edge2 text-xs text-fg2 hover:border-accent/60";

interface ItemButtonsProps {
  /** Its place (1-based) of `count`. */
  n: number;
  count: number;
  label: string;
  /** Why it cannot be deleted. */
  blocked?: string;
  onMove: (n: number, by: 1 | -1) => void;
  onDelete: (n: number) => void;
}

/** Class of the element around ONE item (its inputs and ItemButtons), which also carries `data-form-item`. */
export const ITEM = "group/item";

/** Once the change is on screen, put the focus into item `n` (1-based) of the list that `from` stands in. */
function focusItem(from: HTMLElement, n: number, what: string) {
  const list = from.closest("[data-form-item]")?.parentElement;
  requestAnimationFrame(() => list?.querySelectorAll(":scope > [data-form-item]")[n - 1]?.querySelector<HTMLElement>(what)?.focus());
}

/** Move and delete, for one item. They show on the item being edited or pointed at, and Tab always reaches them. The focus
 *  goes with a moved item, so that the next key moves the same one again. */
export function ItemButtons({ n, count, label, blocked, onMove, onDelete }: ItemButtonsProps) {
  const { t } = useTranslation();
  const move = (by: 1 | -1) => (e: MouseEvent<HTMLElement>) => {
    const to = n + by;
    const dir = to === 1 ? 1 : to === count ? -1 : by; // at the end the same button is off: the other one
    focusItem(e.currentTarget, to, `[data-move="${dir}"]`);
    onMove(n, by);
  };
  return (
    <span className="flex items-center gap-1 shrink-0 opacity-0 pointer-events-none group-hover/item:opacity-100 group-hover/item:pointer-events-auto group-focus-within/item:opacity-100 group-focus-within/item:pointer-events-auto">
      <button type="button" data-move={-1} className={`${BTN} hover:border-accent/60`} disabled={n === 1} title={t("slideForm.group.up", { name: label })} onClick={move(-1)}>↑</button>
      <button type="button" data-move={1} className={`${BTN} hover:border-accent/60`} disabled={n === count} title={t("slideForm.group.down", { name: label })} onClick={move(1)}>↓</button>
      <button
        type="button"
        className={`${BTN} enabled:hover:bg-danger enabled:hover:text-on-fill`}
        disabled={count === 1 || !!blocked}
        title={blocked ?? t("slideForm.group.delete", { name: label })}
        onClick={(e) => { focusItem(e.currentTarget, Math.min(n, count - 1), "input[type=text], textarea"); onDelete(n); }}
      >
        🗑
      </button>
    </span>
  );
}

interface Props {
  title: string;
  count: number;
  name: (n: number) => string;
  /** Two sides: beside each other as on the slide, swapped rather than ordered. */
  swap?: string;
  /** undefined = no more can be added. */
  add?: string;
  onAdd: () => void;
  onMove: (n: number, by: 1 | -1) => void;
  onDelete: (n: number) => void;
  /** Why item `n` cannot be deleted. */
  blocked?: (n: number) => string | undefined;
  /** At the right of the title. */
  aside?: ReactNode;
  children: (n: number, name: string, buttons: ReactNode) => ReactNode;
}

export default function ItemList({ title, count, name, swap, add, onAdd, onMove, onDelete, blocked, aside, children }: Props) {
  const items = Array.from({ length: count }, (_, i) => i + 1).map((n) => {
    const label = name(n);
    return children(n, label, !swap && <ItemButtons n={n} count={count} label={label} blocked={blocked?.(n)} onMove={onMove} onDelete={onDelete} />);
  });
  return (
    <>
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-fg">
        <span>{title}</span>
        <span className="flex items-center gap-2 font-normal">
          {swap && <button type="button" className={ADD_BTN} onClick={() => onMove(1, 1)}>{swap}</button>}
          {aside}
        </span>
      </div>
      {swap ? <div className="grid grid-cols-2 gap-2">{items}</div> : items}
      {add && <button type="button" className={ADD_BTN} onClick={onAdd}>{add}</button>}
    </>
  );
}
