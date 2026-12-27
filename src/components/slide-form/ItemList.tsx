/**
 * ItemList.tsx — the frame around a list of items in the slide form: its name, the move / delete buttons of each
 * item, "add one more" and, for two sides, "swap". What an item looks like inside is the caller's.
 */
import type { ReactNode } from "react";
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

/** Move and delete, for one item. */
export function ItemButtons({ n, count, label, blocked, onMove, onDelete }: ItemButtonsProps) {
  const { t } = useTranslation();
  return (
    <>
      <button type="button" className={`${BTN} hover:border-accent/60`} disabled={n === 1} title={t("slideForm.group.up", { name: label })} onClick={() => onMove(n, -1)}>↑</button>
      <button type="button" className={`${BTN} hover:border-accent/60`} disabled={n === count} title={t("slideForm.group.down", { name: label })} onClick={() => onMove(n, 1)}>↓</button>
      <button
        type="button"
        className={`${BTN} enabled:hover:bg-danger enabled:hover:text-on-accent`}
        disabled={count === 1 || !!blocked}
        title={blocked ?? t("slideForm.group.delete", { name: label })}
        onClick={() => onDelete(n)}
      >
        🗑
      </button>
    </>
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
  /** One line per item, in one panel. */
  dense?: boolean;
  children: (n: number, name: string, buttons: ReactNode) => ReactNode;
}

export default function ItemList({ title, count, name, swap, add, onAdd, onMove, onDelete, blocked, aside, dense, children }: Props) {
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
      {swap ? <div className="grid grid-cols-2 gap-2">{items}</div>
        : dense ? <div className="flex flex-col gap-1.5 p-2.5 rounded-lg border border-edge bg-panel">{items}</div> : items}
      {add && <button type="button" className={ADD_BTN} onClick={onAdd}>{add}</button>}
    </>
  );
}
