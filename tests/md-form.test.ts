/**
 * md-form.test.ts — a form generated from free-form Markdown (prototype).
 *  1. shapes: what each kind of manuscript becomes;
 *  2. edits: one field = one range, everything else byte-identical;
 *  3. safety: nothing is hidden, and an edit that would turn into notation is refused;
 *  4. every slide of samples/ (the committed corpus): 1–3 hold there too, through the app's own round-trip.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join, resolve } from "path";
import { addMdItem, deleteMdItem, detectMdForm, formFields, moveMdItem, setMdField, slideFromForm, type MdBlock, type MdForm } from "../src/engine/md-form";
import { readLines } from "../src/engine/md-form-lines";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { parseMarkdownTable } from "../src/engine/md-table";
import { slideTitle } from "../src/engine/md-serializer";

type Items = Extract<MdBlock, { type: "items" }>;
const items = (f: MdForm, n = 0) => f.body.filter((b): b is Items => b.type === "items")[n];
const label = (l: { key: string } | { text: string }) => ("key" in l ? l.key : l.text);
/** Each item as `label=value` (fields the manuscript does not have are marked `label=∅`). */
const view = (b: Items) => b.items.map((i) => i.fields.map((f) => `${label(f.label)}=${f.absent ? "∅" : f.value}`));
const edit = (md: string, id: string, v: string) => {
  const r = setMdField(detectMdForm(md), id, v);
  return r.ok ? r.md : r.reason;
};
const T = "# 題名\n\n";

describe("detecting the shape", () => {
  it("「名前：内容」の行が並ぶ → 名前と内容", () => {
    const b = items(detectMdForm(`${T}- 田中：スケジュール案を展開\n- 佐藤: 項目を棚卸し\n- **鈴木**：件数を確認`));
    expect(b.shape).toBe("pairs");
    expect(view(b)).toEqual([["name=田中", "content=スケジュール案を展開"], ["name=佐藤", "content=項目を棚卸し"], ["name=鈴木", "content=件数を確認"]]);
  });
  it("値がすべて数字 → 名前・値・補足", () => {
    const b = items(detectMdForm(`${T}- 売上：4.2億円（前年比 +12%）\n- 粗利率：**31.5%**`));
    expect(b.shape).toBe("values");
    expect(view(b)).toEqual([["name=売上", "value=4.2億円", "extra=前年比 +12%"], ["name=粗利率", "value=31.5%", "extra=∅"]]);
  });
  it("日付で始まる行 → 日付と予定、箇条書きの記号が無くても", () => {
    const b = items(detectMdForm(`${T}7月上旬：要件を固める\n9/15：中間レビュー\n2026-10-31：本番リリース`));
    expect(b.shape).toBe("schedule");
    expect(view(b)[2]).toEqual(["day=2026-10-31", "plan=本番リリース"]);
  });
  it("番号つき → 手順。下の箇条書きは内容になる", () => {
    const b = items(detectMdForm(`${T}1. 登録する\n   - ボタンを押す\n   - 最初だけ\n2. 頼む`));
    expect(b.shape).toBe("steps");
    expect(view(b)).toEqual([["heading=登録する", "content=ボタンを押す\n最初だけ"], ["heading=頼む", "content=∅"]]);
  });
  it("どの項目にも同じ行名がある → 行名がそのまま欄の名前になる", () => {
    const b = items(detectMdForm(`${T}### 要件定義\n- 担当：田中\n- 期限：7月末\n\n### 設計\n- 担当：佐藤\n\n### 実装\n- 担当：山本\n- 期限：9月末`));
    expect(b.shape).toBe("records");
    expect(view(b)).toEqual([["heading=要件定義", "担当=田中", "期限=7月末"], ["heading=設計", "担当=佐藤", "期限=∅"], ["heading=実装", "担当=山本", "期限=9月末"]]);
  });
  it("見出し＋短い数字 → 名前・値・補足。2 案の見出し → 比較。ほかはカード", () => {
    expect(items(detectMdForm(`${T}### 導入社数\n120社\n前年の2倍\n\n### 継続率\n98%`)).shape).toBe("kpi");
    expect(items(detectMdForm(`${T}### A案：内製\n- 安い\n\n### B案：外注\n- 早い`)).shape).toBe("compare");
    expect(items(detectMdForm(`${T}### 速い\n- 待たない\n\n### 軽い\n- 入れるだけ`)).shape).toBe("cards");
  });
  it("前→後 とチェックの行", () => {
    expect(view(items(detectMdForm(`${T}- 3日 → 1時間\n- 紙で回覧 → 画面で承認`)))[1]).toEqual(["before=紙で回覧", "after=画面で承認"]);
    expect(view(items(detectMdForm(`${T}- [x] 会場\n- [ ] 資料`)))).toEqual([["done=x", "task=会場"], ["done=", "task=資料"]]);
  });
  it("種類の違う節が並ぶ → 節ごとに、その中身に合う欄", () => {
    const f = detectMdForm(`${T}### 決定\n- 定例は水曜\n- 窓口は一本化\n\n### 宿題\n- 田中：日程案\n- 佐藤：一覧\n\n### 次回\n来週水曜に進み具合を持ち寄る。`);
    expect(f.body.map((b) => (b.type === "items" ? b.shape : b.type === "table" ? "table" : b.field.kind))).toEqual(["line", "bullets", "line", "pairs", "line", "text"]);
  });
  it("書いてある区切り（kpi・step *・比較）はそれに従う", () => {
    const b = items(detectMdForm(`${T}<!-- kpi -->\n### 本数\n6本\n報告など\n\n<!-- kpi -->\n### 型\n197種`));
    expect([b.shape, ...view(b)]).toEqual(["kpi", ["name=本数", "value=6本", "extra=報告など"], ["name=型", "value=197種", "extra=∅"]]);
    expect(items(detectMdForm(`${T}<!-- step -->\n### a\n- x\n\n<!-- step * -->\n### b\n- y`)).items.map((i) => !!i.current)).toEqual([false, true]);
  });
  it("1 つでも形に合わない行があれば分けず、全文を 1 つの欄に出す", () => {
    const f = detectMdForm(`${T}- 田中：日程案\n- 資料は共有フォルダに置く\n  - 週末まで\n- 予算`);
    expect(f.body).toHaveLength(1);
    expect(f.body[0]).toMatchObject({ type: "field", field: { kind: "bullets", value: "田中：日程案\n資料は共有フォルダに置く\n  週末まで\n予算" } });
  });
  it("時刻・URL・文は「名前：内容」と読まない", () => {
    for (const line of ["14:00-15:10 会議室B", "https://example.com/a", "これは文です。続き：補足", "**重要**な点を先に言う"]) {
      expect(detectMdForm(`${T}- ${line}\n- ${line}`).body[0].type, line).toBe("field");
    }
  });
});

