/**
 * mermaid-flow-style.ts — #1341: how a Mermaid flowchart says it looks (`classDef`, `class`, `:::`, `style`, `linkStyle`) →
 * the styles a DiagramSpec already has, and back.
 *
 * Read: fill, stroke, stroke-width, stroke-dasharray, color, font-weight. 1px is written as 1pt, so that reading and
 * writing give the same number. Any other property, and a colour that is not known here, leaves the figure as it is without
 * it. Ink that is not named is chosen where the box is painted (diagram-node-style). Pure (R2).
 */
import { EdgeStyleSchema, GroupStyleSchema, NodeStyleSchema, type DiagramSpec, type EdgeStyle, type GroupStyle, type NodeStyle } from "./schema";

/** The width (pt) of a thick line (`==>`). */
export const THICK_LINE = 3.5;

type Css = Record<string, string>;

/** CSS colour names a diagram is likely to have; every other colour is written as a number. */
const NAMES: Css = Object.fromEntries((
  "black:000000 white:FFFFFF red:FF0000 green:008000 blue:0000FF yellow:FFFF00 orange:FFA500 purple:800080 pink:FFC0CB brown:A52A2A gray:808080 grey:808080 " +
  "lightgray:D3D3D3 lightgrey:D3D3D3 darkgray:A9A9A9 darkgrey:A9A9A9 dimgray:696969 dimgrey:696969 silver:C0C0C0 whitesmoke:F5F5F5 gainsboro:DCDCDC " +
  "navy:000080 teal:008080 cyan:00FFFF aqua:00FFFF magenta:FF00FF fuchsia:FF00FF lime:00FF00 maroon:800000 olive:808000 gold:FFD700 " +
  "lightblue:ADD8E6 skyblue:87CEEB steelblue:4682B4 royalblue:4169E1 dodgerblue:1E90FF darkblue:00008B midnightblue:191970 aliceblue:F0F8FF " +
  "lightgreen:90EE90 palegreen:98FB98 darkgreen:006400 forestgreen:228B22 seagreen:2E8B57 limegreen:32CD32 honeydew:F0FFF0 " +
  "lightyellow:FFFFE0 beige:F5F5DC ivory:FFFFF0 khaki:F0E68C lightpink:FFB6C1 hotpink:FF69B4 crimson:DC143C darkred:8B0000 firebrick:B22222 " +
  "salmon:FA8072 coral:FF7F50 tomato:FF6347 orangered:FF4500 darkorange:FF8C00 lavender:E6E6FA violet:EE82EE indigo:4B0082 slategray:708090 slategrey:708090"
).split(" ").map((pair) => pair.split(":")));

/** A CSS colour as `#RRGGBB`; undefined = not one this app can draw (`none`, `transparent`, an unknown name). */
export function cssHex(value: string): string | undefined {
  const v = value.trim().toLowerCase();
  const short = v.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])[0-9a-f]?$/);
  if (short) return `#${short.slice(1).map((c) => c + c).join("")}`.toUpperCase();
  const long = v.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/);
  if (long) return `#${long[1]}`.toUpperCase();
  const rgb = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  if (rgb) return `#${rgb.slice(1).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  return Object.hasOwn(NAMES, v) ? `#${NAMES[v]}` : undefined;
}

/** `fill:#f9f,stroke:rgb(1, 2, 3)` → its properties. A comma inside brackets or after a backslash does not end one. */
function cssOf(text: string): Css {
  const out: Css = {};
  for (const part of text.replace(/;\s*$/, "").split(/(?<!\\),(?![^()]*\))/)) {
    const m = part.match(/^\s*([\w-]+)\s*:\s*(.+?)\s*$/);
    if (m) out[m[1].toLowerCase()] = m[2].replace(/\s*!important$/, "");
  }
  return out;
}

const width = (css: Css): number | undefined => {
  const n = parseFloat(css["stroke-width"] ?? "");
  return Number.isFinite(n) && n > 0 ? n : undefined;
};
const dash = (css: Css): boolean | undefined => (css["stroke-dasharray"] === undefined ? undefined : !/^(?:none|0)$/.test(css["stroke-dasharray"]));
const hex = (css: Css, key: string) => (css[key] === undefined ? undefined : cssHex(css[key]));

/** The keys that were given a value, or undefined when there are none. */
function given<T extends object>(style: T): Partial<T> | undefined {
  const entries = Object.entries(style).filter(([, v]) => v !== undefined);
  return entries.length ? (Object.fromEntries(entries) as Partial<T>) : undefined;
}

/** The styling statements of one flowchart, in the order they are written. */
export class FlowStyles {
  private readonly defs = new Map<string, Css>();
  private readonly classes = new Map<string, string[]>();
  private readonly own = new Map<string, Css>();
  private readonly lines: { at: string; css: Css }[] = [];

