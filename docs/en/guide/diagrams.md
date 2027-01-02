# Diagrams

Alledito diagrams are exported as **native shapes that remain editable in PPTX**. They are not pasted in as images, so when you open the exported `.pptx` in PowerPoint, you can tweak the boxes, arrows, and text directly. Because the preview (SVG) and the PPTX are generated from the same rendering logic, what you see is what you get.

There are two ways to author a diagram.

| Method | Notation | Available types |
|---|---|---|
| ` ```diagram ` | **DiagramSpec** (YAML / JSON) | **13 native types** |
| ` ```mermaid ` | Mermaid notation | The 13 types above plus **class / state / ER / mindmap** |

A diagram can take the place of body text on a single slide, and can also be placed inside [column dividers](/en/guide/markdown-authoring) such as `<!-- col -->`.

::: tip Which one should I use?
When in doubt, use ` ```diagram `. It is the canonical format Alledito was designed to render natively, and every field described below applies directly. Use the `mermaid` fence when you want to reuse existing Mermaid assets, or when you want to draw `class` / `state` / `ER` / `mindmap`.
:::

---

## The `diagram` fence — 13 native types

Inside a ` ```diagram ` fence, write a **DiagramSpec** with a `type:` in YAML (or JSON).

The following **13 native diagrams** can be authored (the values you specify for `type`):

| `type` | Purpose |
|---|---|
| `flowchart` | Flowchart (boxes, arrows, decision branches) |
| `network` | Network / architecture diagram (nodes with icons) |
| `orgchart` | Org chart, hierarchy, breakdown |
| `sequence` | Sequence diagram (interactions over time) |
| `timeline` | Timeline, chronology, roadmap |
| `quadrant` | Four-quadrant matrix (2×2) |
| `pie` | Pie chart (composition) |
| `gantt` | Gantt chart (schedule) |
| `journey` | Customer journey (with satisfaction scores) |
| `xychart` | Bar, line and area charts, waterfall |
| `scatter` | Scatter / bubble chart (relation of two numbers) |
| `radar` | Radar chart (multi-axis comparison) |
| `kpi` | KPI cards (large number tiles) |

::: details The 13 types at a glance — node-based vs. chart-based
DiagramSpec has two families.

- **Node-based** (`flowchart` / `network` / `orgchart` / `sequence` / `timeline`) share the vocabulary of `nodes` (`id` / `label` / `shape` / `icon` / `class` / `group` …) and `edges` (`from` / `to` / `label` …).
- **Chart-based** (`quadrant` / `pie` / `gantt` / `xychart` / `scatter` / `radar` / `kpi`) usually set `nodes: []` and write their data in a top-level field dedicated to each `type` (`quadrant:` / `gantt:` / `xychart:` / `scatter:` / `radar:` / `kpi:`). (Only `pie` also carries values on its nodes.)

`nodes` is always a required field. When a chart-based diagram does not use nodes, write `nodes: []` explicitly.
:::

::: tip Figure titles, and text that is not drawn
A figure's `title` appears as a small heading above it **when the slide holds two or more figures, tables or images** (two pies for "FY2024" and "FY2025", for example). A lone figure's title is not drawn, so put it in the slide title (pies, `xychart`, `scatter` and `radar` draw theirs even alone).

Text in a field that the type does not use, such as `groups` on a pie, is not drawn. The review reports it as `figure-text-lost` and names the text.
:::

Below are minimal examples of all 13 types. Paste them straight into a fence and they render.

### flowchart — Flowchart

Boxes and arrows. `shape` can be `rect` / `rounded_rect` / `diamond` / `circle` / `oval` / `hexagon` (defaults to `rect` when omitted). Adding a `label` to an edge lets you express branch conditions and the like.

```diagram
type: flowchart
direction: LR
nodes:
  - { id: a, label: Start, shape: rounded_rect }
  - { id: b, label: Decision, shape: diamond }
  - { id: c, label: Done }
edges:
  - { from: a, to: b }
  - { from: b, to: c, label: OK }
```

A box can carry a short extra line in `sublabel` (a number such as "−12%" is drawn larger than the name). Use `lanes` to split the flow by who does what, and `groups` to put a frame around some boxes. A group with a `parent` is a frame inside another frame.

```diagram
type: flowchart
direction: LR
lanes:
  - { id: sales, label: Sales }
  - { id: acc, label: Accounting }
nodes:
  - { id: r, label: Receive invoice, lane: sales }
  - { id: c, label: Check it, sublabel: 2 days, lane: acc }
edges:
  - { from: r, to: c }
```

