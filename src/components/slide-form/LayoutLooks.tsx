/**
 * LayoutLooks.tsx — the icons and colours of one card of a ```layout block (#1002). Each is one button that shows
 * what it is now; pressing it opens the choices, so a card stays one short row.
 */
import { createElement, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ColorRef } from "../../engine/layout-block-color";
import { LAYOUT_TOKENS, setLayoutColor, setLayoutIcon, type LayoutLook } from "../../engine/layout-block-look";
import { layoutColorHex } from "../../engine/layout-block-paint";
import { LUCIDE_ICONS } from "../../engine/lucide-icons";
import type ja from "../../i18n/locales/ja.json";

/** The names people read; the agreement with LUCIDE_ICONS is in tests/layout-block-look-1002.test.ts. */
type IconName = keyof typeof ja.slideForm.layoutLook.icons;

interface LayoutLooksProps {
  src: string;
  looks: readonly LayoutLook[];
  themeColors?: Record<string, string>;
  onSource: (src: string) => void;
}

/** The icon as the slide draws it (same outlines), in the text colour. */
function IconGlyph({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {(LUCIDE_ICONS[name] ?? []).map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  );
}

export interface Option { value: string; label: string; face: ReactNode }

export function Picker({ what, now, face, options, cols, onPick }: { what: string; now: Option | undefined; face: ReactNode; options: Option[]; cols: string; onPick: (value: string) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const name = t("slideForm.layoutLook.pick", { what, now: now?.label ?? t("slideForm.layoutLook.inherited") });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={name} title={name} className="flex items-center gap-1.5 px-1.5 py-1 rounded border border-edge bg-field text-[11px] text-fg2 hover:border-accent/60">
        {face}<span>{what}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto">
        <div role="group" aria-label={what} className={`grid ${cols} gap-1`}>
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              aria-label={o.label}
              title={o.label}
              aria-pressed={o.value === now?.value}
              onClick={() => { setOpen(false); if (o.value !== now?.value) onPick(o.value); }}
              className={`grid place-items-center size-8 rounded border text-fg ${o.value === now?.value ? "border-accent ring-1 ring-accent" : "border-edge hover:border-accent/60"}`}
            >
              {o.face}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** A colour as the slide gets it. A tint is hard to tell from the next one, so it wears a ring of its full colour. */
export function Swatch({ color: c, themeColors }: { color: ColorRef | undefined; themeColors?: Record<string, string> }) {
  const hex = (x: ColorRef) => `#${layoutColorHex(x, themeColors)}`;
  return (
    <span
      className={`inline-block size-[18px] rounded-full ${c ? (c.mix ? "border-3" : "border border-edge") : "border border-dashed border-muted"}`}
      style={c && { background: hex(c), ...(c.mix ? { borderColor: hex({ token: c.token }) } : {}) }}
    />
  );
}

export default function LayoutLooks({ src, looks, themeColors, onSource }: LayoutLooksProps) {
  const { t } = useTranslation();
  if (looks.length === 0) return null;
  const swatch = (c: ColorRef | undefined) => <Swatch color={c} themeColors={themeColors} />;
  const icons = Object.keys(LUCIDE_ICONS).map((name) => ({ value: name, label: t(`slideForm.layoutLook.icons.${name as IconName}`), face: <IconGlyph name={name} /> }));
  return (
    <div className="flex flex-wrap gap-1.5">
      {looks.map((look, i) => {
        // Each swatch is the colour the slide would get: a tint keeps its lightness.
        const colors = LAYOUT_TOKENS.map((token) => ({ value: token, label: t(`slideForm.layoutLook.colors.${token}`), face: swatch({ ...look.color, token }) }));
        return (
          <span key={i} className="contents">
            {look.kind === "icon" && (
              <Picker
                what={t("slideForm.layoutLook.icon")}
                now={icons.find((o) => o.value === look.name) ?? { value: look.name, label: look.name, face: null }}
                face={<IconGlyph name={look.name} />}
                options={icons}
                cols="grid-cols-8"
                onPick={(name) => onSource(setLayoutIcon(src, look, name))}
              />
            )}
            <Picker
              what={t(`slideForm.layoutLook.${look.kind === "icon" ? "iconColor" : look.kind}`)}
              now={colors.find((o) => o.value === look.color?.token)}
              face={swatch(look.color)}
              options={colors}
              cols="grid-cols-5"
              onPick={(token) => onSource(setLayoutColor(src, look, token as (typeof LAYOUT_TOKENS)[number]))}
            />
          </span>
        );
      })}
    </div>
  );
}
