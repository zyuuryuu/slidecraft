# 今期は増収増益で来期はクラウドに集中する
> 2026 年度の総括

```layout
<div style="flex:1; display:flex; flex-direction:column; gap:14px">
<div style="flex:1; display:flex; gap:12px"><div style="width:210px; background:var(--accent1); border-radius:10px; padding:12px; display:flex; flex-direction:column; justify-content:center"><h2 style="text-align:center; color:var(--bg1)">+20%</h2></div><div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 24px; display:flex; flex-direction:column; justify-content:center; gap:6px"><h3>売上は 144 億円に伸びた</h3><p>クラウドが 52 億円から 80 億円に増えた</p></div></div>
<div style="flex:1; display:flex; gap:12px"><div style="width:210px; background:var(--accent1); border-radius:10px; padding:12px; display:flex; flex-direction:column; justify-content:center"><h2 style="text-align:center; color:var(--bg1)">65 億円</h2></div><div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 24px; display:flex; flex-direction:column; justify-content:center; gap:6px"><h3>営業利益は計画を 5% 上回った</h3><p>価格改定の効果が原価の上昇を上回った</p></div></div>
<div style="flex:1; display:flex; gap:12px"><div style="width:210px; background:var(--accent1); border-radius:10px; padding:12px; display:flex; flex-direction:column; justify-content:center"><h2 style="text-align:center; color:var(--bg1)">1.2%</h2></div><div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 24px; display:flex; flex-direction:column; justify-content:center; gap:6px"><h3>解約率は 0.7 ポイント下がった</h3><p>導入支援を契約後 90 日まで延ばした</p></div></div>
</div>
```

---

# 主要 3 指標はすべて計画を上回った
> 2026 年度の経営指標

```layout
<div style="flex:1; display:flex; flex-direction:column; gap:16px">
<div style="display:flex; gap:16px">
<div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 20px"><p>売上</p><h2>144 億円</h2><p>計画比 +8%</p></div>
<div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 20px"><p>営業利益</p><h2>65 億円</h2><p>計画比 +5%</p></div>
<div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 20px"><p>解約率</p><h2>1.2%</h2><p>前期 1.9%</p></div>
</div>
<div style="flex:1; display:flex; gap:16px">
<div style="flex:3; display:flex; flex-direction:column; gap:4px">
<p><strong>四半期の売上（億円）</strong></p>
<diagram>
type: xychart
title: ""
nodes: []
xychart:
  labels: true
  categories: [Q1, Q2, Q3, Q4]
  series:
    - {kind: bar, name: 売上, values: [31, 34, 37, 42]}
</diagram>
</div>
<div style="flex:2; display:flex; flex-direction:column; gap:4px">
<p><strong>売上の内訳（億円）</strong></p>
<diagram>
type: pie
title: ""
pie: {style: doughnut, center: "144"}
nodes:
  - {id: a, label: クラウド, value: 80}
  - {id: b, label: 保守, value: 32}
  - {id: c, label: 機器, value: 32}
</diagram>
</div>
</div>
</div>
```

---

# 売上は 3 年で 1.6 倍に伸びクラウドが牽引
> 事業別の売上（億円）

```layout
<div style="flex:1; display:flex; gap:24px">
<diagram style="flex:1">
type: xychart
title: ""
nodes: []
xychart:
  ylabel: 億円
  style: stacked
  labels: true
  highlight: [クラウド]
  categories: ["2023", "2024", "2025", "2026"]
  series:
    - {kind: bar, name: クラウド, values: [20, 35, 52, 80]}
    - {kind: bar, name: 保守, values: [30, 31, 31, 32]}
    - {kind: bar, name: 機器, values: [40, 38, 37, 32]}
</diagram>
<div style="width:320px; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:16px 20px; display:flex; flex-direction:column; justify-content:center; gap:18px">
<div><h3>クラウドは 4 倍</h3><p>20 億円から 80 億円</p></div>
<div><h3>保守は横ばい</h3><p>30 億円前後を維持</p></div>
<div><h3>機器は縮小</h3><p>計画どおり 8 億円減</p></div>
</div>
</div>
```

---

# 増益の主因は価格改定で為替が一部を打ち消した
> 営業利益の増減要因（億円）

```diagram
type: xychart
title: ""
nodes: []
xychart:
  ylabel: 億円
  style: waterfall
  labels: true
  totals: [前期, 今期]
  categories: [前期, 価格改定, 数量, 原価, 為替, 今期]
  series:
    - {kind: bar, name: 営業利益, values: [50, 18, 9, -7, -5, 65]}
```

---

