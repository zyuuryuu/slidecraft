/**
 * template-layout-library-process.ts — 手順（Process.3Step / 4Step.Sequential）のレイアウト定義（#975・純粋データ R2）。
 *
 * 手順を左から右へ並べ、1 列を「番号つき矢印 → 手順名（太字・大きめ）→ 本文」で組む。以前は本文の枠だけが
 * 並び、番号も矢印も無いので、ただの箇条書きに見えた。
 *
 *  - 本文の枠（Step1〜N）の idx 1〜N は以前のまま（保存済みのデッキと、枠を指定した原稿の割り当てを保つ）。
 *    手順名は idx 21〜、番号は idx 31〜（content 1〜9・META 10〜12・見出し 15/16・Kicker 40 と重ならない自由枠）。
 *  - 番号の矢印は飾り（decos）でなく placeholder にする（形と塗りは step-badge.ts がスライドに書く）。中身のある手順の分だけ描かれるので、手順が 2 つの
 *    スライドに空の矢印が残らない。PowerPoint では動かせて、番号も打ち替えられる 1 つの図形になる。
 */
import type { LayoutDef, LayoutPhDef } from "./template-layout-library";

const LEFT = 0.8;
const CONTENT_W = 11.733; // スライド幅 13.333 − 左右 0.8
const GAP = 0.44; // カードの型（template-chrome の card）が列の左右に 0.18in ずつ足しても、カードどうしが離れる幅
/** 番号と手順名は行間 100%・前のあき 0。マスターの段落のあき（6pt）が残ると、番号が矢印の中央からずれる。 */
const TIGHT = { line: 1, paragraph: 0 };

export function processLayout(steps: 3 | 4): LayoutDef {
  const w = (CONTENT_W - GAP * (steps - 1)) / steps;
  const columns = Array.from({ length: steps }, (_, i): LayoutPhDef[] => {
    const n = i + 1;
    const x = LEFT + i * (w + GAP);
    return [
      { name: `StepNumber${n}`, type: "body", idx: 30 + n, x, y: 1.9, w, h: 0.5, fontSize: 16, font: "minor", color: "accent", bold: true, align: "ctr", spacing: TIGHT, badge: String(n) },
      { name: `StepName${n}`, type: "body", idx: 20 + n, x, y: 2.52, w, h: 0.75, fontSize: steps === 3 ? 17 : 16, font: "minor", color: "accent", bold: true, align: "l", spacing: TIGHT },
      { name: `Step${n}`, type: "body", idx: n, x, y: 3.3, w, h: 3.4, fontSize: 14, font: "minor", color: "bodyText", bold: false, align: "l" },
    ];
  });
  return { name: `Process.${steps}Step.Sequential`, family: "light", placeholders: [
    { name: "SlideTitle.Header", type: "title", idx: 15, x: 0.8, y: 0.1, w: 10, h: 0.52, fontSize: 28, font: "major", color: "titleText", bold: true, align: "l" },
    { name: "SlideSubtitle.Header", type: "body", idx: 16, x: 0.8, y: 0.72, w: 10, h: 0.3, fontSize: 12, font: "minor", color: "subtle", bold: false, align: "l" },
    ...columns.flat(),
    { name: "SlideNum.Footer", type: "sldNum", idx: 50, x: 12.0, y: 7.05, w: 1.2, h: 0.3, fontSize: 10, font: "minor", color: "muted", bold: false, align: "r" },
  ]};
}
