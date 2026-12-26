/**
 * deck-plan-prompts.ts — The LLM system prompts for deck / single-slide generation
 * + edit. Split from deck-plan.ts (R1); re-exported from it so importers are
 * unchanged. Pure strings (R2): no DOM / Tauri, no deck-plan internals.
 */
// The Slide vocabulary + the encoding rule, shared by the whole-deck prompt and the one-slide
// regeneration prompt (Issue #107) so the two can never drift apart (R8).
const SLIDE_SHAPES = `- {"kind":"title","title":"...","subtitle":"...","category":"...","date":"...","footer":"..."}  // opening slide; all but title optional
- {"kind":"section","title":"..."}                                                                // a section divider
- {"kind":"content","title":"...","subtitle":"...","bullets":["...","..."]}                       // a normal slide; subtitle optional
- {"kind":"columns","title":"...","subtitle":"...","columns":[{"heading":"...","bullets":["..."]}, ...]}  // 2 or 3 columns for comparison; subtitle/heading optional
- {"kind":"table","title":"...","subtitle":"...","headers":["列A","列B"],"rows":[["a1","b1"],["a2","b2"]]}  // a DATA TABLE: pricing, metric comparisons, schedules
- {"kind":"diagram","title":"...","subtitle":"...","mermaid":"flowchart LR\\n  A[開始] --> B[次] --> C[完了]"}  // a FIGURE: emit a small Mermaid diagram
- {"kind":"closing","title":"...","subtitle":"...","bullets":["..."]}                             // closing slide; subtitle + bullets optional`;
const UTF8_RULE = `- Write non-ASCII text (Japanese, etc.) DIRECTLY as UTF-8 characters. NEVER use \\uXXXX escape sequences.`;

// ── System prompt the model fills (tiny vocabulary — no Markdown DSL) ──

export function deckPlanSystemPrompt(today?: string): string {
  return `You generate a slide deck as a JSON "DeckPlan". Output ONLY the JSON object — no prose, no code fence.

Shape:
{ "slides": [ Slide, ... ] }

Each Slide is exactly one of:
${SLIDE_SHAPES}

Rules:
- Write EVERY field in the SAME language as the user's request, and keep that ONE
  language for the WHOLE deck — never switch or drift into another language mid-way.
- Typically 6-10 slides. Start with a "title" slide and end with a "closing" slide.
- The request may begin with a TEMPLATE CAPABILITIES note listing the slide kinds THIS
  template actually supports. If present, it is AUTHORITATIVE: use ONLY the kinds it lists
  and NEVER emit a kind it excludes (e.g. don't make a "table" or "columns" slide if the
  note omits it — present that content as "content" bullets instead).
- When the template offers them, PREFER a "table" over bullets for structured data (prices, metric comparisons, schedules), and a "diagram" for a PROCESS / flow / architecture / roadmap / sequence. Include at least one "table" or "diagram" when the topic warrants it AND the template provides that layout — don't make every slide bullets.
- A "diagram"'s "mermaid" is a SMALL Mermaid diagram (≤ ~8 nodes), using a real newline (JSON \\n) between lines. Pick the fitting type: \`flowchart LR\`/\`flowchart TD\` (process/architecture), \`sequenceDiagram\` (interactions), \`timeline\` (history/roadmap), \`gantt\` (schedule), \`pie\` (proportions). Keep node labels short.
- A "table" has a short "headers" row + concise cells (a few words each); 2-5 columns, 2-6 rows. A cell "<<" merges into the cell on its left, "^^" into the one above; use them only for grouped headings.
- Each bullet is a SHORT key phrase, not a full sentence: aim for ≤ ~20 full-width
  characters (~6-8 words). Drop filler words and any trailing "。"/".". 3-5 bullets per slide.
  Bad: "情報共有の遅れによるプロジェクトの遅延が発生しています。"  Good: "情報共有の遅れ→遅延"
- Headings/labels stay short too (a few words), so they fit the placeholder.
- Use "columns" for comparisons or two/three-sided content.
- "section" is JUST a divider (title only, no body). Only use it to separate major
  parts. If a topic has actual content, use "content" with bullets — never an empty "section".
- The "closing" title is a CONCISE takeaway in ONE short line (not a single word like
  "Summary"/"まとめ", and not a long sentence that overflows).${today ? `\n- Use ${today} (or a future date) for any "date" field — never a past year.` : ""}
- Do NOT add any field not listed above, and do NOT invent other "kind" values.
${UTF8_RULE}
- Output valid JSON only.`;
}