# 売上を伸ばしたのはクラウドの新規契約
> 前年との差（億円） 棒は前年と今年

```layout
<div style="flex:1; display:flex; flex-direction:column; gap:12px">
<div style="flex:1; display:flex"><div style="flex:1; display:flex; align-items:center"><svg viewBox="0 0 200 56" style="flex:1"><rect x="0" y="0" width="200" height="56" rx="6" fill="color-mix(in srgb, var(--accent1) 12%, var(--bg1))"/><rect x="166" y="13" width="10" height="37" fill="color-mix(in srgb, var(--accent1) 45%, var(--bg1))"/><rect x="179" y="6" width="10" height="44" fill="var(--accent1)"/><text x="10" y="21" font-size="19">売上</text><text x="10" y="47" font-size="25" font-weight="bold">+24</text></svg></div><div style="width:26px; display:flex"><div style="width:12px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div><div style="width:2px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="flex:2; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div><div style="width:12px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:2"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div></div>
<div style="flex:3.2; display:flex; flex-direction:column">
<div style="flex:1; display:flex"><div style="flex:1; display:flex; align-items:center"><svg viewBox="0 0 200 56" style="flex:1"><rect x="0" y="0" width="200" height="56" rx="6" fill="color-mix(in srgb, var(--accent1) 12%, var(--bg1))"/><rect x="166" y="34" width="10" height="16" fill="color-mix(in srgb, var(--accent1) 45%, var(--bg1))"/><rect x="179" y="26" width="10" height="24" fill="var(--accent1)"/><text x="10" y="21" font-size="19">クラウド</text><text x="10" y="47" font-size="25" font-weight="bold">+28</text></svg></div><div style="width:26px; display:flex"><div style="width:12px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div><div style="width:2px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="flex:2; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div><div style="width:12px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:2"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div></div>
<div style="flex:2.07; display:flex; flex-direction:column">
<div style="flex:1; display:flex; gap:16px; align-items:center; padding:4px 0px"><svg viewBox="0 0 200 56" style="flex:1"><rect x="2" y="2" width="196" height="52" rx="6" fill="color-mix(in srgb, var(--accent1) 12%, var(--bg1))" stroke="var(--accent1)" stroke-width="3"/><rect x="166" y="44" width="10" height="6" fill="color-mix(in srgb, var(--accent1) 45%, var(--bg1))"/><rect x="179" y="38" width="10" height="12" fill="var(--accent1)"/><text x="10" y="21" font-size="19">新規契約</text><text x="10" y="47" font-size="25" font-weight="bold">+18</text></svg><svg viewBox="0 0 200 56" style="flex:1"><text x="0" y="28" dominant-baseline="middle" font-size="19" font-weight="bold">契約社数 1.8 倍</text></svg></div>
<div style="flex:1; display:flex; gap:16px; align-items:center; padding:4px 0px"><svg viewBox="0 0 200 56" style="flex:1"><rect x="0" y="0" width="200" height="56" rx="6" fill="color-mix(in srgb, var(--accent1) 12%, var(--bg1))"/><rect x="166" y="40" width="10" height="10" fill="color-mix(in srgb, var(--accent1) 45%, var(--bg1))"/><rect x="179" y="37" width="10" height="13" fill="var(--accent1)"/><text x="10" y="21" font-size="19">既存契約</text><text x="10" y="47" font-size="25" font-weight="bold">+10</text></svg><svg viewBox="0 0 200 56" style="flex:1"><text x="0" y="28" dominant-baseline="middle" font-size="19">利用部門が増加</text></svg></div>
</div></div>
<div style="flex:1; display:flex"><div style="flex:1; display:flex; align-items:center"><svg viewBox="0 0 200 56" style="flex:1"><rect x="1" y="1" width="198" height="54" rx="6" fill="var(--bg1)" stroke="var(--tx1)" stroke-width="1.5" stroke-dasharray="5 3"/><rect x="166" y="29" width="10" height="21" fill="color-mix(in srgb, var(--accent1) 45%, var(--bg1))"/><rect x="179" y="30" width="10" height="20" fill="var(--accent1)"/><text x="10" y="21" font-size="19">保守と機器</text><text x="10" y="47" font-size="25" font-weight="bold">−4 ↓</text></svg></div><div style="width:26px; display:flex"><div style="width:12px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div><div style="width:2px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="flex:2; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div><div style="width:12px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:2"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div></div>
<div style="flex:2.07; display:flex; flex-direction:column">
<div style="flex:1; display:flex; gap:16px; align-items:center; padding:4px 0px"><svg viewBox="0 0 200 56" style="flex:1"><rect x="0" y="0" width="200" height="56" rx="6" fill="color-mix(in srgb, var(--accent1) 12%, var(--bg1))"/><rect x="166" y="41" width="10" height="9" fill="color-mix(in srgb, var(--accent1) 45%, var(--bg1))"/><rect x="179" y="40" width="10" height="10" fill="var(--accent1)"/><text x="10" y="21" font-size="19">保守</text><text x="10" y="47" font-size="25" font-weight="bold">+1</text></svg><svg viewBox="0 0 200 56" style="flex:1"><text x="0" y="28" dominant-baseline="middle" font-size="19">契約数は横ばい</text></svg></div>
<div style="flex:1; display:flex; gap:16px; align-items:center; padding:4px 0px"><svg viewBox="0 0 200 56" style="flex:1"><rect x="1" y="1" width="198" height="54" rx="6" fill="var(--bg1)" stroke="var(--tx1)" stroke-width="1.5" stroke-dasharray="5 3"/><rect x="166" y="39" width="10" height="11" fill="color-mix(in srgb, var(--accent1) 45%, var(--bg1))"/><rect x="179" y="40" width="10" height="10" fill="var(--accent1)"/><text x="10" y="21" font-size="19">機器</text><text x="10" y="47" font-size="25" font-weight="bold">−5 ↓</text></svg><svg viewBox="0 0 200 56" style="flex:1"><text x="0" y="28" dominant-baseline="middle" font-size="19">計画どおり縮小</text></svg></div>
</div></div>
</div></div>
<div style="background:var(--accent1); border-radius:8px; padding:6px 20px"><p style="color:var(--bg1)"><strong>来期の営業は新規契約に人を寄せる</strong></p></div>
</div>
```

