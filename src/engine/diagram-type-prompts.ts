/**
 * diagram-type-prompts.ts — Two-stage diagram generation.
 *
 * The DiagramSpec supports 13 types with different shapes (node-edge graphs, plus chart-field types
 * like gantt/xychart/radar/kpi/quadrant). Cramming all of them into one prompt is slow (tokens) and
 * unmaintainable (every new type bloats it). Instead:
 *   Stage 1 — decide the TYPE (a UI pick, or an AI route call via `diagramRoutePrompt`).
 *   Stage 2 — send `diagramSystemPrompt(type)` = a small shared BASE + ONLY that type's shape fragment.
 * Adding a diagram type = one `DIAGRAM_TYPES` entry (it then appears in the router menu, the UI dropdown,
 * and gets its own focused prompt). Pure strings (R2): no DOM / Tauri.
 */

import { VALID_TYPES, type DiagramType } from "./schema-constants";
import { iconCatalogPromptList } from "./icon-catalog";

// This module is the single facade for the diagram-type surface (llm-prompts.ts re-exports
// DiagramType from here). The type identifier lives in schema-constants; re-export it so
// importers of the facade resolve it without reaching into schema-constants directly.
export type { DiagramType } from "./schema-constants";

/** One diagram type: its human label (UI dropdown), a one-line routing hint (Stage 1), and the SHAPE
 *  fragment — the fields + a tiny example the model needs to emit THIS type (Stage 2). */
export interface DiagramTypeInfo {
  label: string;
  hint: string;
  shape: string;
}

