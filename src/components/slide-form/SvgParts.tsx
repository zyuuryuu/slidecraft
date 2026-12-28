/**
 * SvgParts.tsx — the shapes and texts of a ```layout drawing: colour, line, arrowheads, text size, place. Closed until
 * asked for; each part is one line that opens its controls. An edit replaces that one value (layout-block-svg-edit).
 */
import { useTranslation } from "react-i18next";
import { LAYOUT_TOKENS } from "../../engine/layout-block-look";
import { isWriting, partColor, partControls, setPartAttr, setPartColor, type SvgPart } from "../../engine/layout-block-svg-edit";
import type ja from "../../i18n/locales/ja.json";
import { isImeKey } from "../ime";
import { FORM_INPUT } from "./form-styles";
import { Picker, Swatch } from "./LayoutLooks";

type AttrName = keyof typeof ja.slideForm.svgParts.attr;
type ValueName = keyof typeof ja.slideForm.svgParts.value;
type TagName = keyof typeof ja.slideForm.svgParts.tag;

interface Props {
  src: string;
  parts: readonly SvgPart[];
  themeColors?: Record<string, string>;
  /** null = the block would not take the value; it stays as it was. */
  onSource: (src: string | null) => void;
}

/** The values offered for an attribute, as [written, name]; "" = not written. */
function choices(name: string, part: SvgPart): Array<[string, ValueName | string]> | undefined {
  const w = Number(part.attrs["stroke-width"] ?? 1) || 1;
  switch (name) {
    case "stroke-dasharray": return [["", "solid"], [`${w * 4} ${w * 3}`, "dash"], [`${w} ${w}`, "dot"]];
    case "marker-start": case "marker-end": return [["", "none"], ["arrow", "arrow"], ["dot", "dotEnd"]];
    case "font-weight": return [["", "normal"], ["bold", "bold"]];
    case "text-anchor": return [["", "start"], ["middle", "middle"], ["end", "end"]];
    case "dominant-baseline": return [["", "baseline"], ["middle", "centre"], ["hanging", "top"]];
    case "fill-opacity": case "stroke-opacity": case "opacity": return [["", "100%"], ...[80, 60, 50, 35, 20].map((n): [string, string] => [String(n / 100), `${n}%`])];
  }
  return undefined;
}
const SAME: Record<string, string> = { "url(#arrow)": "arrow", "url(#dot)": "dot", central: "middle", auto: "", none: "", normal: "", "400": "", "700": "bold", start: "", "1": "" };

export default function SvgParts({ src, parts, themeColors, onSource }: Props) {
  const { t } = useTranslation();
  const drawings = [...new Set(parts.map((p) => p.drawing))];
  const nameOf = (p: SvgPart) => t(`slideForm.svgParts.tag.${p.tag as TagName}`, { n: p.n, text: p.text ?? "" });
  const label = (p: SvgPart, name: string) => t(`slideForm.svgParts.attr.${(name === "fill" && isWriting(p.tag) ? "ink" : name === "rx" && p.tag === "ellipse" ? "rxEllipse" : name) as AttrName}`);

  const color = (p: SvgPart, name: string) => {
    const now = partColor(p, name);
    const ref = now === "none" ? undefined : now;
    const none = isWriting(p.tag) || p.tag === "line" ? [] : [{ value: "none", label: t("slideForm.svgParts.value.none"), face: <Swatch color={undefined} /> }];
    const options = [...LAYOUT_TOKENS.map((token) => ({ value: token as string, label: t(`slideForm.layoutLook.colors.${token}`), face: <Swatch color={{ ...ref, token }} themeColors={themeColors} /> })), ...none];
    return (
      <Picker key={name} what={label(p, name)} now={options.find((o) => o.value === (now === "none" ? "none" : ref?.token))} face={<Swatch color={ref} themeColors={themeColors} />} options={options} cols="grid-cols-5" onPick={(v) => onSource(setPartColor(src, p, name, v))} />
    );
  };

  const field = (p: SvgPart, name: string) => {
    const list = choices(name, p);
    const written = p.attrs[name] ?? "";
    if (list) {
      const now = SAME[written] ?? written;
      const known = list.some(([v]) => v === now);
      return (
        <label key={name} className="flex items-center gap-1">
          {label(p, name)}
          <select value={now} onChange={(e) => onSource(setPartAttr(src, p, name, e.target.value || null))} className={FORM_INPUT}>
            {!known && <option value={now}>{name.endsWith("opacity") ? `${Math.round(Number(now) * 100)}%` : t("slideForm.svgParts.value.custom")}</option>}
            {list.map(([v, word]) => <option key={v} value={v}>{word.endsWith("%") ? word : t(`slideForm.svgParts.value.${word as ValueName}`)}</option>)}
          </select>
        </label>
      );
    }
    const long = name === "d" || name === "points";
    return ( // written on leaving the field: a half-typed number is not a place
      <label key={name} className={`flex items-center gap-1 ${long ? "w-full" : ""}`}>
        <span className="shrink-0">{label(p, name)}</span>
        <input
          key={written}
          type="text"
          defaultValue={written}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v === written.trim()) return;
            const next = setPartAttr(src, p, name, v || null);
            if (next === null) e.target.value = written; else onSource(next);
          }}
          onKeyDown={(e) => { if (e.key === "Enter" && !isImeKey(e.nativeEvent)) e.currentTarget.blur(); }}
          className={`${FORM_INPUT} ${long ? "flex-1 min-w-0" : "w-16"}`}
        />
      </label>
    );
  };

  return (
    <>
      {drawings.map((drawing) => {
        const own = parts.filter((p) => p.drawing === drawing);
        return (
          <details key={drawing} data-svg-parts={drawing} className="rounded-lg border border-edge bg-panel text-xs text-fg2">
            <summary className="cursor-pointer px-2.5 py-1.5">{drawings.length > 1 ? t("slideForm.svgParts.titleOf", { drawing, n: own.length }) : t("slideForm.svgParts.title", { n: own.length })}</summary>
            <div className="px-2.5 pb-2 flex flex-col gap-1">
              <p className="text-[11px] text-muted">{t("slideForm.svgParts.units")}</p>
              {own.map((p) => {
                const { color: colors, style, place } = partControls(p);
                return (
                  <details key={`${p.tag}${p.n}`} className="rounded border border-edge bg-field/40">
                    <summary className="cursor-pointer px-2 py-1 truncate">{nameOf(p)}</summary>
                    <div className="px-2 pb-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                      {colors.map((name) => color(p, name))}
                      {style.map((name) => field(p, name))}
                      {place.map((name) => field(p, name))}
                    </div>
                  </details>
                );
              })}
            </div>
          </details>
        );
      })}
    </>
  );
}
