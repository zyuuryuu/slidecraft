/**
 * review-rules.ts — the review-rule registry of deck-diagnostics (#244), split out of deck-diagnostics.ts
 * for R1 (#593). deck-diagnostics re-exports REVIEW_RULES / ReviewRuleId / ReviewRule, so every consumer
 * keeps importing them from there. Pure (R2).
 */

/**
 * REVIEW_RULES — the ONE registry of review-rule id → level (#244). Every DeckIssue deck-diagnostics
 * produces sets `id` from here (via RULE_LEVEL, so the level literal itself is written ONCE), and
 * `get_authoring_guide`'s `activeReviewRules` (src/mcp/guides.ts) is a literal projection of this
 * same array — so the rules an agent is told about up front can never drift from what
 * `get_deck_issues` actually flags later (R8; locked by tests/review-rules-agreement.test.ts).
 */
export type ReviewRuleId =
  | "missing-title"
  | "unknown-layout-pin"
  | "image-markdown-leftover"
  | "unrecognized-meta-key"
  | "body-overflow"
  | "title-overflow"
  | "key-value-table"
  | "unbound-content"
  | "visual-shadowed-content"
  | "visual-collision"
  | "table-overflow"
  | "table-merge-invalid"
  | "table-highlight-invalid"
  | "diagram-node-shrink"
  | "diagram-turned"
  | "diagram-invalid"
  | "chart-value-outside-axis"
  | "chart-setting"
  | "chart-data-mismatch"
  | "figure-text-lost"
  | "table-dropped"
  | "image-dropped"
  | "meta-key-dropped"
  | "figure-dropped"
  | "pre-separator-dropped"
  | "section-footer-injected"
  | "missing-column-layout"
  | "overflow-scale-hint"
  | "field-row-rescued"
  | "source-missing"
  | "marker-layout-missing"
  | "density-target"
  | "kpi-value-overflow"
  | "body-box-overflow"
  | "layout-block-fit"
  | "layout-block-tight"
  | "layout-block-unsupported"
  | "text-tight"
  | "markdown-leftover"
  | "mark-dropped"
  | "mark-target-missing"
  | "mark-outside-figure"
  | "mark-label-outside"
  | "mark-label-covers"
  | "arrange-not-applied"
  | "arrange-cramped"
  | "column-width-not-applied";

export interface ReviewRule {
  id: ReviewRuleId;
  level: "warn" | "info";
}