// Node-based types share the id/label/shape/icon/class/group vocabulary; chart types use `nodes: []`
// plus a single top-level field. Each `shape` is self-contained so only ONE reaches the model.
export const DIAGRAM_TYPES: Record<DiagramType, DiagramTypeInfo> = {
  flowchart: {
    label: "フローチャート",
    hint: "process / flow / decision logic — boxes & arrows",
    shape: `Use "nodes" (id, label, shape ∈ rect|rounded_rect|diamond|circle|oval|hexagon|stadium|subroutine|parallelogram|cylinder, optional class/group) and "edges" (from, to, optional label, optional "style":{"dash":true,"width":3.5,"arrow":false}). "classDefs" + "groups" are optional.
Optional on a node: "sublabel" = one short extra line in the box (a note, or a number such as "−12%", which is drawn large).
Who does what (swimlanes): "lanes":[{"id":"...","label":"..."}] and "lane":"<lane id>" on EVERY node. Use lanes or groups, not both.
Frames around boxes: "groups":[{"id":"...","label":"..."}] and "group":"<group id>" on the nodes; a frame inside a frame has "parent":"<outer group id>".
Two boxes that exchange things: one edge each way, each with its own label.
Example with lanes: {"type":"flowchart","direction":"LR","lanes":[{"id":"sales","label":"営業"},{"id":"acc","label":"経理"}],"nodes":[{"id":"r","label":"請求書を受け取る","lane":"sales"},{"id":"c","label":"照合する","sublabel":"2営業日","lane":"acc"}],"edges":[{"from":"r","to":"c"}]}
Example: {"type":"flowchart","direction":"LR","nodes":[{"id":"a","label":"開始","shape":"rounded_rect"},{"id":"b","label":"判定","shape":"diamond"},{"id":"c","label":"完了"}],"edges":[{"from":"a","to":"b"},{"from":"b","to":"c","label":"OK"}]}`,
  },
  network: {
    label: "ネットワーク図",
    hint: "systems / infrastructure / architecture — nodes with icons",
    shape: `Like flowchart, but give EACH node an "icon" from the icon list above (server, database, cloud, …). Group related nodes with "groups":[{"id":"...","label":"..."}] and "group":"<group id>" on the nodes; "parent":"<outer group id>" puts a group inside another.
Example with nested groups: {"type":"network","direction":"LR","groups":[{"id":"hq","label":"本社"},{"id":"app","label":"業務","parent":"hq"},{"id":"rec","label":"記録","parent":"hq"}],"nodes":[{"id":"shop","label":"店舗","icon":"client"},{"id":"api","label":"受付","icon":"server","group":"app"},{"id":"db","label":"台帳","icon":"database","group":"rec"}],"edges":[{"from":"shop","to":"api"},{"from":"api","to":"db"}]}
Example: {"type":"network","nodes":[{"id":"web","label":"Web","icon":"server"},{"id":"db","label":"DB","icon":"database"}],"edges":[{"from":"web","to":"db"}]}`,
  },
  orgchart: {
    label: "組織図",
    hint: "hierarchy / reporting lines / breakdown",
    shape: `Use "direction":"TB" and "nodes" + "edges" where each edge is a parent→child reporting line. "sublabel" adds a line to a box: a person's title, or the number of a breakdown tree ("−12%", drawn larger than the name; "direction":"LR" suits such a tree).
Example: {"type":"orgchart","direction":"TB","nodes":[{"id":"ceo","label":"CEO"},{"id":"cto","label":"CTO"},{"id":"cfo","label":"CFO"}],"edges":[{"from":"ceo","to":"cto"},{"from":"ceo","to":"cfo"}]}`,
  },
  sequence: {
    label: "シーケンス図",
    hint: "interactions / message exchange between participants over time",
    shape: `"nodes" = participants (id, label). "edges" = messages IN ORDER (from, to, label); their position in the array is the message index. Optional "fragments":[{"kind":"alt|loop|opt|par","label":"...","from":<msgIdx>,"to":<msgIdx>}] draw a box over a message range; "activations":[{"participant":"id","from":<msgIdx>,"to":<msgIdx>}] show a busy lifeline.
Example: {"type":"sequence","nodes":[{"id":"u","label":"User"},{"id":"s","label":"Server"}],"edges":[{"from":"u","to":"s","label":"request"},{"from":"s","to":"u","label":"response"}],"fragments":[{"kind":"opt","label":"if cached","from":1,"to":1}]}`,
  },
  timeline: {
    label: "タイムライン",
    hint: "history / chronological periods",
    shape: `"nodes" = periods in chronological order (id, label). What happened in a period goes on cards below it: "attributes":["...","..."] (one card each), or "sublabel":"..." for a single description. Optionally group consecutive periods into a phase with "group":"<section name>". No edges needed.
Example: {"type":"timeline","nodes":[{"id":"p1","label":"2023 企画","attributes":["市場調査","予算の承認"],"group":"Phase 1"},{"id":"p2","label":"2024 開発","group":"Phase 1"},{"id":"p3","label":"2025 公開","group":"Phase 2"}]}`,
  },
  quadrant: {
    label: "四象限マトリクス",
    hint: "2×2 positioning — e.g. impact vs effort, priority matrix",
    shape: `Set "nodes":[] and a "quadrant" object: axis ends xLow/xHigh/yLow/yHigh, quadrant labels q1(top-right)/q2(top-left)/q3(bottom-left)/q4(bottom-right), and "points":[{"label":"...","x":0..1,"y":0..1,"size":<optional: circle area, e.g. cost>}].
Optional in "quadrant": "sizeLabel":"<what size means>", "highlight":["<quadrant or point name>"] (fills the quadrant, fades other points), "colors":[{"name":"<quadrant or point>","color":"accent2"}]. With sizes use short numbers as labels and list the names beside the figure.
Example: {"type":"quadrant","nodes":[],"quadrant":{"xLow":"低コスト","xHigh":"高コスト","yLow":"低効果","yHigh":"高効果","q1":"最優先","q2":"要検討","q3":"見送り","q4":"次点","points":[{"label":"施策A","x":0.2,"y":0.8}]}}`,
  },
  pie: {
    label: "円グラフ",
    hint: "proportions / share of a whole",
    shape: `"nodes" = slices, each with a positive numeric "value": {"id":"...","label":"...","value":<number>}. No edges.
Optional: "pie":{"style":"doughnut","center":"<text in the hole, e.g. the total>","highlight":["<slice label>"]} (highlight keeps those in colour, fades the rest).
Example: {"type":"pie","nodes":[{"id":"a","label":"国内","value":60},{"id":"b","label":"海外","value":40}]}`,
  },
  gantt: {
    label: "ガントチャート",
    hint: "schedule / project plan with tasks over time; roadmap over years",
    shape: `Set "nodes":[] and a "gantt" object: "startDate" and "tasks":[{"name":"...","section":"...","start":<dayOffset>,"end":<dayOffset>,"status":"done|active|crit|milestone"}] (start/end are day offsets from startDate).
Optional in "gantt": "style":"roadmap" (a plan over months or years for a report: names inside the bars, tasks that do not overlap on one row, sections as row heads, years as the heading, a line at each milestone), "yearStart":4 (with roadmap: fiscal years from April), "phases":[{"name":"...","note":"...","start":<dayOffset>,"end":<dayOffset>}] (with roadmap: a band under the years), "colors":[{"name":"<task, section or phase>","color":"accent2"}] (with roadmap).
Example: {"type":"gantt","nodes":[],"gantt":{"startDate":"2025-01-01","tasks":[{"name":"要件定義","section":"設計","start":0,"end":10,"status":"done"},{"name":"実装","section":"開発","start":10,"end":30,"status":"active"}]}}`,
  },
  journey: {
    label: "カスタマージャーニー",
    hint: "user experience steps with a satisfaction score",
    shape: `"nodes" = steps, each with "value" = satisfaction 1..5, "group" = section, "attributes" = actors: {"id":"...","label":"...","value":4,"group":"...","attributes":["ユーザー"]}.
Example: {"type":"journey","nodes":[{"id":"s1","label":"検索","value":3,"group":"発見","attributes":["ユーザー"]},{"id":"s2","label":"購入","value":5,"group":"転換","attributes":["ユーザー"]}]}`,
  },
  xychart: {
    label: "折れ線 / 棒グラフ",
    hint: "numeric series over categories (bar, line, area, stacked, waterfall or range chart; two axes, targets, growth arrow, notes; table columns and brackets in line with the bars)",
    shape: `Set "nodes":[] and an "xychart" object: xlabel/ylabel, "categories":["..."], and "series":[{"kind":"bar|line|area|target","name":"...","values":[<number>,...]}] (one value per category).
Optional in "xychart": "style":"stacked|percent|waterfall" (parts of a whole | shares of 100% | steps between two totals: one bar series, signed steps, "totals":["<category that is a total>"]), "horizontal":true (ranking, long category names; bars only), "labels":true (write the values), "highlight":["<category or series name>"] (keep it in colour, fade the rest).
What a finished report shows beside the data (optional in "xychart"): a second unit on the right axis: "axis":"right" on that line series and "ylabel2":"<its name>" (e.g. sales as bars, margin % as a line) | "legend":"end" (names at the line ends, for 2 or more lines) | "lines":[{"value":<number>,"label":"目標"}] (a level across the chart) | a series of "kind":"target" (one target per bar) | "growth":{} (arrow from the first to the last category with the change in %; "from"/"to"/"label" to choose) | "notes":[{"at":"<category>","text":"<why it moved, short>"}] | "style":"range" with two bar series, lowest and highest values (price or time ranges).
Figures and words in line with the bars belong in the chart, not beside it (optional in "xychart"): "table":[{"name":"伸び","values":["+31%","+4%"]}] (one text per category; columns right of horizontal bars, rows under upright ones; short) | "groups":[{"from":"<category>","to":"<category>","label":"売上で +7"}] (a bracket over several bars) | "colors":[{"name":"<series or category>","color":"accent2"}] (accent1 to accent6; give one name one color on every slide, the same as var(--accent2) in the text around it).
Example: {"type":"xychart","nodes":[],"xychart":{"xlabel":"四半期","ylabel":"売上","categories":["Q1","Q2","Q3","Q4"],"series":[{"kind":"bar","name":"2024","values":[10,14,13,18]}]}}`,
  },
  scatter: {
    label: "散布図 / バブルチャート",
    hint: "points on two number axes, optionally sized (bubble chart)",
    shape: `Set "nodes":[] and a "scatter" object: xlabel/ylabel, and "series":[{"name":"...","points":[{"label":"...","x":<number>,"y":<number>,"size":<number, optional: bubble area>}]}]. Use one series per group; for a single group leave "name" empty.
Optional in "scatter": "sizeLabel":"<what size means>", "highlight":["<point label or series name>"] (keep it in colour, fade the rest), "xmin"/"xmax"/"ymin"/"ymax".
Example: {"type":"scatter","nodes":[],"scatter":{"xlabel":"市場成長率（%）","ylabel":"利益率（%）","sizeLabel":"売上","series":[{"name":"","points":[{"label":"国内","x":2,"y":12,"size":72},{"label":"海外","x":14,"y":9,"size":56}]}]}}`,
  },
  radar: {
    label: "レーダーチャート",
    hint: "multi-axis comparison (spider chart)",
    shape: `Set "nodes":[] and a "radar" object: "axes":["..."], "max":<number>, and "series":[{"name":"...","values":[<number per axis>]}].
Example: {"type":"radar","nodes":[],"radar":{"axes":["速度","品質","価格","対応"],"max":5,"series":[{"name":"自社","values":[4,5,3,4]},{"name":"競合","values":[3,3,5,2]}]}}`,
  },
  kpi: {
    label: "KPIカード",
    hint: "big-number metric tiles",
    shape: `Set "nodes":[] and a "kpi" object: "cards":[{"value":"...","label":"...","delta":"...","trend":"up|down"}] (value/delta are strings, units OK).
Example: {"type":"kpi","nodes":[],"kpi":{"cards":[{"value":"¥1.2M","label":"月間売上","delta":"+12%","trend":"up"},{"value":"98%","label":"稼働率","delta":"-1%","trend":"down"}]}}`,
  },
};