### network — Network diagram

Same structure as `flowchart`, but each node carries an `icon`. Many built-in icons are available, such as `server` / `database` / `cloud`, and they are drawn as native glyphs in PPTX too.

```diagram
type: network
nodes:
  - { id: web, label: Web, icon: server }
  - { id: db,  label: DB,  icon: database }
edges:
  - { from: web, to: db }
```

::: tip Icon names
Many icon names are available (`server` / `database` / `cloud` / `router` / `firewall` / `loadbalancer` / `user` / `storage` …), and aliases are recognized too. When you let the AI generate a diagram, it is given the list of available icons, so an appropriate icon is chosen automatically. → [AI setup](/en/guide/ai-setup)
:::

### orgchart — Org chart

`direction: TB` (top to bottom) draws the hierarchy. Each edge is a "parent → child" reporting line.

```diagram
type: orgchart
direction: TB
nodes:
  - { id: ceo, label: CEO }
  - { id: cto, label: CTO }
  - { id: cfo, label: CFO }
edges:
  - { from: ceo, to: cto }
  - { from: ceo, to: cfo }
```

### sequence — Sequence diagram

`nodes` are the participants, and `edges` are **messages in order** (the position within the array becomes the message index). Optionally you can add `fragments` (`alt` / `loop` / `opt` / `par` enclosing frames) and `activations` (active spans on a lifeline).

```diagram
type: sequence
nodes:
  - { id: u, label: User }
  - { id: s, label: Server }
edges:
  - { from: u, to: s, label: request }
  - { from: s, to: u, label: response }
fragments:
  - { kind: opt, label: if cached, from: 1, to: 1 }
```