describe("editing", () => {
  const KPI = "# 数字\n> 副題\n\n<!-- kpi -->\n### 本数\n  6本  \n報告など\n\n<!-- kpi -->\n### 型\n**197種**\n\nTakeaway: 増えた\n";
  it("KPI の値だけを直すと、その 1 行だけが変わる（空白と ** は残る）", () => {
    expect(edit(KPI, "b0.0.v", "8本")).toBe(KPI.replace("6本", "8本"));
    expect(edit(KPI, "b0.1.v", "210種")).toBe(KPI.replace("197種", "210種"));
  });
  it("無かった欄に書くと行が増え、消すと行が無くなる", () => {
    expect(edit(KPI, "b0.1.n", "1本あたり31種")).toBe(KPI.replace("**197種**", "**197種**\n1本あたり31種"));
    expect(edit(KPI, "b0.0.n", "")).toBe(KPI.replace("\n報告など", ""));
    expect(edit(KPI, "source", "社内調べ")).toBe(KPI.replace("増えた", "増えた\nSource: 社内調べ"));
    expect(edit("# 題名\n\n- a", "subtitle", "副題")).toBe("# 題名\n> 副題\n\n- a");
    expect(edit("- a", "title", "題名")).toBe("# 題名\n\n- a");
  });
  it("箇条書き: 触っていない行は * や字下げのまま、足した行は同じ記号になる", () => {
    const md = `${T}*   一つ目 \n* 三つ目\n* 二つ目\n    * 子`;
    expect(edit(md, "b0", "一つ目\n三つ目\n二つ目!\n    子\n    子2")).toBe(`${T}*   一つ目 \n* 三つ目\n* 二つ目!\n    * 子\n    * 子2`);
  });
  it("表のセル: | は書き分け、結合の印は直させない", () => {
    const md = `${T}| 名前 | 値 |\n|---|---|\n| a |  |\n| << | 2 |`;
    expect(edit(md, "b0.1.1", "x|y")).toBe(md.replace("| a |  |", "| a | x\\|y |"));
    expect(edit(md, "b0.2.0", "z")).toBe("unwritable");
  });
  it("共通の行名: 無い行を足す・消す", () => {
    const md = `${T}### 甲\n* 担当：田中\n* 期限：7月\n\n### 乙\n* 担当：佐藤\n* 期限：8月\n\n### 丙\n* 担当：山本`;
    expect(edit(md, "b0.2.r1", "9月")).toBe(`${md}\n* 期限：9月`);
    expect(edit(md, "b0.0.r1", "")).toBe(md.replace("\n* 期限：7月", ""));
  });
  it("並べ替え・削除・追加: 区切りと番号は保たれる", () => {
    const md = `${T}1. 甲\n2. 乙\n3. 丙\n\nTakeaway: 結論`;
    const f = detectMdForm(md);
    expect(moveMdItem(f, "b0", 2, -1)).toBe(`${T}1. 甲\n2. 丙\n3. 乙\n\nTakeaway: 結論`);
    expect(deleteMdItem(f, "b0", 0)).toBe(`${T}1. 乙\n2. 丙\n\nTakeaway: 結論`);
    expect(addMdItem(f, "b0", () => "新")).toBe(`${T}1. 甲\n2. 乙\n3. 丙\n4. 新\n\nTakeaway: 結論`);
    const k = detectMdForm(KPI);
    expect(view(items(detectMdForm(moveMdItem(k, "b0", 0, 1))))).toEqual([["name=型", "value=197種", "extra=∅"], ["name=本数", "value=6本", "extra=報告など"]]);
    expect(view(items(detectMdForm(addMdItem(k, "b0", (x) => label(x.label)))))[2]).toEqual(["name=name", "value=value", "extra=∅"]);
    expect(moveMdItem(k, "b0", 1, 1)).toBe(KPI);
  });
});