// ── Base prompt (shared by every type) ──

function baseDiagramPrompt(): string {
  return `You are a technical diagram assistant. Generate a DiagramSpec JSON for Alledito.

## Output
Return a SINGLE JSON object — no prose, no code fence. Common fields:
- "type": the diagram type (fixed below — do NOT change it)
- "title": a heading over this figure (optional). Set it when the slide holds two or more figures, to tell them apart; a lone figure's title is not drawn (except xychart / scatter / radar), so put it in the slide title instead
- "direction": "TB" | "LR" | "BT" | "RL" (node-based diagrams; default "TB"). It is kept wherever the text can be read; for a figure beside text, 5 or more steps with labels on the arrows need "TB"
- "nodes": REQUIRED array — use [] for pure chart types (gantt / xychart / radar / kpi / quadrant)
- plus the type-specific field(s) shown for your type below.

## Colors
- Do NOT write colors. Boxes, lines and chart series left without one are drawn in the slide template's own colors.
- Only when the user asks for a color, or one element must stand out for its meaning (e.g. a failed step), give
  that node a "style":{"fill":"#RRGGBB","font_color":"#RRGGBB"} with readable contrast.

## Available Icons (node-based diagrams; omit "icon" if none fits)
${iconCatalogPromptList()}

## Rules
- Short lowercase ids; labels may contain \\n. Keep the diagram focused (typically 4-12 items).
- Write numbers plainly: 1200, never 1,200 (the comma would split it in two). Put a name that contains a comma in quotes. One value per category / axis.
- Write all text in the SAME language as the user's request.
- Return ONLY the JSON object, no explanation.`;
}