::: details Specifying fragments / activations
- `fragments`: `kind` is `alt` / `loop` / `opt` / `par`. `from` / `to` are a range of message indices (0-based, inclusive on both ends). `alt` / `par` can have `dividers` (`else` / `and` divider lines).
- `activations`: `{ participant, from, to }` marks the span in which a specific participant's lifeline is "processing."
- Asynchronous messages (Mermaid's `-)`) are specified on the edge with `style: { async: true }`.
:::

### timeline — Timeline

Arrange `nodes` in chronological order. The cards below a period hold its events (`attributes`, one card each) or a single description (`sublabel`). Grouping consecutive periods with `group:` creates phase bands. No edges are needed. When every name begins with a date ("2012 Founded", "2020/04 Start"), the distances follow the dates; they stay equal when a name has no date or when two dates are too close together for their texts.

```diagram
type: timeline
nodes:
  - { id: p1, label: 2023 Planning, attributes: [Market research, Budget approved], group: Phase 1 }
  - { id: p2, label: 2024 Development, group: Phase 1 }
  - { id: p3, label: 2025 Launch, group: Phase 2 }
```

### quadrant — Four-quadrant matrix

Set `nodes: []`, and in the `quadrant` object write the endpoints of each axis (`xLow` / `xHigh` / `yLow` / `yHigh`), the label for each quadrant (`q1` top-right, `q2` top-left, `q3` bottom-left, `q4` bottom-right), and the plotted points (`points`, where `x` / `y` are 0–1).

```diagram
type: quadrant
nodes: []
quadrant:
  xLow: Low cost
  xHigh: High cost
  yLow: Low impact
  yHigh: High impact
  q1: Top priority
  q2: Consider
  q3: Drop
  q4: Runner-up
  points:
    - { label: Initiative A, x: 0.2, y: 0.8 }
```

**A 2×2 with cost as circle size** — write a `size` for the points and they become circles whose area is the size, in a wide figure that fills its frame. Short numbers go inside the circles; names that do not fit go beside them.

```diagram
type: quadrant
nodes: []
quadrant:
  xLow: Hard to start
  xHigh: Easy to start
  yLow: Low impact
  yHigh: High impact
  q1: Start now
  q2: Plan
  q3: Drop
  q4: Spare time
  sizeLabel: cost
  highlight: [Start now]
  colors:
    - { name: Start now, color: accent1 }
    - { name: Plan, color: accent2 }
  points:
    - { label: "1", x: 0.86, y: 0.84, size: 300 }
    - { label: "2", x: 0.7, y: 0.65, size: 200 }
    - { label: "3", x: 0.22, y: 0.8, size: 3200 }
    - { label: "4", x: 0.68, y: 0.3, size: 80 }
    - { label: "5", x: 0.2, y: 0.25, size: 900 }
```

- `sizeLabel` says what the size means. It is written under the figure (the words before it are Japanese: 円の大きさ).
- `highlight` fills the quadrants it names lightly and fades the other circles. Point names work too.
- `colors` sets a colour per quadrant or point name (`accent1` to `accent6`, or `"#RRGGBB"`). Circles with a written colour do not fade outside the highlight.
- A name is always written inside the quadrant of its point; a long one goes on two or three lines.
- When sizes differ very much, the smallest circles are drawn at a size that can still be seen (about 11pt across), and the figure says so in Japanese under the axis (小さい円は実際より大きく表示).
- A circle that would reach out of the figure is moved inward until it fits.
- `highlight` and `colors` also work without `size`.

### pie — Pie chart

Give each node a positive numeric `value`. Slices are drawn in proportion to the values.

```diagram
type: pie
nodes:
  - { id: a, label: Domestic, value: 60 }
  - { id: b, label: Overseas, value: 40 }
```

Write `style: doughnut` in `pie` for a doughnut. `center` is the text in the hole; after a line break (`\n`) it is smaller. `highlight` lists the slices that keep their colour (also on a plain pie).

```diagram
type: pie
pie:
  style: doughnut
  center: "144m\nFY25"
nodes:
  - { id: a, label: Domestic, value: 72 }
  - { id: b, label: Overseas, value: 56 }
  - { id: c, label: New, value: 16 }
```

### gantt — Gantt chart

Set `nodes: []`, and in the `gantt` object write `startDate` and `tasks`. `start` / `end` are the number of days elapsed since `startDate`. `status` is `done` / `active` / `crit` / `milestone`.

```diagram
type: gantt
nodes: []
gantt:
  startDate: 2025-01-01
  tasks:
    - { name: Requirements, section: Design, start: 0,  end: 10, status: done }
    - { name: Implementation,     section: Development, start: 10, end: 30, status: active }
```

**A plan for a report (`style: roadmap`)** — task names go inside the bars, each `section` heads its rows on the left, and years with their halves, quarters or months head the time axis. Tasks of one `section` that do not overlap share a row, so the text stays large even in a plan of several years. A dashed line rises from each `milestone`.

```diagram
type: gantt
nodes: []
gantt:
  startDate: "2027-04-01"
  style: roadmap
  yearStart: 4
  tasks:
    - { name: One web order form, section: Orders, start: 0, end: 255 }
    - { name: Shared item codes, section: Orders, start: 273, end: 547 }
    - { name: Two inspection lines, section: Plant, start: 182, end: 547 }
    - { name: Investment decision, section: Gates, start: 365, end: 365, status: milestone }
```

- `yearStart` is the month a year starts with: `4` gives Japanese fiscal years (2027年度); without it, calendar years from January (2027年). The heading is written in Japanese.
- `phases` adds a band of phases right under the years. `start` and `end` are days, as for tasks, so the band lines up with the year columns. Example: `phases: [{ name: Foundations, note: One order screen, start: 0, end: 366 }]`
- `colors` sets the bar colour per task or `section` name; phase names work too. Example: `colors: [{ name: Plant, color: accent2 }]`. There is no legend for them: when the row heads do not explain a colour, say what it means next to the figure
- A name that does not fit in its bar goes on two lines, or else beside the bar. The colour legend appears only when there are two or more statuses.
- The slide form has the same switch: "Show task names inside the bars".

### journey — Customer journey

`nodes` are experience steps. `value` is the satisfaction score (1–5), `group` is the section, and `attributes` are the actors involved.

```diagram
type: journey
nodes:
  - { id: s1, label: Search, value: 3, group: Discovery, attributes: [User] }
  - { id: s2, label: Purchase, value: 5, group: Conversion, attributes: [User] }
```

### xychart — Bar, line and area charts

Set `nodes: []`, and in the `xychart` object write the axis labels, `categories`, and `series`. Each series has `kind: bar`, `line` or `area`. `values` must contain the same number of entries as `categories`.

```diagram
type: xychart
nodes: []
xychart:
  xlabel: Quarter
  ylabel: Revenue
  categories: [Q1, Q2, Q3, Q4]
  series:
    - { kind: bar, name: "2024", values: [10, 14, 13, 18] }
```

::: tip Mixing bars and lines
Mixing `kind: bar` and `kind: line` in `series` lets you draw a combo chart (e.g., actuals as bars, targets as a line).
:::

- A negative bar hangs down from the 0 line, and the value axis is chosen to fit the values. To choose it yourself, write `ymin` / `ymax`; values outside that range are cut at the edge and reported as `chart-value-outside-axis`.
- Numbers such as years work as category names without quotes: `categories: [2023, 2024]`.
- Write numbers without commas (`1200`, not `1,200`), and put a category name that contains a comma in quotes, as in `"Under 1,000"`. When the number of `values` does not match the `categories`, the review reports `chart-data-mismatch`; values beyond the last category are not drawn.

#### Stacked, sideways and waterfall charts

Add these fields to `xychart` to change its form. All of them are optional.

| Field | Value | Meaning |
| --- | --- | --- |
| `style` | `clustered` (default), `stacked`, `percent`, `waterfall` | Side by side, piled up, shares of 100%, or steps from one total to the next |
| `horizontal` | `true` | Bars run sideways, the first category on top (bars only) |
| `labels` | `true` | Write the values; with `stacked`, also the sum of each bar |
| `totals` | list of category names | `waterfall`: the bars that are totals and stand on 0 |
| `highlight` | list of category or series names | Keep these in colour and fade the rest |

```diagram
type: xychart
nodes: []
xychart:
  ylabel: USD m
  style: stacked
  labels: true
  categories: [2023, 2024, 2025]
  series:
    - { kind: bar, name: Domestic, values: [68, 70, 72] }
    - { kind: bar, name: Overseas, values: [31, 42, 56] }
```

A waterfall has one bar series. Name its total bars in `totals`, and write the steps between them as positive (up) or negative (down) amounts. Steps up are green, steps down are red, and totals take a colour of the template.

```diagram
type: xychart
nodes: []
xychart:
  ylabel: USD m
  style: waterfall
  labels: true
  totals: [FY24, FY25]
  categories: [FY24, Sales, Costs, Staff, Ads, FY25]
  series:
    - { kind: bar, name: Profit, values: [50, 18, 9, -7, -5, 65] }
```

#### Two axes, targets, growth and notes

What a report usually adds to a chart. All fields are optional and can be combined.

| Field | How to write it | Meaning |
| --- | --- | --- |
| `axis: right` (on a series) | `{ kind: line, axis: right, … }` with `ylabel2: Margin (%)` | A line in another unit, read on the right. Its range is automatic, or `ymin2` / `ymax2` |
| `legend: end` | | Writes each line's name and last value at its right end instead of a legend |
| `lines` | `[{ value: 120, label: Target }]` | A dashed line across the chart at a target or an average |
| `kind: target` (a kind of series) | `{ kind: target, name: Target, values: [90, 85, 80] }` | A short mark on each bar for a target of its own |
| `growth` | `{}` or `{ from: 2022, to: 2026, label: "+15% a year" }` | An arrow from the first to the last category with the change in %; `label` replaces the words |
| `notes` | `[{ at: Apr, text: Price raised }]` | A short note pointing at the value of a category; `series` picks a series |
| `table` | `[{ name: Growth, values: ["+31%", "+4%"] }]` | Figures or words in line with the bars: columns to the right of horizontal bars, rows under the names of upright ones, in the order of the categories. With `labels: true` the numbers of the value axis are left out. A `highlight`ed category gets a band and bold text all the way across |
| `groups` | `[{ from: Price, to: New stores, label: Sales +7 }]` | A bracket over several bars, with a few words |
| `colors` | `[{ name: West, color: accent2 }]` | The color of a series, or of a category when there is one bar series: `accent1` to `accent6` or `"#RRGGBB"`. `accent2` is the color of `var(--accent2)` in a layout block, so text and other slides can match (where a template repeats an accent, the later one becomes a lighter or darker shade that can be told apart, also for the text of that layout block). Also for `pie`, and for `scatter` series |
| `style: range` | two bar series: low values, high values | Bars that do not start at 0, such as price ranges |

```diagram
type: xychart
nodes: []
xychart:
  labels: true
  ylabel: Sales
  ylabel2: Margin (%)
  categories: [2022, 2023, 2024, 2025, 2026]
  series:
    - { kind: bar, name: Sales, values: [82, 95, 110, 126, 144] }
    - { kind: line, axis: right, name: Margin, values: [4.1, 4.8, 6.2, 7.5, 8.9] }
```

Numbers of bars and lines that would meet move inside the bar or below the line by themselves.

Settings that have no effect and numbers that do not add up are reported as `chart-setting`, and so are setting names that do not exist (`stacked: true` should be `style: stacked`): for example `horizontal` with a line series, a total that differs from the sum of the steps, or a `highlight` name that is not in the chart.

### scatter — Scatter and bubble charts

Points on two number axes. Each point in `series` has `x`, `y` and an optional name (`label`). With `size`, the area of the circle shows a third number (a bubble chart).

```diagram
type: scatter
nodes: []
scatter:
  xlabel: Market growth (%)
  ylabel: Margin (%)
  sizeLabel: Sales
  highlight: [Overseas]
  series:
    - points:
        - { label: Domestic, x: 2, y: 12, size: 72 }
        - { label: Overseas, x: 14, y: 9, size: 56 }
        - { label: New, x: 22, y: 3, size: 16 }
```

- To colour groups differently, write one series per group and give it a `name`.
- `sizeLabel` says what the bubble size means and is written after the x axis name. `highlight` takes point or series names.
- The axis ranges are chosen to fit the values. To choose them yourself, write `xmin`, `xmax`, `ymin`, `ymax`.

### radar — Radar chart

Set `nodes: []`, and in the `radar` object write `axes` (axis labels), `max` (the maximum axis value), and `series`. Each series' `values` must have the same number of entries as `axes`.

```diagram
type: radar
nodes: []
radar:
  axes: [Speed, Quality, Price, Support]
  max: 5
  series:
    - { name: Us, values: [4, 5, 3, 4] }
    - { name: Competitor, values: [3, 3, 5, 2] }
```

::: tip Exporting as native PowerPoint charts (`pie` / `xychart` / `scatter` / `radar`)
By default charts are exported as groups of shapes, so the preview and the PPTX look the same. Choosing
"Editable charts" in **📁 File**, or passing `charts: "native"` to the MCP `export_pptx` tool, turns these four types into native PowerPoint charts (with
their data embedded), so the recipient can fix numbers or colours via "Edit Data" in PowerPoint. The preview,
HTML export and `get_slide_image` keep drawing them as shapes, so they are an **approximation** of what
PowerPoint shows (PowerPoint draws native charts itself). All other diagrams are still exported as shapes,
and so are a `waterfall` that goes below 0 and a `percent` chart with a line. The sums of a stacked chart and the values of
a `waterfall` are the columns 「合計」 and 「値」 of the data sheet: update them too when you change the numbers.
The sheet of a `style: range` chart has the low value and the width (high minus low). Lines at a value, the growth arrow and notes
are shapes inside the chart: they move with it, but keep their place and words when a number changes. Click the chart, then the
shape, to move or rewrite one.
:::

### kpi — KPI cards

Set `nodes: []`, and in the `cards` of the `kpi` object arrange large number tiles. `value` / `delta` are strings (units may be included), and `trend` is `up` / `down`.

```diagram
type: kpi
nodes: []
kpi:
  cards:
    - { value: "¥1.2M", label: Monthly revenue, delta: "+12%", trend: up }
    - { value: "98%",   label: Uptime,   delta: "-1%",  trend: down }
```

---

## The `mermaid` fence — 4 more types

When you write Mermaid notation in a ` ```mermaid ` fence, Alledito converts it to a native diagram as far as it can. In addition to the 13 types above, the following 4 types are available **only via `mermaid`**:

| Type | Mermaid notation |
|---|---|
| **class** (class diagram) | `classDiagram` |
| **state** (state diagram) | `stateDiagram-v2` |
| **ER** (ER diagram) | `erDiagram` |
| **mindmap** (mind map) | `mindmap` |

### Colors and lines of a flowchart

The colors and lines a `flowchart` asks for are drawn as well.

```mermaid
flowchart LR
  A[Intake]:::hot ==> B[Review]
  B -.-> C[On hold]
  B --- D[Ledger]
  classDef hot fill:#f96,stroke:#930
  style D fill:#eef2ff,stroke:#36c,stroke-dasharray:5 5
  linkStyle 1 stroke:#c00
```

- `classDef`, `class`, `:::`, `style` (also for the frame of a `subgraph`) and `linkStyle` are read, with `fill`, `stroke`, `stroke-width`, `stroke-dasharray`, `color` and `font-weight`.
- `==>` is a thick line, and `---` is a line without an arrowhead.
- The shape of lines (curved, right-angled) and `classDef` in figures other than `flowchart` are not applied.

### class — Class diagram

Draws compartments of attributes and methods, along with UML relationships such as inheritance and composition.

```mermaid
classDiagram
  class User {
    +String name
    +login()
  }
  class Admin
  User <|-- Admin
```

### state — State diagram

Using `[*]` as the start/end pseudo-state, draws transitions between states.

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Running: start
  Running --> [*]: stop
```

`state Name { … }` draws a frame around the states in it. Frames can be nested, and a transition may start or end at the frame itself. `direction LR` near the top lays the diagram out from left to right.

```mermaid
stateDiagram-v2
  [*] --> Active
  state Active {
    [*] --> Idle
    Idle --> Running: start
    Running --> Idle: stop
  }
  Active --> [*]
```

### ER — ER diagram

Draws entities and their cardinality in crow's-foot notation (one-to-many, etc.).

```mermaid
erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE_ITEM : contains
```

### mindmap — Mind map

Draws a hierarchy branching out from a central theme.

```mermaid
mindmap
  root((Product))
    Quality
      Defect rate
      Inspection
    Speed
    Cost
```

::: warning Mermaid that cannot be converted to PPTX
Mermaid diagrams such as `gitGraph` / `sankey` / `C4` (`C4Context` and the like) cannot be mapped to Alledito's native shapes, so **they cannot be drawn in PPTX**.

By default, slides containing these are **rejected on PPTX export** (they never disappear silently). Replace them with one of the following:

- Any of the 13 native types (` ```diagram `)
- Convertible Mermaid (`class` / `state` / `ER` / `mindmap`, and notations equivalent to the 13 types)

See the [FAQ](/en/guide/faq) and [output constraints](/en/guide/faq) for details.
:::

---

## Adjusting the design

The **content** of a diagram (what to draw) is written in Markdown (the `diagram` / `mermaid` fence), and the **design** (placement, orientation, emphasis) is adjusted in the visual editor. These two layers are independent, so rewriting the content preserves your design intent.

- **Orientation** — `direction: TB / LR / BT / RL` (node-based) changes the overall flow direction. In Mermaid, write `flowchart LR`. In a narrow box, the boxes get narrower and the direction you wrote is kept. Only when the text would still be too small to read is the figure drawn in the other direction, and the issue list then shows `diagram-turned`. A figure with its own `layout:` is never turned.
- **Colors and lines** — Use a node's `style:` (`fill`, `border`, `border_width`, `border_dash`, `font_color`, `font_bold`) and an arrow's `style:` (`color`, `width`, `dash`, `arrow`). `arrow: false` is a line without an arrowhead. Without them, the template's colors are used. "Box style" and "Line style" in the slide form change the same settings.
- **Grouping** — Add `group:` to nodes and define frames in `groups:` to bundle them within a dotted frame (nesting is allowed up to 3 levels deep).
- **Class styles** — Define named styles (fill, border, font) in `classDefs:` and reference them from a node's `class:` to specify the look of multiple nodes at once.
- **Manual placement** — Dragging and resizing a node in the preview saves the result as that node's `override` (absolute coordinates).

::: tip Let the AI handle it
Diagrams can be generated in two stages: "decide the type → generate with instructions specific to that type." This makes it more likely you get the type of diagram you intended, and natural-language edits to an existing diagram ("change the orientation from vertical to horizontal," "emphasize this node," etc.) can be applied only after being validated by the adoption gate. → [AI setup](/en/guide/ai-setup) / [MCP](/en/guide/mcp)
:::

---

## Troubleshooting

**The diagram does not render**
: There may be a syntax error in the YAML / JSON of your `diagram` fence. The editor shows the reason, so check `type:` and the required fields for that type (see each example on this page). Reference errors are also detected, such as an edge referencing a nonexistent node ID or a duplicate node ID.

**A chart-based diagram says "no nodes"**
: `nodes` is always required. When drawing `quadrant` / `gantt` / `xychart` / `radar` / `kpi`, write `nodes: []` explicitly.

**A Mermaid diagram cannot be turned into PPTX**
: `gitGraph` / `sankey` / `C4` are not convertible. As noted in the warning above, replace them with a supported diagram.

Related pages: [Markdown](/en/guide/markdown-authoring) · [Templates](/en/guide/templates) · [AI setup](/en/guide/ai-setup) · [FAQ](/en/guide/faq)
