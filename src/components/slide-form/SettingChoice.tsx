/** SettingChoice.tsx — one "pick one of these" setting of the slide form. A choice that would do nothing on this
 *  slide cannot be pressed, and the reason is written below the buttons (not only on hover). */
import type { NotationId } from "../../engine/slide-notations";

export interface Choice<T extends string> {
  value: T;
  label: string;
  /** Why it would have no effect here; undefined = it works. */
  blocked?: string;
}

interface SettingChoiceProps<T extends string> {
  notation: NotationId;
  label: string;
  value: T;
  choices: Choice<T>[];
  onPick: (value: T) => void;
}

export default function SettingChoice<T extends string>({ notation, label, value, choices, onPick }: SettingChoiceProps<T>) {
  const reasons = [...new Set(choices.flatMap((c) => c.blocked ?? []))];
  return (
    <div data-notation={notation} data-form="edit" role="group" aria-label={label} className="flex flex-col gap-1">
      <span className="text-xs text-fg2">{label}</span>
      <div className="flex flex-wrap gap-1">
        {choices.map((c) => (
          <button
            key={c.value}
            type="button"
            aria-pressed={c.value === value}
            disabled={!!c.blocked && c.value !== value}
            title={c.blocked}
            onClick={() => c.value !== value && onPick(c.value)}
            className={`px-2 py-1 rounded border text-xs disabled:opacity-50 disabled:cursor-not-allowed ${
              c.value === value ? "bg-accent border-accent text-on-accent" : "bg-field border-edge text-fg2 enabled:hover:border-accent/60"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>
      {reasons.map((r) => <span key={r} className="text-[11px] text-muted">{r}</span>)}
    </div>
  );
}