---

# 営業利益は計画を上回ったが販管費は超過
> 2026 年度の計画と実績（億円）

| 項目 | 計画 | 実績 | 差 | 計画比 | 主な理由 |
| :-- | --: | --: | --: | --: | :-- |
| 売上 | 133 | 144 | +11 | 108% | クラウドの新規契約 |
| 売上原価 | 40 | 43 | +3 | 108% | 売上に連動 |
| 粗利 | 93 | 101 | +8 | 109% | 価格改定 |
| 販管費 | 31 | 36 | +5 | 116% | 採用の前倒し |
| 営業利益 | 62 | 65 | +3 | 105% | 粗利の増加 |
<!-- highlight: row=5 -->

---

# 解約理由の 4 割は導入の遅れ
> 解約した 120 社の理由（社）

```layout
<div style="flex:1; display:flex; gap:24px">
<diagram style="flex:1">
type: xychart
title: ""
nodes: []
xychart:
  horizontal: true
  labels: true
  highlight: [導入の遅れ]
  categories: [導入の遅れ, 機能の不足, 担当者の異動, 価格, その他]
  series:
    - {kind: bar, name: 社数, values: [48, 26, 20, 16, 10]}
</diagram>
<div style="width:320px; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:16px 20px; display:flex; flex-direction:column; justify-content:center; gap:18px">
<div><h3>上位 2 つで 6 割</h3><p>120 社のうち 74 社</p></div>
<div><h3>価格は 4 番目</h3><p>値下げの効果は小さい</p></div>
<div><h3>対策は導入支援</h3><p>契約後 90 日まで伴走</p></div>
</div>
</div>
```

---

# 費用と期間で優位な B 案を推奨
> 基盤移行の 3 案の比較

| 観点 | A 案：自社構築 | B 案：クラウド（推奨） | C 案：段階移行 |
| :-- | :-: | :-: | :-: |
| 初期費用 | △ 1.2 億円 | ◎ 0.6 億円 | ○ 0.8 億円 |
| 移行期間 | ○ 6 か月 | ◎ 4 か月 | △ 10 か月 |
| 拡張性 | △ 増設が必要 | ◎ 自動で増減 | ○ 移行後に対応 |
| 運用の人数 | △ 5 人 | ○ 2 人 | ○ 3 人 |
| 総合 | △ | ◎ | ○ |
<!-- highlight: col=3 -->

---

# 投資は伸びと利益を両立するクラウドへ
> 事業の成長率・利益率・売上