export const REVIEW_RULES: readonly ReviewRule[] = [
  { id: "missing-title", level: "warn" },
  { id: "unknown-layout-pin", level: "info" }, // 中身は代わりのレイアウトで全部描かれる
  { id: "image-markdown-leftover", level: "warn" }, // 記法がそのままスライドに出る
  { id: "markdown-leftover", level: "warn" }, // 見出しの「#」がそのままスライドに出る
  { id: "unrecognized-meta-key", level: "warn" },
  { id: "body-overflow", level: "warn" },
  { id: "title-overflow", level: "warn" },
  { id: "key-value-table", level: "info" },
  { id: "unbound-content", level: "warn" },
  { id: "visual-shadowed-content", level: "warn" },
  { id: "visual-collision", level: "warn" },
  { id: "table-overflow", level: "warn" },
  { id: "table-merge-invalid", level: "warn" }, // ADR-0046: `<<` / `^^` が結合できず文字のまま描かれる
  { id: "table-highlight-invalid", level: "warn" }, // ADR-0050: `<!-- highlight -->` の書式違い・表の外・無いセルで、色が付かない
  { id: "diagram-node-shrink", level: "warn" },
  { id: "diagram-turned", level: "info" }, // 指定した向きでは読めないので、もう一方の向きで描いた（figure-arrange.ts）
  { id: "diagram-invalid", level: "warn" },
  { id: "chart-value-outside-axis", level: "warn" }, // #1057: 棒・折れ線の値が縦軸の範囲（ymin / ymax）の外で、端で切れて描かれる
  { id: "chart-setting", level: "warn" }, // #1062: グラフの指定が効かない・合わない（折れ線があるのに横棒、合計が増減の和と違う、名前が見つからない）
  { id: "chart-data-mismatch", level: "warn" }, // #1090: 項目と値の数が合わない（`1,200` が 1 と 200 に分かれるなど）。違う数字のグラフになる
  { id: "figure-text-lost", level: "warn" }, // #1118: 図に書いた文字のうち、その種類の図が描かないもの（1 つだけの図の title、円グラフの groups など）
  { id: "table-dropped", level: "warn" }, // 内容が失われる
  { id: "image-dropped", level: "warn" },
  { id: "meta-key-dropped", level: "warn" },
  { id: "figure-dropped", level: "warn" },
  { id: "pre-separator-dropped", level: "warn" },
  { id: "section-footer-injected", level: "info" },
  { id: "missing-column-layout", level: "info" },
  { id: "overflow-scale-hint", level: "info" }, // #570 段 3: 本文倍率の提案（MCP get_deck_issues が overflow-scale-hint.ts で足す）
  { id: "field-row-rescued", level: "info" },
  { id: "source-missing", level: "info" }, // 出典を書いているデッキで、数字の図表のあるページに出典が無い（frame-row-hint.ts）
  { id: "marker-layout-missing", level: "info" },
  { id: "density-target", level: "info" }, // #596: テンプレの密度目標（StylePreset.density）超え。get_deck_issues が density-hint.ts で足す
  { id: "kpi-value-overflow", level: "warn" }, // #643: KPI の値が値の枠に 1 行で収まらない（kpi-overflow.ts）
  { id: "body-box-overflow", level: "warn" }, // #820: 本文が実際に入る枠（レイアウトの本文枠）に収まらない（body-box-fit.ts）
  { id: "text-tight", level: "info" }, // 文字が枠から 1 行以内だけはみ出す（body-box-fit.ts）
  { id: "layout-block-fit", level: "warn" }, // #854: ```layout ブロックのはみ出し・読めない小ささや薄さ・数字や単語の途中の改行（#1059）
  { id: "layout-block-tight", level: "info" }, // 同じブロックの、読めるが小さめ・薄めの文字
  { id: "layout-block-unsupported", level: "warn" }, // #854: ```layout ブロックの部分集合の外（無視したタグ・CSS・色・アイコン）
  { id: "mark-dropped", level: "warn" }, // #858: `<!-- mark -->` が書式違反か直前に画像が無く、描かれない（parse notice）
  { id: "mark-target-missing", level: "warn" }, // #858: 指したセル・文字が無く、描かれない
  { id: "mark-outside-figure", level: "warn" }, // #858: 赤丸・赤枠が図の外にはみ出す（figure-marks-layout.ts）
  { id: "mark-label-covers", level: "warn" }, // 印のラベルが、隣のセルや図の文字を隠す
  { id: "mark-label-outside", level: "info" }, // #858: 印のラベルが画像の中に収まらない
  { id: "arrange-not-applied", level: "info" }, // #855: `<!-- arrange: … -->` が効かず横並びで描いた（理由つき）
  { id: "arrange-cramped", level: "warn" }, // #855: 並べた結果、図の余白が小さすぎる／本文が枠に収まらない
  { id: "column-width-not-applied", level: "warn" }, // ADR-0056: `<!-- col width=… -->` が効かず、レイアウトの幅のまま描いた（理由つき）
];

export const RULE_LEVEL: Record<ReviewRuleId, "warn" | "info"> = Object.fromEntries(
  REVIEW_RULES.map((r) => [r.id, r.level]),
) as Record<ReviewRuleId, "warn" | "info">;

/** #1096: what a reader of the output would miss most. Content that is not drawn, or is drawn wrong … */
const LOST: ReadonlySet<ReviewRuleId> = new Set<ReviewRuleId>([
  "unbound-content", "visual-shadowed-content", "visual-collision", "diagram-invalid", "chart-data-mismatch", "figure-text-lost", "meta-key-dropped",
  "pre-separator-dropped", "figure-dropped", "table-dropped", "image-dropped", "mark-dropped", "mark-target-missing", "mark-label-covers",
  "image-markdown-leftover", "markdown-leftover",
]);
/** … then what runs out of its box or is too small to read. */
const OVERFLOW: ReadonlySet<ReviewRuleId> = new Set<ReviewRuleId>([
  "body-overflow", "body-box-overflow", "title-overflow", "table-overflow", "kpi-value-overflow", "layout-block-fit",
  "chart-value-outside-axis", "diagram-node-shrink", "mark-outside-figure", "arrange-cramped",
]);

/** The issues with lost content first, then overflow, then the rest; the given (slide) order within each. */
export function byImportance<T extends { id?: ReviewRuleId }>(issues: readonly T[]): T[] {
  const rank = ({ id }: T) => (id && LOST.has(id) ? 0 : id && OVERFLOW.has(id) ? 1 : 2);
  return [...issues].sort((a, b) => rank(a) - rank(b));
}