describe("safety", () => {
  it("記法になってしまう入力は書き込まない", () => {
    const md = `${T}本文\n\n- a\n- b\n\n\`\`\`yaml\nk: v\n\`\`\``;
    for (const bad of ["本文\n---\n次", "本文\n```", "<!-- step -->", "本文\n<!-- メモ -->", "# 別の題名", "Takeaway: x", "| a | b |"]) {
      expect(edit(md, "b0", bad), bad).toBe("breaks-structure");
    }
    expect(edit(md, "b2", "k: v\n```")).toBe("breaks-structure");
    expect(edit(md, "b2", "---\nk: w")).toContain("---\nk: w");
    expect(edit(md, "title", "a\nb")).toBe("unwritable");
    expect(edit(`${T}- 甲：1つ目の話\n- 乙：2つ目の話`, "b0.0.k", "甲：丙")).toBe("unwritable");
  });
  it("欄にしない行（指定・コメント・画像）は一覧に出す", () => {
    const f = detectMdForm(`<!-- section -->\n${T}<!-- TODO -->\n![図](data:image/png;base64,AAAA)`);
    expect(f.kept.map((k) => k.kind)).toEqual(["directive", "comment", "image"]);
  });
  it("自動に選ばれたレイアウトは、1 文字直しても固定されない", () => {
    const old = parseMd("# 題名\n\n- a").slides[0];
    const shown = "<!-- slide: Content.1Body.Single -->\n# 題名\n\n- a";
    expect(slideFromForm(old, "Content.1Body.Single", shown.replace("- a", "- b"))!.layout).toBe("auto");
    expect(slideFromForm({ ...old, layout: "Content.1Body.Single" }, "Content.1Body.Single", shown)!.layout).toBe("Content.1Body.Single");
  });
});

// ── The committed corpus ──
const SAMPLES = resolve(__dirname, "../samples");
const files = [SAMPLES, join(SAMPLES, "full")].flatMap((d) => readdirSync(d).filter((n) => n.endsWith(".md") && n !== "README.md").map((n) => join(d, n)));
/** Each slide as the app shows it (written back by the serializer), and each raw manuscript as one text. */
const corpus = files.flatMap((f) => {
  const name = f.slice(SAMPLES.length + 1);
  const md = readFileSync(f, "utf8");
  return [
    { name: `${name} (原文)`, md, slide: false },
    ...parseMd(md).slides.map((s, i) => ({ name: `${name}#${i + 1}`, md: serializeMd({ slides: [s] }), slide: true })),
  ];
});

