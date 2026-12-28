/**
 * MenuChoiceRow — one compact segmented row under a File-menu item (#650): the choice belongs to that item, so the
 * menu needs no third level. Stateless; the File menu owns the value. Same shape as ThemeToggle (role="group" +
 * aria-pressed buttons). Used for the HTML transition and the PPTX chart form (#1062).
 */
interface Props<T extends string> {
  label: string;
  /** The group's name for screen readers. */
  group: string;
  options: readonly { v: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  /** Nothing to export → the choice is inert too. */
  disabled?: boolean;
}

export default function MenuChoiceRow<T extends string>({ label, group, options, value, onChange, disabled }: Props<T>) {
  return (
    <div className="flex items-center justify-between gap-2 pl-8 pr-3 pb-1">
      <span className="text-faint text-xs whitespace-nowrap">{label}</span>
      <div className="flex items-center rounded-md border border-edge bg-field p-0.5" role="group" aria-label={group}>
        {options.map((o) => (
          <button
            key={o.v}
            type="button"
            onClick={() => onChange(o.v)}
            disabled={disabled}
            aria-pressed={value === o.v}
            className={`px-1.5 py-0.5 rounded text-xs leading-none whitespace-nowrap transition-colors disabled:opacity-40 ${
              value === o.v ? "bg-accent text-on-accent" : "text-muted hover:text-fg"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
