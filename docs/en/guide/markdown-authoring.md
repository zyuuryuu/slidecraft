# Markdown Authoring Guide

Alledito splits the Markdown you provide into "one-slide-at-a-time" blocks, interprets each block as a structure of title, body, figures, and so on, and then flows it into your template's colors, fonts, and layouts. This page gives a comprehensive overview of the Markdown notation for building slides.

Placement and styling are delegated to the template and the engine, so you can produce polished slides without shrinking font sizes by hand or micro-specifying coordinates. Only the notation for figures (diagrams) is extensive, so it lives in its own page: [Diagrams](/en/guide/diagrams).

::: tip Prerequisite
If you haven't installed the app yet, start with [Installation](/en/guide/installation). Alledito's philosophy (write → see → export) is also touched on at the top of each page.
:::

---

## Slide separator `---`

A line that is nothing but `---` (a horizontal rule) marks **the boundary of a single slide**. One slide is generated for each separator.

```markdown
# 最初のスライド

- ポイント1
- ポイント2

---

# 次のスライド

本文テキスト。
```

The example above produces two slides. The separator is a line whose beginning is `---` and nothing else. A GFM table's delimiter row (`|---|---|`) carries the leading pipe of a cell, so it is never confused with a slide separator.

::: tip
A leading blank line is fine. The parser skips over any leading blank line that a separator leaves behind.
:::

---

## Title, subtitle, and body

Within a single slide, the role of each line is determined by its heading level and line type.

| Notation | Role |
|---|---|
| `# 見出し` | The slide's **title** |
| `## 見出し` or `> 引用` | **Subtitle** (two or more `##` on one page are headings in the body) |
| `- ` / `* ` bullets, paragraphs | **Body** |
| `1. ` / `1) ` numbered lists | **Body** (auto-numbered; saved back as a `1.` `2.` … sequence) |
| `### 見出し` | A **subheading** inside a group (column/card/step) |
| `**太字**` / `*斜体*` | Inline styling |

```markdown
# 2026年 事業計画
> 第2四半期レビュー

- 売上は前年比 **+12%**
- 新規顧客は *120 社*
```

A few behaviors are worth keeping in mind.

- Only the first `#` becomes the title. Any `#` lines beyond the first are treated as body.
- The subtitle can be specified with either `##` or `>` (a blockquote). However, `>` only becomes a subtitle when placed **immediately after the title and before the body begins**. A `>` that appears after the body has begun becomes an ordinary body line with the quote marker stripped.
- Only one subtitle is picked up, too.
- A comment-only line (`<!-- memo -->`) does not appear in the output, and **neither does a multi-line comment** whose `<!--` and `-->` are on different lines. A line with body text after `-->` (or before `<!--`), or a comment never closed with `-->`, is not removed and shows as body text (directive comments such as separators are not affected).

::: warning A common mix-up
If you put a `>` line in the middle of the body, it is displayed as "body with the `>` stripped," not as a blockquote. Note that Alledito's Markdown is not a general-purpose Markdown viewer but a converter into slide structure.
:::

---

## Meta information `Category:` / `Date:` / `Footer:`

On title slides, lines beginning with `Category:` / `Date:` / `Footer:` are treated as **meta information** and flowed into the template's corresponding frames (category, date, footer).

```markdown
# 2026年 事業計画
> 第2四半期レビュー

Category: 経営会議
Date: 2026-07-07
Footer: 社外秘
```

Points to remember:

- There are only three keys: `Category` / `Date` / `Footer` (case-insensitive). If any one of the three is present, that slide is treated as a title-type slide (a layout with meta frames is more likely to be chosen).
- Other keys such as `Meta:` or `Summary:` are **not treated as meta and become body lines**. Only the three above are treated specially.
- When you want to use a specific layout rather than leaving it to automatic selection, write `<!-- slide: LayoutName -->` on the first line of the block. Normally you can omit this and leave it to automatic selection (`auto`).

```markdown
<!-- slide: Title.1Title.Single -->
# 表紙タイトル
```

---

## Conclusion band `Takeaway:` / source line `Source:`

Content slides can carry two **field rows** (a one-line `Key: value`) besides the body. When the template has a dedicated box for one, a layout with that box is chosen automatically and the row is flowed into it.

- `Takeaway:` — **the slide's conclusion in one line**. To keep "one slide, one message", write one on every content slide; the body then only supports it. Goes into the callout box (e.g. `Content.1Body.Single+1Callout` in Tech Report).
- `Source:` — **where the data comes from**. Always write one on slides that show numbers, tables or charts. Goes into the source box (e.g. `Content.1Body.Single+1Source` in Tech Report, or `Table.1Table.Single+1Source` for a table).

```markdown
# 地域別人口

| 地域 | 人口 |
|---|---|
| 東京 | 1400万 |

Takeaway: 人口は首都圏へ一極集中が続く
Source: 総務省 2025
```

Points to remember:

- The keys are `Takeaway` / `Source` (case-insensitive; `Kicker` below works the same way). They may appear anywhere in the slide (on export they are gathered after the slide body).
- Repeating a key adds one paragraph per line to its box (e.g. two sources).
- Unlike `Category:` and the other meta keys, a field row does not turn the slide into a title-type slide.
- They also work on slides with region separators (`<!-- col -->` / `<!-- card -->` …): the row belongs to the whole slide, not to the last region.
- A `Source:` line inside a code fence stays code.
- If the template (or the pinned layout) has no box for the row, the row is exported at a **fixed fallback place** instead (#597), and `get_deck_issues` reports one info (`field-row-rescued`). Templates that have the box keep putting the row in it.

  | Row | Where it goes when there is no box |
  | --- | --- |
  | `Source:` | A small (11pt) note "出典：…" drawn right under the content (body, table, figure or cards). When it does not fit on one line it wraps, and the content area gets that much shorter. No second "出典：" is added when the value already names itself (出典, 資料, 注, Source, Note …), and a slide without Japanese text gets "Source: " instead |
  | `Takeaway:` | Added as a bold first line of the body. On a slide with only a table, figure or image, drawn as a bold line above it, and the visual's box gives up that height (#973) |
  | Subtitle (`>` or `##` under the title) | Drawn as a line above the body, table or figure, and the boxes below give up that height. With cards or steps it goes in the gap between the title and the cards. On a slide with only a title and a subtitle it goes into a free box, or below the title (#1110) |
  | `Category:` (cover) | Added as one more line at the end of the subtitle (in the subtitle's place when there is no subtitle) |

- When there is no fallback place either (e.g. `Takeaway:` on a cards/KPI-only slide — there is no body or visual to add it to), the row is **not exported** and `get_deck_issues` warns that the layout has no box for the `Takeaway:` row. Move it into the body, or use a template that has the box.
- The fallback is for export and preview only. In Markdown the row stays a `Source:` (etc.) row; reading the deck back does not mix it into the body.

## Category line `Kicker:`

`Kicker:` is the **small category line above a content slide's title** (e.g. `SECTION 02 · Cost analysis`). It is a field row like `Takeaway:` / `Source:`: if the template has a box whose name starts with `Kicker` / `Eyebrow`, a layout with that box is picked automatically and the row goes into it.

```markdown
# コスト構造の内訳

- 人件費が 6 割
- 外注費が増加

Kicker: SECTION 02 · コスト分析
```

Things to know:

- **All six built-in templates, and templates made with "Create template", have a layout with a Kicker box, `Content.1Body.Single+1Kicker`.** Writing a `Kicker:` row picks that layout automatically and draws the row above the title.
- **When the chosen layout has no such box** (a page that also has a `Source:`, two columns or a table, or a template without the box), the row is drawn small in the space right above the title, and `get_deck_issues` lists it as information. If there is no space above the title, the row is not exported and a warning says so. The AI guide (`get_authoring_guide`) mentions `Kicker:` only for templates that have the box.
- **The category line of a title slide is still `Category:`.** Writing `Kicker:` does not turn a slide into a title slide, and `Category:` keeps its meaning.
- **To show which chapter a slide belongs to, use a chapter cover's `<!-- section -->` (below)**: on templates with a footer box, each slide from a chapter cover onward gets its chapter's name in the footer automatically. Use `Kicker:` for a label other than the chapter name.

## Tag `Sticker:` / chapter list `Tracker:` at the top right

Both add a small line at the top right of a page. They need no box of their own, so they work on every template.

```markdown
<!-- section -->
# 現状

Tracker: on

---

# 売上の伸びは冷凍に集中している

- 冷凍だけが 2 桁で伸びる

Sticker: 試案
```

- `Sticker:` is a **short tag** for the state of that page ("Draft", "Preliminary"). It appears only on the page you write it on.
- On a template whose title fills the top of the page, both go right below the title. If there is no room there either, the issue list says so.
- `Tracker: on` shows the **list of chapters** at the top right, with the current one coloured. Write it once: every content page from there on has it, until a page that says `Tracker: off`. The chapters come from the `<!-- section -->` covers each time, so adding or renaming a chapter needs no other change. Covers, chapter covers and the table of contents never show it.
- Where a two-line title leaves little room, the list becomes short ("2/5 Issues").
- In PowerPoint they are ordinary shapes you can move and edit.

---

## Official documents and reports (numbered headings, notes, sources)

These forms, common in official documents and reports, render as intended (measured in #597):

| What you want | How to write it | Result |
| --- | --- | --- |
| Numbered slide title | `# 1. 調査の概要` / `# 1.1 背景` | Becomes the title, number included |
| Numbered sub-heading inside a slide | `### 1.2 目的` | A sub-heading line |
| "1.1 …" in the body | `1.1 背景` or `- 1.1 背景` | Shown literally (not auto-numbered) |
| Auto-numbered list | `1. item` / indented `1. sub-item` | A PowerPoint auto-numbered list |
| Notes | `※ 数値は 10 月時点` / `※1 …` / `注）…` | At the end of the body: small, in the place of the source, above it. In the middle of the body: an ordinary paragraph |
| Source | `Source: 総務省 2025` | Goes into the source box, headed "出典：" ("Source: " on a slide without Japanese text); on a template without one, a small "出典：" line under the content (table above) |

Watch out for:

- Write slide titles with `#`. `## 2. 対応方針` is read as a **subtitle**, leaving the slide without a title (`get_deck_issues` reports a missing title).
- Write sources as `Source:` (ASCII). A line written as `出典：…` is treated as **ordinary body text** and does not go into the source box or the source line (it is not an alias, so existing Markdown keeps exporting as before).
- `1. ` at the start of a body line becomes an auto-numbered item. To show "1." as plain text, continue the number (`1.1`) or use `（1）`.

## GFM tables

A standard GFM (GitHub Flavored Markdown) table becomes a **native PPTX table** (cells editable in PowerPoint), not an image. It enters the body area as a table with a header row.

```markdown
# 比較表

| 項目 | 旧プラン | 新プラン |
|------|---------|---------|
| 料金 | ¥1,000  | ¥800    |
| 容量 | 10 GB   | 30 GB   |
```

- A table is recognized as the pair of a `| … |` row and the delimiter row that immediately follows it (`|---|---|`).
- It becomes a native table wherever it appears in the body. Two tables go into separate regions ([Two or more visuals on a slide](#two-or-more-visuals-on-a-slide)).
- Because the table is not rasterized, you can edit its cells directly in the resulting PPTX.

### Column alignment `:-:`

The delimiter row sets each column's alignment: `:--` left, `:-:` center, `--:` right. With plain `---`, a column of numbers is right-aligned and the rest left-aligned.

Write `<br>` to start a new line inside a cell.

### Highlighted columns, rows and cells `<!-- highlight: … -->`

One line right below a table makes the recommended option or the total row stand out in a pale color. In PowerPoint it is ordinary table shading and borders.

```markdown
# Option B is the best overall

| Criterion    | Option A | Option B (recommended) |
|--------------|:--------:|:----------------------:|
| Initial cost | 1.2M     | 0.6M                   |
| Migration    | 6 months | 4 months               |
<!-- highlight: col=3 -->
```

| Notation | Effect |
|---|---|
| `col=3` | Tints and outlines column 3 |
| `row=5` | Tints and outlines row 5 (the header is row 1) |
| `cell=2,3` | Tints only the cell at row 2, column 3. A range is `cell=2,1:2,3`; to point by text, `cell="Yes"` |

- Colors come from the template's theme. Choose `accent1` to `accent6`, as in `<!-- highlight: col=3 accent2 -->` (default `accent1`).
- You can write several lines. Where they overlap, the later one wins.
- A line that has no effect, such as one pointing outside the table, is reported by the review as `table-highlight-invalid`.
- In the form, select a cell and use the "Align" and "Highlight" buttons. Highlights stay on their cells when you add rows or columns.

### Tables that show values (shades, bars, ratings)

Add `scale` or `bar` after the place in a highlight line and the table shows how large its values are. For ratings, just write circle characters in the cells.

```markdown
# Staffing comes first

| Risk              | Impact | Response           | Expected loss |
|-------------------|--------|--------------------|---------------|
| Staff shortage    | High   | ◔ Plan in progress | 320           |
| Data leak         | Medium | ◑ Monitoring added | 240           |
| Equipment failure | Low    | ● Checked          | 35            |
<!-- highlight: col=2 scale good=low -->
<!-- highlight: col=4 bar -->
```

| Notation | Effect |
|---|---|
| `cell=2,2:6,7 scale` | Shades the range: the higher the value, the stronger the color (`col=3 scale` and `row=2 scale` work too) |
| `col=3 bar` | Draws a bar beside each number, as long as its value |
| `col=2 scale good=low` | Shades values where low is good: the worse, the deeper the red; the good end is pale green. Use `good=high` where high is good |
| `61 / 27 / 12` (a cell in a `bar` column) | Splits one bar into shares with the numbers inside. Write the header the same way (`Yes / Neutral / No`) and it becomes the color key. When the names have a good and a bad side (`Yes` / `No`, `Satisfied` / `Dissatisfied`), the shares are green, pale gray and red; name a color to get shades of it instead |
| `○` `◔` `◑` `◕` `●` (cell text) | Draws a circle filled to 0, 25, 50, 75 or 100%. Words may follow after a space, as in `◕ Proven` |

- Numbers may carry a unit or a sign, such as `+12%` or `$1,200`. `△` and `▲` mean minus. Empty cells and `-` are skipped.
- Without `good=`, a `scale` shows amounts only. Add `good=low` to values that can be bad, such as risk. `good=` and a color cannot be combined.
- Red is drawn deeper than green, so the difference survives a black and white print. Where the template's own color is a red or a green, bars and circles without a named color take another one, so that an amount does not read as good or bad. In a table that shows good and bad in green and red, so do highlighted rows and columns.
- `scale` also reads words: Low / Medium / High, 低 / 中 / 高 and similar.
- A negative value or a `+` sign makes the values changes: increases are green, decreases red. Bars of negative values run left from the zero line. Where a decrease is the good news, as with costs, name a color (`col=3 bar accent1`): increases take that color and decreases turn gray. With `col=3 bar good=low`, increases are red and decreases green. When a `scale` has negatives, cells get stronger the further they are from zero.
- When a row is highlighted as well (`row=2`), its bars stay strong and the other bars step back to quieter colors. With `row=2 accent2` its bars take that color.
- Say in the header or nearby what a full circle means, such as "fuller = better" in the top left cell.
- Circles are drawn only when the table has a `◔`, `◑` or `◕` somewhere. A table with only `○` and `●` keeps them as text.
- In PowerPoint, shades are ordinary cell fills; bars and circles are ordinary shapes on top of the table. Drag a circle's yellow handle to change how much is filled. When you move the table, select the group of shapes with it.
- Cells that cannot be read as a number are reported by the review as `table-highlight-invalid`.
- In the form, use the "Show values" and "Rating" buttons.

### Merged cells `<<` / `^^`

To merge cells, write only `<<` (join the cell on the left) or `^^` (join the cell above) in the cell being absorbed. They become real merged cells in PowerPoint, where "Split Cells" undoes them.

```markdown
# Sales by region

| Region | 2025 | << | Notes |
|--------|------|----|-------|
| ^^     | H1   | H2 | ^^    |
| East   | 120  | 135 | 2 new stores |
| West   | 98   | In preparation | << |
```

- To join both ways, start each further row of the merged area with `^^` and fill the rest with `<<` (or `^^`).
- A header cell joined downwards extends the header colors to the rows it covers (a two-tier header). A header joined across columns is centered.
- When the joined area is not a rectangle, or there is no cell to join, `<<` / `^^` is drawn as text and the review reports `table-merge-invalid`.
- To show `<<` or `^^` as text, write it as code: `` `<<` ``.

---

## Images `![alt](data:image...)`

Writing `![alt](src)` alone on a line makes it an embedded image.

::: warning Data URIs only
Only a **data URI (`data:image/...;base64,...`)** becomes an embedded image. For safety, a src that is a remote URL, a local path, `javascript:`, and the like is not turned into an image, and that line is treated as plain body text. Convert to a data URI before pasting it in.
:::

```markdown
# ロゴ

![会社ロゴ](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...)
```

Images are automatically included in the preview and the HTML output, and in the PPTX they are decoded and embedded as media. Two or more image lines on a slide go into separate regions, in the order written ([Two or more visuals on a slide](#two-or-more-visuals-on-a-slide), [Image-only slides](#image-only-slides-pairs-grids-and-full-bleed)).

### Position, size, and crop attributes `{...}`

Appending `{...}` to the end of an image line lets you finely specify position, size, crop, and layer. Attributes are comma-separated `key=value` pairs.

```markdown
![背景](data:image/png;base64,...){x=0,y=0,w=13.33,h=7.5,fit=cover,behind=1}
```

| Key | Meaning | Value |
|---|---|---|
| `x` `y` | Top-left position (inches) | Number |
| `w` `h` | Width / height (inches) | Number |
| `fit` | How to fit into the frame | `cover` (crop to fill) / `contain` (fit the whole) |
| `ar` | The source image's aspect ratio (w/h) | Positive number |
| `behind` | Lay it on the backmost layer | `1` |

Points to remember:

- The coordinate system is in inches on a **13.33 × 7.5 inch slide** (`x=0,y=0` is top-left; `w=13.33,h=7.5` covers the full slide).
- `x` `y` `w` `h` take effect as a position specification **only when all four are present**. If you write only some of them, they are ignored and the image fills its allotted frame.
- An `![alt](src)` with attributes omitted takes the default size that fills its allotted body frame.
- You can **drag to move and resize in the visual editor**, and the result is saved back into the Markdown as these `{...}` attributes (a round trip). Rather than writing by hand, it's easier to place first and then export.
- `behind=1` lays the image on the backmost layer. This suits placing body text over a background photo or watermark pattern. **A backmost image can also be dragged and resized directly on the preview**: its outline and corner handles are drawn in front of the body text, so grab the outline to move it and a corner to resize it.
- The **alt text in `![alt]` is drawn as a one-line caption directly under the image** (a description or source note), and becomes the picture's alt text in the PPTX. To omit the caption, leave the alt empty: `![](...)`. A backmost (`behind=1`) image gets alt text only, no caption.

::: details Background images work on column-split slides too
Even on a slide split with `<!-- col -->` and the like, a `behind=1` image is the background of the whole slide. An image without `behind=1` goes in the region it is written in (a slide can use a background image or images in regions, not both).
:::

### Red circles and boxes on images, tables and diagrams `<!-- mark: ... -->`

You can circle or box the button to press in a screenshot, a number that missed its target in a table, or the slow part of an architecture diagram. Write one `<!-- mark: ... -->` line per mark **right below** the image line, table or diagram (blank lines in between are fine).

**For tables and diagrams, name the target** (no coordinates needed). The position comes from the same calculation that draws the table or diagram, so the mark stays in place when the template or box changes.

```markdown
| Metric | Last term | This term |
| --- | --- | --- |
| Sales | 1.2M | 1.5M |
| Churn | 3.1% | 4.2% |
<!-- mark: circle cell="4.2%" "Off target" -->
<!-- mark: rect cell=2,3:3,3 -->
```

```markdown
(a ```mermaid or ```diagram figure)
<!-- mark: circle node=db "Slow here" -->
```

**For images, use percentages of the image.**

```markdown
![Admin screen](data:image/png;base64,...)
<!-- mark: circle 78% 51% 17% 11% "Press this" -->
```

Percentages judged by eye tend to miss buttons and fields in a screenshot. When an AI app writes the mark, have it read a rough position from the MCP tool `get_image_grid` (the image with a 10% grid over it) and pass it to `snap_mark`, which returns a mark line fitted to the outline of the part under that point.

| Order | Meaning | Value |
|---|---|---|
| Shape | Circle or box | `circle` (an ellipse) / `rect` (a rounded box) |
| Place | Table cell | `cell=row,column` (the header is row 1), a range `cell=2,1:2,3`, or the cell's text `cell="4.2%"` |
| | Diagram node | `node=nodeId` (`db` for `db[(DB)]` in `graph LR`) |
| | Position and size on an image | Left, top, width and height as four `%` values of the image |
| Label (optional) | A short note beside the mark | `"..."` (an arrow points at the mark) |

- On a table, a circle goes around the text in the cell and a box goes around the cell. `cell="text"` looks for the visible text (the first match).
- Image percentages refer to the area where the image is **actually drawn**.
- The label goes to the right, left, bottom or top of the mark, wherever it does not cover table text, diagram nodes or other marks.
- In PowerPoint, marks are ordinary ellipses, rounded rectangles, arrows and text boxes, grouped per mark so you can move them.
- Marks are always red (`#D32F2F`), not a theme color, because they mean "look here".
- The review tells you when a mark points at a missing cell, text or node (`mark-target-missing`), falls outside the image (`mark-outside-figure`), has a label that does not fit (`mark-label-outside`) or that hides the text beside it (`mark-label-covers`), or has a syntax error or nothing above it to mark (`mark-dropped`).
- Marks do not work on tables and diagrams inside regions split with `<!-- col -->` and the like, on backmost (`behind=1`) images, or on diagram types without nodes (pie, Gantt and so on).

### Image-only slides (pairs, grids and full-bleed)

A slide with images and no body text goes to an image layout when the template has one. Among the built-in templates, Campaign, Magazine and Pitch have them all; Tech Report has only the two-image layout.

```markdown
# Series "Mio"

![Mio 1](data:image/png;base64,...){fit=cover}
![Mio 2](data:image/png;base64,...){fit=cover}
![Mio 3](data:image/png;base64,...){fit=cover}
![Mio 4](data:image/png;base64,...){fit=cover}
```

- Two images go side by side (`Gallery.2Image.Equal`) and four go into a 2×2 grid (`Gallery.4Image.Grid`), filled from top left to bottom right in the order written. When no layout has exactly that many image boxes (three images, or a template without image layouts), they go into a column layout.
- A slide with only a title and a `behind=1` image becomes a **full-bleed image** (`Image.FullBleed+1Caption`): the image covers the slide and the title appears as a small caption at the bottom left. No `x y w h` is needed.
- Body text and one image are placed with the text on the left and the image on the right (`Media.1Caption+1Image` in Campaign).

---

## Multi-column / KPI / Steps / Cards / Comparison

When you want to split a slide's body into **multiple regions**, use separator comments. Place separator comments of the same kind after `# タイトル` and write the content of each region between them.

| Separator comment | Purpose |
|---|---|
| `<!-- col -->` | Multiple side-by-side columns |
| `<!-- kpi -->` | KPI (big-number) tiles |
| `<!-- step -->` | Process / procedure steps |
| `<!-- card -->` | Cards |
| `<!-- compare -->` | Two options side by side (Option A vs Option B) |
| `<!-- before -->` / `<!-- after -->` | A change from Before to After (As-is → To-be), with an arrow and Before/After labels |

```markdown
# 3本柱

<!-- col -->
### 品質
- 不良率を半減

<!-- col -->
### 速度
- リードタイム短縮

<!-- col -->
### コスト
- 原価 10% 削減
```

Usage notes:

- A separator comment must be **on a line of its own** (do not write body before or after it, as in `<!-- col -->`).
- Content written **before** the first separator comment does not go into any region, apart from the title/subtitle. The title (`#`) and subtitle (`>`) become the heading for the whole slide, and each region's content is written **between** the separators.
- In each region, `### 小見出し` becomes the region's header, and bullets or paragraphs go beneath it.
- A region can also hold a table, a figure or a ` ```layout ` block. It is drawn under the region's heading, as wide as the region.
- Aside from `col` (a plain column), `kpi` / `step` / `card` / `compare` / `before`·`after` act as hints to choose the corresponding layout (KPI tiles, process, cards, comparison). `col` is a plain side-by-side layout with no hint.
- In each `kpi` region the `### heading` is the **label**, the **first line under it is the value** (the big-number box), and the rest is the note. With one blank line under the heading, the next line is still the value if it is short and starts with a number, or is all bold. A slide with a single `<!-- kpi -->` picks a one-big-number layout (`KPI.1Value.Single`).
- When the last slide's title is a closing word (e.g. "Summary", "Next steps", or Japanese 「次のステップ」「お問い合わせ」「ご相談」), a closing layout is picked.

### Column widths `<!-- col width=40% -->`

The widths of `<!-- col -->` columns are set automatically, equal by default. When one column holds much more than the others and a different split makes the content fit or easier to read, that column becomes wider. To set the widths yourself, write one on the separator.

```markdown
# 新しい受付の流れ

<!-- col width=35% -->
### 変わること
- 予約は画面から
- 受付は 1 か所

<!-- col -->
### 受付の時間

| 曜日 | 午前 | 午後 |
|---|---|---|
| 平日 | 9:00〜12:00 | 13:00〜17:00 |
| 土曜 | 9:00〜12:00 | 休み |
```

- Write a width from 10% to 90%. Quotes are allowed, as in `width="35%"`.
- Columns without a width share the rest equally. In the example, the right column gets 65%.
- If every column has a width and they do not add up to 100%, they are read as a ratio (`30%` and `30%` give two halves).
- The percentages apply to the width without the gaps between the columns.
- Only `col` takes a width. Regions such as `card` and `compare` keep theirs.
- On a layout with a card or a line behind each column, the columns stay equal. `get_deck_issues` then reports the warning `column-width-not-applied`, as it does for a width it cannot read.
- In the slide form, the widths are under "Slide settings" > "Column widths".

### Comparing two options `<!-- compare -->`

Use `<!-- compare -->` to put **two equal options side by side**, such as Option A and Option B. The template's comparison layout (e.g. `Compare.2Option.Versus`) is chosen automatically; each region's `### heading` names the option and the content goes below it.

```markdown
# Option A or Option B

<!-- compare -->
### A: build in-house
- Lower upfront cost
- Six months to launch

<!-- compare -->
### B: outsource
- Higher upfront cost
- Live in one month
```

- The comparison layout holds two regions. With three or more, the slide is laid out as ordinary columns (`<!-- col -->` or a table suits a comparison of three or more).
- If the template has no comparison layout, the slide is also shown as ordinary columns.

### Before and after `<!-- before -->` / `<!-- after -->`

To show a **change from the left (current state) to the right (target state)**, such as an improvement proposal or a migration, use one `<!-- before -->` and one `<!-- after -->`. The slide uses the same layout as a comparison, plus an **arrow between the two sides** and a **Before / After label** above each side.

```markdown
# Revising the approval flow

<!-- before -->
### Today
- Paper forms passed around
- 5 days to approval on average

<!-- after -->
### After the change
- Electronic approval in a workflow tool
- 1 day to approval on average
```

- The meaning comes from **position**: the first region is Before, the second is After. If you write them in the other order, the left side is still drawn as Before (and on export the markers are written back as `before` then `after`, matching what is drawn).
- The arrow and the labels use the template's theme accent color. If the template's layout already draws its own arrow, that arrow is used and no second arrow is drawn.
- Regions after the second are also treated as After. This is a two-sided structure, so keep it to two regions.

### Adding an icon to a heading

In a card / step / KPI region, start the `### heading` with `:icon-name:` to place a built-in icon (the same set as diagram nodes) to the left of the heading. The `:server:` token itself is not printed.

```markdown
<!-- card -->
### :server: Availability
- Redundant setup
```

- Icon names: `router` `switch` `server` `database` `cloud` `firewall` `client` `internet` `load_balancer` `wireless_ap` `storage` `printer` `phone` `vpn` `monitor` (aliases such as `db`→database and any letter case are accepted).
- An unknown name (e.g. `:nosuch:`) does not become an icon and **stays as text** (a typo never makes content disappear).
- It only becomes an icon at the **start** of the heading and **without formatting** (`**:server:**` stays as bold text).
- It is drawn when the slide lands on a group layout (cards, process, …); on other layouts it stays as text.

### Steps as numbered arrows

In the built-in templates, three or four steps written with `<!-- step -->` run from left to right, each with a numbered arrow and a bold step name. Only as many arrows as there are steps are drawn, and they are editable shapes in PowerPoint.

### Highlighting the current step

To show "where we are" in a process band, write that step's separator as `<!-- step * -->`. Its heading becomes bold and its column gets a thin frame.

```markdown
<!-- step -->
### Requirements

<!-- step * -->
### Design

<!-- step -->
### Build
```

- The same `*` sets off the option you recommend or the card to look at first (`<!-- compare * -->` / `<!-- card * -->`). That one gets a frame. On a template with no layout for comparisons, the heading bands of the other options also turn pale.
- `step`, `card` and `compare` accept the `*` (not `kpi` and others).

### Placing a figure in a region

A region can also hold a **figure, table or image**. Write a ` ```diagram ` or ` ```mermaid ` fence, a table or an image line inside the region, and it is placed there, side by side with the other regions. A heading and text can go with it: they are placed from top to bottom in the order you write them, so text written after a table appears below it. `<!-- before -->` / `<!-- after -->` and `<!-- card -->` work the same way. Keep to one figure or table per region.

````markdown
# 構成と指標

<!-- col -->
### 構成
```diagram
type: pie
nodes:
  - { id: a, label: 国内, value: 60 }
  - { id: b, label: 海外, value: 40 }
```

<!-- col -->
### 指標
- 稼働率 98%
- 月次成長 +12%
````

For the figure notation itself, see [Diagrams](/en/guide/diagrams).

### Two or more visuals on a slide

Without any separator comments, writing **two or more** diagrams, tables, code blocks or images on a slide places them in **separate regions from the left**, in the order written. They are never drawn on top of each other.

````markdown
# By region and by product

```diagram
type: pie
nodes:
  - { id: a, label: Domestic, value: 60 }
  - { id: b, label: Overseas, value: 40 }
```

```diagram
type: pie
nodes:
  - { id: c, label: Product A, value: 70 }
  - { id: d, label: Product B, value: 30 }
```
````

- Two diagrams without body text use the template's **two-chart layout** (e.g. `Chart.2Chart.Equal`, which all six built-in templates have). Without one, they go into a 2-column layout.
- Mixed kinds, such as a table and a diagram, and two tables also go into two columns. Body text takes the leftmost region and the visuals follow (text plus two diagrams makes three columns).
- When the template has too few regions, the body area is divided to hold up to four visuals. Any that still do not fit are not drawn (they stay in the Markdown), and the review shows the warning `figure-dropped`. Split the slide or choose a layout with more regions.
- To set the order yourself or alternate text and visuals, use `<!-- col -->` (see "Placing a figure in a region" above).
- Reorder, delete, and edit the second and later diagrams under "Visuals (in order)" in the slide editor. Dragging in the preview (diagram nodes, image position) works only for the first of each kind for now.

---

## Arranging body text and a figure `<!-- arrange: stack -->` / `<!-- arrange: fill -->`

A slide with body text and one figure (a table, diagram, Mermaid chart or image) is placed side by side on a 2-column layout by default. A box-and-line diagram goes below the text on its own when that makes the diagram or its text at least 1.3 times larger, also with company templates. With a lot of text, the ways to divide the page are compared (see [When the body overflows](#when-the-body-overflows)). When you write text **after** a table, the page reads from top to bottom in that order: text, table, text (side by side if they are too long for that). Put a marker on any line of the slide (outside a code fence) to arrange both inside the single body region of a 1-body layout instead.

- `<!-- arrange: stack -->`: the text on top, at the height it needs, and the figure below it. A table takes only the height its rows need.
- `<!-- arrange: fill -->`: the text is the main content and the figure goes where the most space is left: below short text, or beside a narrowed text column when the text is long (a wide table tends to go below, a tall diagram beside).

```markdown
# Sales trend

<!-- arrange: stack -->
- Sales up 12% year on year
- Driven by new customers

| Metric | 2025 | 2026 |
|---|---|---|
| Sales | 100 | 112 |
```

- No layout is added to the template: the body region is split on the fly, and the preview, the PPTX and the diagnostics use the same split. In the PPTX, the body placeholder gets the split position and size.
- When too little room is left for the figure, or the text does not fit its box, `get_deck_issues` reports the warning `arrange-cramped`. A table that does not fit the space below reports `table-overflow`.
- The marker has no effect, and the slide is placed side by side as before, when: there is no figure or more than one; the figure is a code block (it fills the body text box); the body is split into several regions (`<!-- col -->` and so on); a `<!-- slide: … -->` pin selects a layout with 2 or more body regions; or an image goes on a layout with a picture frame. The info `arrange-not-applied` says which.

## Statements and quotes `<!-- statement -->` / `<!-- quote -->`

Put one of these on a line of its own anywhere in the slide (outside a code fence). It sets the shape of the whole slide; it does not split the body into regions.

A **statement** (a slide that makes one big point) takes `<!-- statement -->`. Write the sentence as the `# heading`; body text below it becomes a small supporting line.

```markdown
<!-- statement -->
# Are you spending 15 minutes to find what you need?

Internal survey (n=120)
```

A **quote** takes `<!-- quote -->`. Write the quotation as the body. A **last line** that starts with `—`, `―`, or `--` is the attribution (who said it) and goes in its own box. Do not use `>` for the quote (`>` is the subtitle notation).

```markdown
<!-- quote -->
# What customers say

"Past proposals come up with a single question."

— Pilot team manager
```

- The layouts picked are `Statement.1Message.Single` / `Quote.1Message.Single+1Attribution`. All six built-in templates have both. A slide without the marker never lands on these.
- On a template without such a layout, a statement falls back to a section divider (heading only) or a body layout (with body text), and a quote falls back to a body layout (the attribution goes in a second body box below or to the right of the quote, or else becomes the last line of the quote's own box). `get_deck_issues` then reports the info `marker-layout-missing`.
- A `<!-- slide: … -->` pin that the template has wins over the marker.
- If the same slide also has region separators such as `<!-- col -->`, the separator kind wins and the marker is ignored.

## Speaker notes `<!-- note -->`

Put `<!-- note -->` on **its own line**, and everything from there to the **end of the slide (the next `---`)** becomes that slide's speaker notes. The note body is plain Markdown (multiple lines, bullets, `**bold**` allowed) and is never shown on the slide face.

```markdown
# Proposal outline

- Only the takeaway on the slide

<!-- note -->
Speaker notes start here. Background you narrate aloud, data sources,
anticipated Q&A — multiple lines are fine.

- Bullets work too
```

Things to remember:

- Place the marker at the **very end of the slide** — everything after it is consumed as notes.
- Only the marker is invisible; the note body is ordinary Markdown paragraphs, so the source stays naturally readable on GitHub and other Markdown viewers.
- PPTX export produces PowerPoint's **native speaker notes** (the notes pane).
- In HTML export the notes are hidden by default; press **`n`** to toggle the notes panel ([Editing & Export](/en/guide/editing-and-export)).
- When an AI divides an overflowing slide with `split_overflowing_slides`, the notes stay on the **first slide only** (they are not duplicated).
- A payload form like `<!-- note: memo -->` does **not** become notes (it stays a discarded comment, as before). Write the note body on the lines after the marker.

Let each slide state one claim together with what supports it, and keep what you say aloud in the notes: move narration that would overflow the body budget into the notes instead.

---

## Sections and table of contents `<!-- section -->` / `<!-- toc -->`

**Chapter covers are not generated — they are ordinary slides you write.** Put `<!-- section -->` on its own line inside the block of the slide you want to act as a chapter cover, and that slide is declared a **chapter boundary**. The chapter name stays a `#` heading, so the chapter structure remains readable in plain Markdown.

A slide block containing **only** `<!-- toc -->` becomes the **table-of-contents slide**. Its content (chapter numbers + names) is **always re-derived** from the section-tagged slides.

```markdown
<!-- toc -->

---

<!-- section -->
# Current State

> optional chapter subtitle

---

# Detail slides of the chapter…
```

Things to remember:

- Chapter numbers are assigned automatically in **order of appearance** of section-tagged slides.
- The TOC cannot be edited by hand (only the single `<!-- toc -->` line is written back to Markdown). Rename a chapter cover's title and the TOC **follows automatically** on the next render/export — drift between the TOC and the actual chapters is structurally impossible.
- Orthogonal to the `<!-- slide: LayoutName -->` pin: a chapter cover can be auto-resolved (it tends to resolve to Section-family layouts) or pinned.
- Markdown without these tags exports exactly as before.

---

## Code fences

A fenced block enclosed in ` ``` ` is handled differently depending on the **fence's language name**.

| Fence | Handling |
|---|---|
| ` ```diagram ` | Draw a native figure from a DiagramSpec (YAML/JSON) → [Diagrams](/en/guide/diagrams) |
| ` ```mermaid ` | Mermaid notation. Convertible ones become native figures; the rest fall back to a Mermaid image |
| ` ```layout ` | Build cards, icons and steps inside the body → [Layout blocks](#layout-blocks-cards-icons-and-shapes) |
| Others (` ```yaml ` / ` ```python ` / a bare ` ``` ` with no language, etc.) | Displayed as monospace **code / log** |

````markdown
# 設定例

```yaml
server:
  port: 8080
  workers: 4
```
````

Fences not used for figures (`yaml` / `python` / `bash` / `log`, no language specified, and so on) are placed on the slide as-is as a monospace code block. The language name is preserved as a display hint.

::: warning Mermaid that can't be converted to a figure
Mermaid's `gitGraph` / `sankey` / `C4` and the like cannot be converted to native figures and **cannot be output to PPTX either**. By default they are rejected at export time, and they never disappear silently. Replace them with a supported figure (the 13 types in [Diagrams](/en/guide/diagrams), or convertible Mermaid). For details, see the [FAQ](/en/guide/faq).
:::

---

## Layout blocks (cards, icons and shapes)

Write a limited subset of HTML/CSS in a ` ```layout ` fence to build cards, rows of icons, numbered steps and similar arrangements inside the body. In PowerPoint they become rounded rectangles, text boxes and icon shapes that you can edit.

This notation suits asking an AI app ("make these three points into cards with icons") better than writing by hand. You can edit the heading and body text, the icons, the background and icon colours, and the number and order of cards later in the Form view.

````markdown
# Why teams choose us

```layout
<div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:24px">
  <div style="background:color-mix(in srgb, var(--accent1) 12%, white); border-radius:12px; padding:24px">
    <icon name="rocket" style="color:var(--accent1); width:56px"/>
    <h3>Fast</h3>
    <p>From manuscript to slides in <strong>minutes</strong></p>
  </div>
  <div style="background:color-mix(in srgb, var(--accent1) 12%, white); border-radius:12px; padding:24px">
    <icon name="shield" style="color:var(--accent1); width:56px"/>
    <h3>Stays on brand</h3>
    <p>Colors and fonts come from the template</p>
  </div>
</div>
```
````

| Element | How to write it |
|---|---|
| Boxes | `div` (`display: flex` / `grid`, `gap`, `padding`, `background`, `border`, `border-radius` and so on) |
| Text | `h1`–`h3` and `p`; style part of a line with `<strong>`, `<em>` or `<span style="color:…">` |
| Icons | `<icon name="…"/>` (a selection of [lucide](https://lucide.dev/icons/) icons) |
| Images | `<img src="data:image/png;base64,…">` (data URIs only; `border-radius:50%` crops to a circle) |
| Shapes | `<svg>` with rectangles, circles, lines, polygons, paths and `<text>`; see-through fills, dashed lines and arrows too (see "Draw your own figure" below) |
| Diagrams and charts | The same YAML as ` ```diagram `, between `<diagram>` and `</diagram>` |

Column widths may be `repeat(3, 1fr)`, `1fr 2fr`, or px mixed with fr (`170px 1fr 1fr 90px`). A box with a `height` (a number circle, say) is not stretched in a row.

When the content does not fit, text and gaps get smaller together (text down to 11pt), and a chart keeps its height first. When the text in a figure would fall under 10pt, the columns and the text around it give way first. If it still does not fit, the review says so.

A `display:flex` row right under a bar chart, with one column per bar, has each text under its bar.

### Draw your own figure

Figures that ` ```diagram ` does not have, such as a cycle, a hub with spokes, a funnel, overlapping circles or callouts, can be drawn with standard SVG inside a layout block. In PowerPoint, every shape and every text stays editable.

````markdown
```layout
<svg viewBox="0 0 1000 420">
  <circle cx="400" cy="210" r="190" fill="var(--accent1)" fill-opacity="0.35"/>
  <circle cx="620" cy="210" r="190" fill="var(--accent2)" fill-opacity="0.35"/>
  <text x="310" y="200" text-anchor="middle" font-size="22">Station only<tspan x="310" dy="40" font-size="32" font-weight="bold">3,100</tspan></text>
  <text x="510" y="200" text-anchor="middle" font-size="22">Both<tspan x="510" dy="40" font-size="32" font-weight="bold">840</tspan></text>
  <text x="710" y="200" text-anchor="middle" font-size="22">Park only<tspan x="710" dy="40" font-size="32" font-weight="bold">1,900</tspan></text>
</svg>
```
````

| Write | Meaning |
|---|---|
| `<text x="…" y="…">` | Text. `text-anchor` aligns it left, centre or right; `dominant-baseline="middle"` centres it on `y`. `font-size` is in viewBox units |
| `<tspan x="…" dy="1.3em">` | The next line (text does not wrap by itself) |
| `fill-opacity="0.35"` | See-through fill |
| `stroke-dasharray="6 4"` | Dashed line (the nearest of PowerPoint's dash styles) |
| `marker-end="arrow"` | Arrow at the end of a line; `marker-start` for the start, `dot` for a dot |

Text without a `fill` takes a colour that reads on the shape under it. Text that is too small, sticks out or overlaps is listed in the slide's issues. Texts, colours, lines and positions can also be edited in the slide form.

### Number cards and charts on one slide

Two ` ```diagram ` fences beside a block of cards each take a column of their own. To put the charts below or beside the cards, write them inside the layout block with `<diagram>`.

````markdown
```layout
<div style="display:flex; gap:16px">
  <div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, white); border-radius:10px; padding:12px 20px"><p>Revenue</p><h2>$144M</h2></div>
  <div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, white); border-radius:10px; padding:12px 20px"><p>Profit</p><h2>$65M</h2></div>
</div>
<div style="display:flex; gap:16px">
  <diagram style="flex:2">
    type: xychart
    nodes: []
    xychart:
      labels: true
      categories: [Q1, Q2, Q3, Q4]
      series:
        - {kind: bar, name: Revenue, values: [31, 34, 37, 42]}
  </diagram>
  <diagram>
    type: pie
    pie: {style: doughnut, center: $144M}
    nodes:
      - {id: a, label: Cloud, value: 112}
      - {id: b, label: Hardware, value: 32}
  </diagram>
</div>
```
````

- A diagram takes the width and height that are left. Set `width`, `height` or `flex` to decide them yourself.
- It can also be exported as an [editable chart](/en/guide/diagrams).
- In the form you can edit the numbers of a chart and the box names of a diagram. A figure with neither (a timeline, for example) only shows its kind; edit it in Markdown.

- **Only the template's theme colors work** (`var(--accent1)`–`var(--accent6)`, `var(--tx1)`, `var(--bg1)` and so on), so they follow a color change in PowerPoint. Colors such as `#ff0000` are not accepted.
- `px` lengths are measured on a 1280×720 slide.
- `color`, `text-align` and `font-size` on a `<div>` also apply to the text inside it. Headings (`<h1>` to `<h3>`) keep their own size, so set it on the heading itself.
- Tags and styles outside the subset are ignored and reported as `layout-block-unsupported`. Overflow, text that is too small, hard-to-read colors, and a number or word broken across lines are reported as `layout-block-fit`. Text that reads but is rather small or pale is only a suggestion (`layout-block-tight`).

---

## When the body overflows

When the body does not fit its box, Alledito first looks for **a readable arrangement on one page**.

1. Text with sub-headings (`###`) is set in columns, one per heading (or in rows where the page is narrow). Lines stay within about 40 full-width characters, so they are easier to read.
2. On a page with figures or tables, the ways to divide the area (side by side, below, stacked) are compared, and the one where the charts, tables, figure text and body read best is used. A page with 5 to 8 elements (conclusion, figure, table, numbers, reading, note, source) stays on one slide.
3. Only if it still does not fit, the body text takes **the template's own next size** (the size of its nested bullets; at least 12pt and two thirds of the original). Pages that fit as they are keep their text size.

If even that is not enough, the page keeps that smallest size and the review reports that the body overflows (an AI app gets the same warning). **Alledito never splits one page of your Markdown into several slides on its own.**

The fit estimate follows PowerPoint's indents and paragraph spacing. Long bullet lists can be made more readable by summarizing the content or organizing it into a GFM table. The built-in AI can help with summarizing, too ([AI Setup](/en/guide/ai-setup)).

Titles work differently: a title that does not fit is shrunk by up to 30%, and if it still overflows you get a `title-overflow` warning.

---

## Related pages

- [Diagrams](/en/guide/diagrams) — 13 native types drawable with `diagram` / `mermaid` fences, plus 4 more via Mermaid
- [Templates](/en/guide/templates) — the source of the look (color scheme, fonts, layouts)
- [AI Setup](/en/guide/ai-setup) — the built-in offline AI for generation and editing
- [MCP](/en/guide/mcp) — integration from an upstream AI agent
- [FAQ](/en/guide/faq) — fixes for images becoming body, figures not appearing, and more