describe("every slide of samples/", () => {
  it("covers the corpus", () => expect(corpus.length).toBeGreaterThan(100));

  it("開いて同じ値を書いても 1 文字も変わらない・欄の値は原文の範囲と一致する", () => {
    for (const { name, md } of corpus) {
      const f = detectMdForm(md);
      expect(f.source).toBe(md);
      for (const x of formFields(f)) {
        const s = x.locked ? null : x.splice(x.value);
        if (s) expect(md.slice(0, s.start) + s.text + md.slice(s.end), `${name} ${x.id}`).toBe(md);
      }
    }
  });

  it("空でない行はすべて、欄か「そのまま残る記法」に出る", () => {
    for (const { name, md } of corpus) {
      const f = detectMdForm(md);
      const shown = [...formFields(f).map((x) => x.value), ...f.kept.map((k) => k.text)].join("\n");
      for (const l of readLines(md)) {
        if (["blank", "sep", "fence", "note", "rowsep"].includes(l.kind)) continue;
        const words = l.kind === "row" ? [] : [l.text];
        for (const w of words) expect(shown.includes(w) || shown.includes(w.replace(/\*\*/g, "")) || pieces(w).every((p) => shown.includes(p)), `${name}: ${w}`).toBe(true);
      }
    }
  });

  it("どの欄を直しても、変わるのはその欄の行だけ", () => {
    for (const { name, md } of corpus) {
      const f = detectMdForm(md);
      for (const x of formFields(f)) {
        if (x.locked || x.kind === "check" || x.id.endsWith(".raw")) continue;
        const r = setMdField(f, x.id, `${x.value}追記`);
        if (!r.ok) { expect(x.kind === "code" || x.value.endsWith("```"), `${name} ${x.id} ${r.reason}`).toBe(true); continue; }
        const [a, b] = [md.split("\n"), r.md.split("\n")];
        let head = 0;
        while (head < a.length && a[head] === b[head]) head++;
        let tail = 0;
        while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
        expect(a.length - head - tail, `${name} ${x.id}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it("アプリの往復（Markdown → スライド → Markdown）を通しても、直した所だけが変わる", () => {
    let checked = 0;
    for (const { name, md, slide } of corpus) {
      if (!slide) continue;
      const old = parseMd(md).slides[0];
      if (serializeMd({ slides: [old] }) !== md) continue; // a slide whose own round-trip already normalizes
      for (const x of formFields(detectMdForm(md))) {
        if (x.locked || x.absent || x.kind !== "line") continue;
        const r = setMdField(detectMdForm(md), x.id, `${x.value}追記`);
        if (!r.ok) continue;
        const next = slideFromForm(old, undefined, r.md)!;
        expect(serializeMd({ slides: [next] }), `${name} ${x.id}`).toBe(r.md);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(300);
  });

  it("題名と表の読み方は本体のパーサと同じ（R8）", () => {
    for (const { name, md, slide } of corpus) {
      const f = detectMdForm(md);
      if (slide) {
        const title = f.head.find((x) => x.id === "title" && !x.absent)?.value;
        const s = parseMd(md).slides[0];
        if (title && slideTitle(s)) expect(title.replace(/[*`]/g, ""), name).toBe(slideTitle(s)!.replace(/[*`]/g, ""));
      }
      const src = md.split("\n");
      for (const b of f.body) {
        if (b.type !== "table") continue;
        const at = md.slice(0, b.rows[0][0].splice("")!.start).split("\n").length - 1;
        const width = b.rows[0].length;
        expect(b.rows.map((r) => r.slice(0, width).map((c) => c.value).concat(Array(Math.max(0, width - r.length)).fill(""))), name).toEqual(parseMarkdownTable(src.slice(at))!.rows);
      }
    }
  });
});

/** A line split into fields: its halves, without the delimiter, brackets and the list box. */
const pieces = (w: string): string[] => w.replace(/^\[[ xX]\]\s+/, "").replace(/\*\*/g, "").split(/\s*[:：→⇒（）()]\s*|\s+[—–]\s+/).filter((p) => p !== "");
