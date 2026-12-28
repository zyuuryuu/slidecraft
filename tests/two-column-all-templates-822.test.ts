/**
 * two-column-all-templates-822.test.ts — #822: 同梱テンプレは**すべて** 2 列本文レイアウトを持つ（必須化）。
 *
 * v0.6.0 UAT で Pitch に 2 列が無く、「1 スライドに複数ビジュアル」（#392）の 2 列スライドが 3 列の細い枠
 * （Column.3Body.Equal）に入って図の文字が約 4.7pt まで縮んだ（診断 `missing-column-layout`・`diagram-node-shrink`）。
 * ここでは public/templates/slide/ の全 .pptx について次を固定する（テンプレを足しても自動で対象になる）。
 *  (a) カタログに 2 列の本文レイアウト（role columns・本文 2 枠）がある。
 *  (b) 2 列の本文だけのスライドと、図｜表の 2 列スライドが、本文 2 枠のレイアウトに入り、
 *      `missing-column-layout` も `diagram-node-shrink` も出ない。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import * as S from "../src/mcp/session";
import { autoSelectLayout } from "../src/engine/template-loader";

const ROOT = resolve(__dirname, "..");
const TPL_DIR = resolve(ROOT, "public/templates/slide");
const TEMPLATES = readdirSync(TPL_DIR).filter((f) => f.endsWith(".pptx")).sort();

const MD = `# 2 列の確認

## #822

---

# 本文 2 列

<!-- col -->
- 左の論点
- 左の補足

<!-- col -->
- 右の論点
- 右の補足

---

# 図と表を並べる

<!-- col -->
\`\`\`diagram
type: flowchart
direction: TB
nodes:
  - id: a
    label: 受付
  - id: b
    label: 審査
  - id: c
    label: 承認
edges:
  - from: a
    to: b
  - from: b
    to: c
\`\`\`

<!-- col -->
| 項目 | 値 |
|---|---|
| 件数 | 120 |
| 期間 | 3 か月 |

---

# まとめ

- 以上
`;

describe("#822: every bundled template has a two-column body layout", () => {
  it("there are six bundled templates", () => {
    expect(TEMPLATES).toHaveLength(6);
  });

  for (const t of TEMPLATES) {
    describe(t, () => {
      it("(a) the catalog has a columns layout with two body regions", async () => {
        const s = S.createSession();
        await S.newProject(s, new Uint8Array(readFileSync(resolve(TPL_DIR, t))), MD);
        const cols2 = S.entriesAndBudget(s).entries.filter((e) => e.role === "columns" && e.bodyCount === 2 && !e.groupKind);
        expect(cols2.map((e) => e.name)).not.toEqual([]);
      });

      it("(b) 2-column slides land in a 2-body layout without missing-column-layout / diagram-node-shrink", async () => {
        const s = S.createSession();
        await S.newProject(s, new Uint8Array(readFileSync(resolve(TPL_DIR, t))), MD);
        const deck = S.getDeck(s);
        const catalog = S.entriesAndBudget(s).entries;
        for (const i of [1, 2]) {
          const name = autoSelectLayout(deck.slides[i], i, deck.slides.length, catalog);
          const entry = catalog.find((e) => e.name === name);
          expect({ i, name, bodyCount: entry?.bodyCount }).toEqual({ i, name, bodyCount: 2 });
        }
        const issues = S.getDiagnostics(s).issues.filter((d) => d.slideIndex === 1 || d.slideIndex === 2);
        expect(issues.filter((d) => d.id === "missing-column-layout" || d.id === "diagram-node-shrink")).toEqual([]);
      });
    });
  }
});