  /** Takes a styling statement in; any other one is left alone. */
  read(statement: string): void {
    const m = statement.match(/^(classDef|class|style|linkStyle)\s+([^\s,]+(?:\s*,\s*[^\s,]+)*)\s+(.+)$/);
    if (!m) return;
    const names = m[2].split(",").map((s) => s.trim());
    if (m[1] === "class") return void names.forEach((id) => this.addClass(id, m[3].replace(/;\s*$/, "").trim()));
    const css = cssOf(m[3].replace(/^interpolate\s+\w+\s*/, ""));
    for (const name of names) {
      if (m[1] === "linkStyle") this.lines.push({ at: name, css });
      else {
        const into = m[1] === "style" ? this.own : this.defs;
        into.set(name, { ...into.get(name), ...css });
      }
    }
  }

  /** `A:::hot` and `class A hot`. */
  addClass(id: string, name: string): void {
    this.classes.set(id, [...(this.classes.get(id) ?? []), name]);
  }

  private cssFor(id: string): Css {
    return Object.assign({}, ...(this.classes.get(id) ?? []).map((c) => this.defs.get(c)), this.own.get(id)) as Css;
  }

  node(id: string): Partial<NodeStyle> | undefined {
    const css = { ...this.defs.get("default"), ...this.cssFor(id) };
    const weight = css["font-weight"];
    return given<Partial<NodeStyle>>({
      fill: hex(css, "fill"), border: hex(css, "stroke"), border_width: width(css), border_dash: dash(css), font_color: hex(css, "color"),
      font_bold: weight === undefined ? undefined : /^bold|^[6-9]00/.test(weight),
    });
  }

  group(id: string): Partial<GroupStyle> | undefined {
    const css = this.cssFor(id);
    return given<Partial<GroupStyle>>({ fill: hex(css, "fill"), border: hex(css, "stroke"), border_dash: dash(css) });
  }

  /** The line written as the `index`-th (from 0); `default` stands for all of them. */
  line(index: number): Partial<EdgeStyle> | undefined {
    const of = (at: string) => this.lines.filter((l) => l.at === at).map((l) => l.css);
    const css = Object.assign({}, ...of("default"), ...of(String(index))) as Css;
    return given<Partial<EdgeStyle>>({ color: hex(css, "stroke"), width: width(css), dash: dash(css) });
  }
}

// ── DiagramSpec → Mermaid ──

const css = (props: Record<string, string | number | undefined>): string =>
  Object.entries(props).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}:${v}`).join(",");
/** `value` unless it is what the schema fills in. */
const unless = <T>(value: T | undefined, filledIn: T): T | undefined => (value === filledIn ? undefined : value);
const NODE = NodeStyleSchema.parse({}), EDGE = EdgeStyleSchema.parse({}), GROUP = GroupStyleSchema.parse({});
const DASHES = "5 5";

/** The link between two boxes: solid, dashed or thick, with or without a head. */
export function flowLink(style: EdgeStyle | undefined): string {
  const head = style?.arrow === false;
  if (style?.dash) return head ? "-.-" : "-.->";
  if (style?.width === THICK_LINE) return head ? "===" : "==>";
  return head ? "---" : "-->";
}

/** The styling statements for what `spec` has beyond the looks the schema fills in, one a line. */
export function flowStyleLines(spec: DiagramSpec): string[] {
  const out: string[] = [];
  const add = (head: string, props: string) => void (props && out.push(`${head} ${props}`));
  const frames = new Set(spec.groups.map((g) => g.id));
  for (const n of spec.nodes) {
    const s = { ...(n.class ? spec.classDefs[n.class] : undefined), ...n.style };
    if (!frames.has(n.id)) add(`style ${n.id}`, css({
      fill: s.fill, stroke: s.border, "stroke-width": px(unless(s.border_width, NODE.border_width)), "stroke-dasharray": s.border_dash ? DASHES : undefined,
      color: unless(s.font_color, NODE.font_color), "font-weight": s.font_bold === false ? "normal" : undefined,
    }));
  }
  for (const g of spec.groups) add(`style ${g.id}`, css({
    fill: g.style?.fill, stroke: unless(g.style?.border, GROUP.border), "stroke-dasharray": g.style?.border_dash === false ? "none" : undefined,
  }));
  spec.edges.forEach((e, i) => add(`linkStyle ${i}`, css({
    stroke: unless(e.style?.color, EDGE.color), "stroke-width": e.style?.width === THICK_LINE && !e.style.dash ? undefined : px(unless(e.style?.width, EDGE.width)),
  })));
  return out;
}
const px = (n: number | undefined) => (n === undefined ? undefined : `${n}px`);