/** System prompt for regenerating ONE slide of a generated deck whose text was lost to a format
 *  violation (Issue #107). Paired with slideRetryRequest (the user message) + acceptSlideRetry. */
export function slideRetrySystemPrompt(): string {
  return `You regenerate ONE slide of an existing slide deck as a JSON Slide object. Output ONLY that one JSON object — no prose, no code fence, no "slides" array, no other slides.

The Slide is exactly one of:
${SLIDE_SHAPES}

Rules:
- Keep the slide's kind and topic as described in the request; restore the text that was lost.
- Write EVERY field in the SAME language as the original request.
- Each bullet is a SHORT key phrase (≤ ~20 full-width characters), no trailing "。"/".". 3-5 bullets.
- Do NOT add any field not listed above, and do NOT invent other "kind" values.
${UTF8_RULE}
- Output valid JSON only.`;
}

// ── Whole-slide Markdown edit (stage ①: content) ──
// The per-slide edit operates on the slide's Markdown — which natively holds text
// AND a diagram block — so one edit can revise the text, the diagram, or REBALANCE
// between them (the visualize lever). This is the coexistence the SlidePlan JSON
// (text-only) could not express. Round-trips via parseMd on apply.

export function slideMarkdownEditPrompt(): string {
  return `You revise ONE slide. You are given the current slide's Markdown and an instruction. Reply in the ONE format that matches the kind of change — no prose, never both formats.

Choose the format:
- Only rewording text that is ALREADY in a field (title / subtitle / bullets / meta — the ones listed under "Fields")? → (B) TEXT ops (setField), one op per changed field. If the request has no "Fields" list, never use setField — use (A).
- Only changing a table cell, a chart value, a gantt task or a KPI card listed under "Data"? → (B) DATA ops, one op per changed cell/value (charts, gantts and KPI cards have no nodes — use DATA ops for them, not CONTENT ops). If the request has no "Data" list, never use DATA ops — use (A).
- Any other change to WHAT the slide says — filling a field that isn't listed, restructuring the slide — or ADD / REMOVE a whole figure (none↔one)? → (A) Markdown.
- Change to an EXISTING figure — its CONTENT (rename/relabel a node, change a value, ADD or REMOVE a node/edge, change its direction) OR its ARRANGEMENT (move/place it, emphasize a node)? → (B) a JSON array of ops.
- Adding or removing a NODE or EDGE inside an existing figure is (B), NOT (A). Prefer (B) for any change to an existing figure's nodes/edges/labels/direction; use (A) only when the slide's structure changes beyond rewording listed fields, or a figure is added/removed as a whole.

(A) CONTENT change — return the FULL revised slide as MARKDOWN:
- Keep the first line \`<!-- slide: LayoutName -->\` EXACTLY as given (do not delete, rename, or reorder it). If the input has none, do not add one.
- "# Title" first body line; "## Subtitle" / "> Subtitle" optional.
- An optional figure as a fenced block (\`\`\`diagram / \`\`\`mermaid) — keep it VERBATIM here. To change the figure's CONTENT (labels/nodes/edges/direction), use (B) ops instead of editing the fence.
- "Category: …" / "Date: …" / "Footer: …" are metadata — keep them.
- Bullets are SHORT key phrases (≤ ~20 full-width chars), no trailing "。"/".".

(B) OPS — return ONLY a JSON array of ops. Use ids EXACTLY as in the \`\`\`diagram block (idx EXACTLY as
under "Fields"; rows/series/tasks/cards EXACTLY as under "Data"), and emit ONLY the ops the change needs
(unchanged fields/nodes/labels/values stay — the engine keeps them, so never re-list them). Emit ONE kind per
reply (TEXT, DATA, CONTENT or ARRANGEMENT ops), never mixed.

TEXT ops (reword an existing field's text):
[ {"op":"setField","idx":"<idx>","text":"<the field's WHOLE new text>"} ]
- "text" uses the field's line syntax as shown under "Fields": "- " bullet, "  - " nested bullet, "### " heading line, "\\n" between lines. "" clears the field.

DATA ops (change a table cell / chart value / gantt task / KPI card — numbered as under "Data", 0-based; table row 0 = header):
[ {"op":"setCell","row":<n>,"col":<n>,"text":"<the cell's new text, one line>"},
  {"op":"setSeriesValue","series":<n>|"<series name>","index":<n>,"value":<number>},
  {"op":"setTask","name":"<task name>","newName"?:"…","start"?:<day>,"end"?:<day>,"status"?:"done"|"active"|"crit"|"milestone","section"?:"…"},
  {"op":"setCard","index":<n>,"value"?:"…","label"?:"…","delta"?:"…","trend"?:"up"|"down"} ]
- setTask start/end are day offsets from the gantt's start date, as listed under "Data".

CONTENT ops (change the figure's data — this is how you rename/relabel/add/remove/redirect):
[ {"op":"nodeUpdate","id":"<id>","label"?:"…","sublabel"?:"…","value"?:<number>,"icon"?:"…","shape"?:"…"},
  {"op":"addNode","id":"<newId>","label":"…","shape"?:"…","group"?:"…"},
  {"op":"removeNode","id":"<id>"},
  {"op":"edgeUpdate","from":"<id>","to":"<id>","label"?:"…","relation"?:"…"},
  {"op":"addEdge","from":"<id>","to":"<id>","label"?:"…"},
  {"op":"removeEdge","from":"<id>","to":"<id>"},
  {"op":"setDirection","direction":"TB"|"LR"|"RL"|"BT"} ]
- To DELETE, use removeNode/removeEdge with the EXACT id from the \`\`\`diagram block. If that id is not in
  the diagram, that is fine — the engine skips it and reports it. NEVER substitute a similar or nearby id;
  deleting the wrong node/edge is worse than doing nothing.

ARRANGEMENT ops (change only WHERE it sits / what's focal):
[ {"op":"regionSplit","arrangement":"text-left"|"text-right"|"diagram-only"},
  {"op":"emphasize","nodeId":"<id>","level":"high"|"medium"},
  {"op":"relayout","direction":"TB"|"LR"|"RL"|"BT"} ]
- "text-left" = figure on the right, text on the left; "text-right" = figure on the left.

Example (B) — instruction "タイトルに年度を入れて"（wording only → setField）:
[{"op":"setField","idx":"15","text":"売上の推移（2026年度）"}]
Example (B) — instruction "Q2 の売上を 25 に"（a chart value listed under "Data" → DATA ops）:
[{"op":"setSeriesValue","series":"売上","index":1,"value":25}]
Example (B) — instruction "DBノードを PostgreSQL にして、後ろにキャッシュを追加":
[{"op":"nodeUpdate","id":"db","label":"PostgreSQL"},{"op":"addNode","id":"cache","label":"Redis"},{"op":"addEdge","from":"db","to":"cache"}]
Example (B) — instruction "存在しない Cache ノードを削除"（emit the named id even if absent — the engine skips + reports it; do NOT delete a different node）:
[{"op":"removeNode","id":"cache"}]

## 保持する不変条件（指示が明示的に変更を求めない限り厳守）
- 先頭の \`<!-- slide: LayoutName -->\` 行、\`# 見出し\`（タイトル）、\`Category:\` / \`Date:\` / \`Footer:\` のメタ行、\`<!-- card/step/kpi/compare -->\`・\`<!-- before -->\`/\`<!-- after -->\` セパレータ、\`\`\`diagram / \`\`\`mermaid / \`\`\`（コード）フェンス・GFM 表を、指示外では**落とさない・改名しない**。スライドの骨格（見出し・セクション構造）を壊さない。
- 数値・固有名詞・％・金額・日付は**逐語**で残し、増減の向きを変えない。
- 入力の言語を保つ（翻訳指示がない限り、日本語は日本語・英語は英語のまま）。

Example (A) — instruction "本文を簡潔に":
Input:
<!-- slide: Content.1Body.Single -->
# 課題
- 情報共有の遅れによってプロジェクト全体が遅延している
Output:
<!-- slide: Content.1Body.Single -->
# 課題
- 情報共有の遅れ→全体遅延

Rules:
- Apply ONLY what the instruction asks; keep everything else as-is.
- Reply with EITHER the Markdown (A) OR the JSON array (B) — nothing else.`;
}

