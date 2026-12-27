/** LineItem.tsx — one line of a body as its inputs (名前／内容, 日付／予定, ☑ やること …), side by side. */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { setPart, type LineParts, type LineShape } from "../../engine/line-parts";
import { isImeKey } from "../ime";
import { INPUT } from "./FieldTextarea";

type Word = "name" | "content" | "value" | "note" | "day" | "plan" | "before" | "after" | "heading";
/** The inputs' names and widths. */
const COLUMNS: Record<Exclude<LineShape, "checks">, { words: Word[]; grid: string }> = {
  pairs: { words: ["name", "content"], grid: "grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" },
  values: { words: ["name", "value", "note"], grid: "grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.4fr)]" },
  schedule: { words: ["day", "plan"], grid: "grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" },
  change: { words: ["before", "after"], grid: "grid-cols-2" },
  step: { words: ["heading", "content"], grid: "grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" },
};

interface Props {
  shape: LineShape;
  parts: LineParts;
  onParts: (parts: LineParts) => void;
  name: string;
  /** The first line carries the column names. */
  first: boolean;
  buttons: ReactNode;
}

export default function LineItem({ shape, parts, onParts, name, first, buttons }: Props) {
  const { t } = useTranslation();
  // The input grows with a long line (field-sizing) but stays ONE line of the slide: a line break is a space.
  const input = (field: number, label: string) => (
    <textarea
      rows={1}
      aria-label={label}
      value={parts[field * 2 + 1]}
      onChange={(e) => onParts(setPart(parts, field, e.target.value.replace(/\s*\n\s*/g, " ")))}
      onKeyDown={(e) => { if (e.key === "Enter" && !isImeKey(e.nativeEvent)) e.preventDefault(); }}
      className={`${INPUT} resize-none [field-sizing:content]`}
    />
  );
  const tools = <span className="flex items-center gap-1 shrink-0">{buttons}</span>;
  if (shape === "checks") {
    return (
      <div className="flex items-center gap-2">
        <input type="checkbox" className="accent-accent" aria-label={t("slideForm.body.done", { name })} checked={parts[1] !== " "} onChange={(e) => onParts(setPart(parts, 0, e.target.checked ? "x" : " "))} />
        <div className="flex-1 min-w-0">{input(1, name)}</div>
        {tools}
      </div>
    );
  }
  if (parts.length === 3) {
    return <div className="flex items-center gap-2"><span className="text-xs text-muted">{name}</span><div className="flex-1 min-w-0">{input(0, name)}</div>{tools}</div>;
  }
  const { words, grid } = COLUMNS[shape];
  const word = (w: Word) => t(`slideForm.body.word.${w}`);
  return (
    <div>
      {first && <div className="mb-0.5 flex gap-2 text-[11px] text-muted"><div className={`flex-1 grid gap-2 ${grid}`}>{words.map((w) => <span key={w}>{word(w)}</span>)}</div><span className="w-20 shrink-0" /></div>}
      <div className="flex items-center gap-2">
        <div className={`flex-1 min-w-0 grid gap-2 ${grid}`}>{words.map((w, i) => <div key={w}>{input(i, `${name} ${word(w)}`)}</div>)}</div>
        {tools}
      </div>
    </div>
  );
}
