/**
 * frame-row-hint.ts — ページの枠まわりの行（`Source:` / `Tracker:`）の書き忘れの知らせ。純粋（R2）。
 *
 *  - source-missing: ほかのページには出典を書いているデッキで、数字の図表があるのに出典が無いページ。出典を 1 つも書かない
 *    デッキ（下書き、社内の説明）には何も言わない。書き方の決まりはデッキ自身に合わせる。
 *  - unbound-content: `Tracker: on` と書いたのに、章（`<!-- section -->`）が 2 つ無くて何も出ないとき。
 */
import type { DeckIR, SlideIR } from "./slide-schema";
import { slideFigures } from "./slide-figures";
import { slideTitle } from "./md-serializer";
import { scanSections } from "./deck-sections";
import { trackerOff } from "./top-strip";
import { RULE_LEVEL } from "./review-rules";
import type { DeckIssue } from "./deck-diagnostics";

const CHART_RE = /^\s*type:\s*(?:xychart|pie|scatter|radar)\b/m;
const MERMAID_CHART_RE = /^\s*(?:xychart(?:-beta)?|pie|radar(?:-beta)?)\b/m;
const rowText = (s: SlideIR, idx: string) => s.placeholders.find((p) => p.idx === idx)?.paragraphs.map((p) => p.segments.map((x) => x.text).join("")).join("\n").trim() ?? "";
const namesSource = (s: SlideIR) => s.placeholders.some((p) => p.paragraphs.some((q) => /(?:出典|出所|Source)\s*[:：]/i.test(q.segments.map((x) => x.text).join(""))));

/** 数字の図表か：グラフか、見出しの下の半分以上の行に数字がある表。 */
function showsNumbers(s: SlideIR): boolean {
  return slideFigures(s).some((f) => {
    if (f.kind === "diagram") return CHART_RE.test(f.yaml);
    if (f.kind === "mermaid") return MERMAID_CHART_RE.test(f.mermaid);
    if (f.kind !== "table") return false;
    const rows = f.rows.slice(1);
    const withNumber = rows.filter((r) => r.slice(1).some((c) => /\d/.test(c)));
    return rows.length > 0 && withNumber.length * 2 >= rows.length;
  });
}

export function frameRowIssues(deck: DeckIR): DeckIssue[] {
  const out: DeckIssue[] = [];
  const cites = (s: SlideIR) => rowText(s, "source") !== "" || namesSource(s);
  if (deck.slides.some(cites)) {
    deck.slides.forEach((s, i) => {
      if (cites(s) || !showsNumbers(s)) return;
      out.push({ slideIndex: i, title: slideTitle(s) ?? "", id: "source-missing", level: RULE_LEVEL["source-missing"], message: "数字の図表がありますが、出典がありません。`Source: …` を 1 行足すと、下に小さく入ります（ほかのページには書いてあります）", levers: [] });
    });
  }
  const at = deck.slides.findIndex((s) => { const v = rowText(s, "tracker"); return v !== "" && !trackerOff(v); });
  if (at >= 0 && scanSections(deck).length < 2) {
    out.push({ slideIndex: at, title: slideTitle(deck.slides[at]) ?? "", id: "unbound-content", level: RULE_LEVEL["unbound-content"], message: "`Tracker:` の章の一覧は、章扉（<!-- section -->）が 2 つ以上あるときに出ます。いまは何も描かれません", levers: [] });
  }
  return out;
}