```layout
<div style="flex:1; display:flex; gap:24px">
<diagram style="flex:1">
type: scatter
title: ""
nodes: []
scatter:
  xlabel: 売上の成長率（%）
  ylabel: 利益率（%）
  sizeLabel: 売上
  highlight: [クラウド]
  series:
    - points:
        - {label: クラウド, x: 54, y: 48, size: 80}
        - {label: 保守, x: 3, y: 62, size: 32}
        - {label: 機器, x: -14, y: 21, size: 32}
</diagram>
<div style="width:320px; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:16px 20px; display:flex; flex-direction:column; justify-content:center; gap:18px">
<div><h3>クラウドに集中</h3><p>伸びと利益が両方高い</p></div>
<div><h3>保守は維持</h3><p>利益率 62% を守る</p></div>
<div><h3>機器は縮小</h3><p>更新需要だけに絞る</p></div>
</div>
</div>
```

---

# 導入支援と料金表の見直しから着手する
> 施策の効果と手間

```layout
<div style="flex:1; display:flex; gap:24px">
<diagram style="flex:1">
type: quadrant
title: ""
nodes: []
quadrant:
  xLow: 手間が小さい
  xHigh: 手間が大きい
  yLow: 効果が小さい
  yHigh: 効果が大きい
  q1: 計画して実施
  q2: すぐ着手
  q3: 余力で実施
  q4: 見送り
  points:
    - {label: 導入支援, x: 0.15, y: 0.77}
    - {label: 料金表, x: 0.25, y: 0.6}
    - {label: 基盤移行, x: 0.65, y: 0.74}
    - {label: 資料の統一, x: 0.12, y: 0.22}
    - {label: 独自端末, x: 0.65, y: 0.2}
</diagram>
<div style="width:320px; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:16px 20px; display:flex; flex-direction:column; justify-content:center; gap:18px">
<div><h3>すぐ着手</h3><p>導入支援と料金表</p></div>
<div><h3>計画して実施</h3><p>基盤移行</p></div>
<div><h3>見送り</h3><p>独自端末</p></div>
</div>
</div>
```

---

# 基盤移行は 4 か月で終え 8 月に切り替える
> 2027 年 4〜8 月の計画

```diagram
type: gantt
title: ""
nodes: []
gantt:
  startDate: "2027-04-01"
  tasks:
    - {name: 現行の棚卸し, section: 準備, start: 0, end: 21, status: done}
    - {name: 方式の決定, section: 準備, start: 21, end: 40, status: active}
    - {name: 環境の構築, section: 移行, start: 40, end: 75}
    - {name: データの移送, section: 移行, start: 65, end: 105}
    - {name: 利用者の教育, section: 定着, start: 80, end: 122}
    - {name: 切り替え, section: 定着, start: 122, end: 122, status: milestone}
```

---

# 最優先の課題は人員の不足で 7 月までに補う
> 基盤移行の課題と対策

| 課題 | 影響 | 対策 | 担当 | 期限 |
| :-- | :-: | :-- | :-: | :-: |
| 移行の人員が 2 人足りない | 大 | 外部の技術者を契約する | 人事部 | 7/15 |
| 旧データの形式が不統一 | 中 | 変換の手順を先に試す | 情報部 | 6/30 |
| 利用者の習熟に時間がかかる | 中 | 部門ごとに研修を開く | 営業部 | 7/31 |
| 旧契約の終了日が近い | 小 | 1 か月の延長を交渉する | 購買部 | 6/15 |
<!-- highlight: row=2 -->

---

# 基盤移行に 0.6 億円の投資を承認いただきたい
> 本日の決議事項

```layout
<div style="flex:1; display:flex; flex-direction:column; gap:16px">
<div style="background:var(--accent1); border-radius:10px; padding:16px 28px"><p style="color:var(--bg1)">ご承認いただきたいこと</p><h2 style="color:var(--bg1)">B 案での移行開始と予算 0.6 億円</h2></div>
<div style="flex:1; display:flex; gap:16px">
<div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:16px; display:flex; flex-direction:column; justify-content:center; gap:8px"><p style="text-align:center">投資額</p><h2 style="text-align:center">0.6 億円</h2><p style="text-align:center">初期費用のみ</p></div>
<div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:16px; display:flex; flex-direction:column; justify-content:center; gap:8px"><p style="text-align:center">効果</p><h2 style="text-align:center">年 0.4 億円</h2><p style="text-align:center">1.5 年で回収</p></div>
<div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:16px; display:flex; flex-direction:column; justify-content:center; gap:8px"><p style="text-align:center">決定の期限</p><h2 style="text-align:center">4 月 20 日</h2><p style="text-align:center">8 月の切り替えに必要</p></div>
</div>
<div style="border:2px solid var(--accent1); border-radius:10px; padding:12px 24px"><p><strong>決まらない場合：</strong>旧契約の延長に月 500 万円かかる</p></div>
</div>
```