// ── Stage 2: the system prompt for ONE chosen type ──

/** base + ONLY the chosen type's shape fragment. Defaults to flowchart (back-compat for callers that
 *  haven't picked a type yet). */
export function diagramSystemPrompt(type: DiagramType = "flowchart"): string {
  const info = DIAGRAM_TYPES[type];
  return `${baseDiagramPrompt()}

## Your diagram type: ${type} — ${info.label}
${info.hint}

Fields + example for THIS type:
${info.shape}`;
}

/** Edit an EXISTING diagram of a known type: same shape guidance, but change only what's asked. */
export function diagramEditSystemPrompt(type: DiagramType = "flowchart"): string {
  return `${diagramSystemPrompt(type)}

## Editing mode
You are given the CURRENT diagram (as YAML) and an instruction. Apply ONLY what the instruction asks,
keep everything else (ids, labels, styles, layout) intact, and return the FULL updated DiagramSpec as a
single JSON object.`;
}

// ── Stage 1: route a request to ONE type ──

/** The SYSTEM prompt for Stage 1: asks the model to pick the single best diagram type for the user's
 *  request (sent as the user message). The reply is parsed by `parseDiagramType`; on failure the caller
 *  falls back (e.g. flowchart). Kept request-free so it slots into the standard system/user split. */
export function diagramRoutePrompt(): string {
  const menu = VALID_TYPES.map((t) => `- ${t}: ${DIAGRAM_TYPES[t].hint}`).join("\n");
  return `Choose the SINGLE best diagram type for the user's request. Reply with ONLY the type name (one word from the list), nothing else.

Types:
${menu}`;
}

/** Parse a router reply into a valid DiagramType, tolerating surrounding whitespace / quotes / a
 *  trailing period. Returns null if the reply isn't a bare, known type word. */
export function parseDiagramType(raw: string): DiagramType | null {
  const t = raw.trim().toLowerCase().replace(/[^a-z]/g, "");
  return (VALID_TYPES as readonly string[]).includes(t) ? (t as DiagramType) : null;
}