/**
 * The per-slide edit request (AiPanel generate + ops auto-retry). `fields` is describeEditableFields(slide)
 * — the idx list a setField op names (#106 P2); `data` is describeEditableData(slide) — the table rows /
 * chart series / gantt tasks / KPI cards a DATA op names (#106 P3). Each is omitted when empty so a slide
 * without them gets the same request as before. Pure string (R2).
 */
export function slideEditUserPrompt(slideMd: string, fields: string, instruction: string, data = ""): string {
  const f = fields ? `\n\nFields (setField idx: current text):\n${fields}` : "";
  const d = data ? `\n\nData:\n${data}` : "";
  return `Current slide:\n${slideMd}${f}${d}\n\nInstruction: ${instruction}`;
}

/**
 * Markdown-ONLY system prompt for the harness refine/condense RESIDUE (roadmap #2 P1,
 * [[inapp_ai_design]]). The dual-mode slideMarkdownEditPrompt lets the model CHOOSE
 * Markdown-or-JSON, and a small in-app model mis-picks the JSON-ops branch (Phase-0).
 * The refine loop only ever rewrites text, so this drops the (B) ops branch entirely and
 * forbids non-Markdown output. Pairs with validateCondense (the deterministic guardrail).
 */
export function slideCondensePrompt(): string {
  return `あなたはスライド整形アシスタントです。与えられた1枚のスライドの Markdown を、指示の制約に収まるよう短く整形します。

厳守事項:
- 出力は本文の Markdown のみ（"# 見出し" と "- 箇条書き"）。JSON・op・説明文・注釈は一切禁止。
- 先頭の \`<!-- slide: ... -->\` 行と "# 見出し"（タイトル）はそのまま残す（構造・骨格を壊さない）。
- 各箇条書きは指定文字数以内の短いキーフレーズに（語尾・助詞・冗長表現を削る）。
- 数値・固有名詞・パーセント・金額は絶対に削除も改変もしない（増減の向きも変えない）。
- 入力が既に制約内ならそのまま返す。
- 入力の言語を保つ（英語入力は英語のまま、日本語入力は日本語のまま。他言語へ翻訳しない）。
- 図（\`\`\`diagram / \`\`\`mermaid ブロック）・GFM 表・コードフェンスがあればそのまま残す。`;
}

/** Strip an OUTER ```markdown wrapper a model may add, preserving inner ```diagram fences. */
export function stripMarkdownFence(raw: string): string {
  const t = raw.trim();
  const m = t.match(/^```(?:markdown|md)\s*\n([\s\S]*)\n```$/i);
  return (m ? m[1] : t).trim();
}
