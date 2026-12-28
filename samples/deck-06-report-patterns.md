# 今期は増収増益で来期はクラウドに集中する
> 2026 年度の総括

```layout
<div style="flex:1; display:flex; flex-direction:column; gap:14px">
<div style="flex:1; display:flex; gap:12px"><div style="width:210px; background:var(--accent1); border-radius:10px; padding:12px; display:flex; flex-direction:column; justify-content:center"><h2 style="text-align:center; color:var(--bg1)">+20%</h2></div><div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 24px; display:flex; flex-direction:column; justify-content:center; gap:6px"><h3>売上は 144 億円に伸びた</h3><p>クラウドが 52 億円から 80 億円に増えた</p></div></div>
<div style="flex:1; display:flex; gap:12px"><div style="width:210px; background:var(--accent1); border-radius:10px; padding:12px; display:flex; flex-direction:column; justify-content:center"><h2 style="text-align:center; color:var(--bg1)">65 億円</h2></div><div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 24px; display:flex; flex-direction:column; justify-content:center; gap:6px"><h3>営業利益は計画を 5% 上回った</h3><p>売上の伸びが費用の増加を上回った</p></div></div>
<div style="flex:1; display:flex; gap:12px"><div style="width:210px; background:var(--accent1); border-radius:10px; padding:12px; display:flex; flex-direction:column; justify-content:center"><h2 style="text-align:center; color:var(--bg1)">1.2%</h2></div><div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 24px; display:flex; flex-direction:column; justify-content:center; gap:6px"><h3>解約率は 0.7 ポイント下がった</h3><p>問い合わせに当日中に答えるようにした</p></div></div>
</div>
```

---

# 主要 3 指標はすべて計画より良かった
> 2026 年度の経営指標

```layout
<div style="flex:1; display:flex; flex-direction:column; gap:16px">
<div style="display:flex; gap:16px">
<div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 20px"><p>売上</p><h2>144 億円</h2><p>計画比 +8%</p></div>
<div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 20px"><p>営業利益</p><h2>65 億円</h2><p>計画比 +5%</p></div>
<div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 20px"><p>解約率</p><h2>1.2%</h2><p>計画 1.5%</p></div>
</div>
<div style="flex:1; display:flex; gap:16px">
<div style="flex:1; display:flex; flex-direction:column; gap:4px">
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
<div style="flex:1; display:flex; flex-direction:column; gap:4px">
<p><strong>売上の内訳（%）</strong></p>
<diagram>
type: pie
title: ""
pie: {style: doughnut, center: "144\n億円"}
nodes:
  - {id: a, label: クラウド, value: 80}
  - {id: b, label: 保守, value: 32}
  - {id: c, label: 機器, value: 32}
</diagram>
</div>
</div>
</div>
```

Source: 管理会計（2026 年度）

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

Source: 販売管理データ（2023〜2026 年度）

---

# 増益の主因は新規の契約で費用の増加を補った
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
  categories: [前期, 数量, 価格改定, 原価, 為替, 今期]
  series:
    - {kind: bar, name: 営業利益, values: [50, 19, 5, -6, -3, 65]}
  table:
    - {name: 理由, values: ["", 新規の契約, 平均 4% 値上げ, 部材の値上がり, 円安, ""]}
  groups:
    - {from: 数量, to: 価格改定, label: 売上で +24}
    - {from: 原価, to: 為替, label: 費用で -9}
```

Source: 管理会計（2025・2026 年度）

---

# 売上を伸ばしたのはクラウドの新規契約

```layout
<div style="flex:1; display:flex; flex-direction:column; gap:10px">
<div style="flex:1; display:flex"><div style="flex:1; display:flex; align-items:center"><div style="flex:1; height:100%; display:flex; flex-direction:column"><div style="flex:1; display:flex; gap:16px; align-items:center"><div style="display:flex; gap:6px; align-items:center"><div style="width:12px; height:12px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><p>前年</p></div><div style="display:flex; gap:6px; align-items:center"><div style="width:12px; height:12px; background:var(--accent1)"></div><p>今年</p></div></div><div style="display:flex"><div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:8px; padding:6px 12px 0px; display:flex; gap:8px; align-items:center"><div style="flex:1"><p>売上</p><h3>+24</h3></div><div style="height:48px; display:flex; gap:4px; align-items:end"><div style="width:12px; height:40px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="width:12px; height:48px; background:var(--accent1)"></div></div></div></div><div style="flex:1; display:flex; align-items:center"><p>前年差（億円）</p></div></div></div><div style="width:26px; display:flex"><div style="width:12px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div><div style="width:2px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="flex:2; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div><div style="width:12px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:2"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div></div>
<div style="flex:3.2; display:flex; flex-direction:column">
<div style="flex:1; display:flex"><div style="flex:1; display:flex; align-items:center"><div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:8px; padding:6px 12px 0px; display:flex; gap:8px; align-items:center"><div style="flex:1"><p>クラウド</p><h3>+28</h3></div><div style="height:48px; display:flex; gap:4px; align-items:end"><div style="width:12px; height:17.33px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="width:12px; height:26.67px; background:var(--accent1)"></div></div></div></div><div style="width:26px; display:flex"><div style="width:12px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div><div style="width:2px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="flex:2; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div><div style="width:12px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:2"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div></div>
<div style="flex:2.07; display:flex; flex-direction:column">
<div style="flex:1; display:flex; gap:16px; align-items:center; padding:3px 0px"><div style="flex:1; display:flex"><div style="flex:1; border:3px solid var(--accent1); background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:8px; padding:6px 12px 0px; display:flex; gap:8px; align-items:center"><div style="flex:1"><p>新規契約</p><h3>+18</h3></div><div style="height:48px; display:flex; gap:4px; align-items:end"><div style="width:12px; height:6.67px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="width:12px; height:12.67px; background:var(--accent1)"></div></div></div></div><div style="flex:1"><p><strong>契約社数 1.8 倍</strong></p></div></div>
<div style="flex:1; display:flex; gap:16px; align-items:center; padding:3px 0px"><div style="flex:1; display:flex"><div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:8px; padding:6px 12px 0px; display:flex; gap:8px; align-items:center"><div style="flex:1"><p>既存契約</p><h3>+10</h3></div><div style="height:48px; display:flex; gap:4px; align-items:end"><div style="width:12px; height:10.67px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="width:12px; height:14px; background:var(--accent1)"></div></div></div></div><div style="flex:1"><p>利用部門が増加</p></div></div>
</div></div>
<div style="flex:1; display:flex"><div style="flex:1; display:flex; align-items:center"><div style="flex:1; border:2px solid color-mix(in srgb, var(--tx1) 45%, var(--bg1)); background:var(--bg1); border-radius:8px; padding:5px 12px 1px; display:flex; gap:8px; align-items:center"><div style="flex:1"><p>保守と機器</p><h3>−4 ↓</h3></div><div style="height:48px; display:flex; gap:4px; align-items:end"><div style="width:12px; height:22.67px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="width:12px; height:21.33px; background:var(--accent1)"></div></div></div></div><div style="width:26px; display:flex"><div style="width:12px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div><div style="width:2px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="flex:2; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div><div style="width:12px; display:flex; flex-direction:column"><div style="flex:1"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:2"></div><div style="height:2px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="flex:1"></div></div></div>
<div style="flex:2.07; display:flex; flex-direction:column">
<div style="flex:1; display:flex; gap:16px; align-items:center; padding:3px 0px"><div style="flex:1; display:flex"><div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:8px; padding:6px 12px 0px; display:flex; gap:8px; align-items:center"><div style="flex:1"><p>保守</p><h3>+1</h3></div><div style="height:48px; display:flex; gap:4px; align-items:end"><div style="width:12px; height:10.33px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="width:12px; height:10.67px; background:var(--accent1)"></div></div></div></div><div style="flex:1"><p>契約数は横ばい</p></div></div>
<div style="flex:1; display:flex; gap:16px; align-items:center; padding:3px 0px"><div style="flex:1; display:flex"><div style="flex:1; border:2px solid color-mix(in srgb, var(--tx1) 45%, var(--bg1)); background:var(--bg1); border-radius:8px; padding:5px 12px 1px; display:flex; gap:8px; align-items:center"><div style="flex:1"><p>機器</p><h3>−5 ↓</h3></div><div style="height:48px; display:flex; gap:4px; align-items:end"><div style="width:12px; height:12.33px; background:color-mix(in srgb, var(--tx1) 45%, var(--bg1))"></div><div style="width:12px; height:10.67px; background:var(--accent1)"></div></div></div></div><div style="flex:1"><p>計画どおり縮小</p></div></div>
</div></div>
</div></div>
<div style="background:var(--accent1); border-radius:8px; padding:5px 12px"><p style="color:var(--bg1)"><strong>来期の営業は新規契約に人を寄せる</strong></p></div>
</div>
```

---

# 営業利益は計画を上回ったが販管費は超過
> 2026 年度の計画と実績（億円）

| 項目 | 計画 | 実績 | 計画比 | 利益への影響 | 主な理由 |
| :-- | --: | --: | --: | :-: | :-- |
| 売上 | 133 | 144 | 108% | +11 | クラウドの新規契約 |
| 売上原価 | 40 | 43 | 108% | −3 | 売上に連動 |
| 粗利 | 93 | 101 | 109% | +8 | 価格改定 |
| 販管費 | 31 | 36 | 116% | −5 | 採用の前倒し |
| 営業利益 | 62 | 65 | 105% | +3 | 粗利の増加 |
<!-- highlight: col=5 bar -->
<!-- highlight: row=5 -->

Source: 管理会計（2026 年度）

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
  table:
    - {name: 割合, values: [40%, 22%, 17%, 13%, 8%]}
    - {name: 前年差, values: ["+12", "−3", "+2", "0", "−1"]}
</diagram>
<div style="width:320px; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:16px 20px; display:flex; flex-direction:column; justify-content:center; gap:18px">
<div><h3>上位 2 つで 6 割</h3><p>120 社のうち 74 社</p></div>
<div><h3>価格は 4 番目</h3><p>値下げの効果は小さい</p></div>
<div><h3>対策は導入支援</h3><p>契約後 90 日まで伴走</p></div>
</div>
</div>
```

Source: 解約時の聞き取り（2026 年度の 120 社）

---

# 費用と期間で優位な B 案を推奨
> 基盤移行の 3 案の比較

| 観点 | A 案：自社構築 | B 案：クラウド（推奨） | C 案：段階移行 |
| :-- | :-: | :-: | :-: |
| 初期費用 | ◔ 1.2 億円 | ● 0.6 億円 | ◕ 0.8 億円 |
| 移行期間 | ◑ 6 か月 | ● 4 か月 | ◔ 10 か月 |
| 拡張性 | ◔ 増設が必要 | ● 自動で増減 | ◑ 移行後に対応 |
| 運用の人数 | ◔ 5 人 | ● 2 人 | ◕ 3 人 |
| 総合 | ◔ | ● | ◑ |
<!-- highlight: col=3 -->

Source: 3 社の見積もり（2027 年 3 月）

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

Source: 管理会計（2025・2026 年度）

---

# 導入支援と研修動画から着手する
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
    - {label: 研修動画, x: 0.25, y: 0.6}
    - {label: 基盤移行, x: 0.65, y: 0.74}
    - {label: 資料の統一, x: 0.12, y: 0.22}
    - {label: 独自端末, x: 0.65, y: 0.2}
</diagram>
<div style="width:320px; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:16px 20px; display:flex; flex-direction:column; justify-content:center; gap:18px">
<div><h3>すぐ着手</h3><p>導入支援と研修動画</p></div>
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
  style: roadmap
  tasks:
    - {name: 現行の棚卸し, section: 準備, start: 0, end: 14, status: done}
    - {name: 方式の決定, section: 準備, start: 14, end: 40, status: active}
    - {name: 環境の構築, section: 移行, start: 40, end: 75}
    - {name: データの移送, section: 移行, start: 65, end: 105}
    - {name: 利用者の教育, section: 定着, start: 80, end: 122}
    - {name: 切り替え, section: 定着, start: 122, end: 122, status: milestone}
```

---

# 最優先の課題は人員の不足で 5 月中に補う
> 基盤移行の課題と対策

| 課題 | 影響 | 対策 | 担当 | 期限 |
| :-- | :-: | :-- | :-: | :-: |
| 移行の人員が 2 人足りない | 大 | 外部の技術者を契約する | 人事部 | 5/31 |
| 旧データの形式が不統一 | 中 | 変換の手順を先に試す | 情報部 | 5/28 |
| 利用者の習熟に時間がかかる | 中 | 部門ごとに研修を開く | 営業部 | 7/31 |
| 旧契約の終了日が近い | 小 | 1 か月の延長を交渉する | 購買部 | 6/15 |
<!-- highlight: col=2 scale good=low -->
<!-- highlight: row=2 -->

Source: 移行の会議の記録（2027 年 4 月）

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

---

# 伸びの 8 割は製造業で来期も製造業に寄せる
> 業種別の売上（億円）と伸び・粗利率・解約率

```layout
<div style="flex:1; display:flex; flex-direction:column; gap:12px">
<div style="flex:1; display:flex; gap:24px">
<diagram style="flex:1">
type: xychart
title: ""
nodes: []
xychart:
  horizontal: true
  labels: true
  highlight: [製造]
  categories: [製造, 小売, 金融, 医療, 公共]
  series:
    - {kind: bar, name: 売上, values: [52, 34, 28, 18, 12]}
  table:
    - {name: 伸び, values: ["+58%", "+10%", "+4%", "+13%", "−8%"]}
    - {name: 粗利率, values: [74%, 68%, 71%, 66%, 59%]}
    - {name: 解約率, values: [0.6%, 1.9%, 0.9%, 1.2%, 2.4%]}
</diagram>
<div style="width:300px; display:flex; flex-direction:column; justify-content:center; gap:8px">
<div style="display:flex; gap:10px; align-items:center"><div style="width:36px; height:36px; background:var(--accent1); border-radius:18px; display:flex; flex-direction:column; justify-content:center"><p style="text-align:center; color:var(--bg1)"><strong>1</strong></p></div><div style="flex:1"><p><strong>製造だけが急伸</strong></p><p>更新の需要を取れた</p></div></div>
<div style="display:flex; gap:10px; align-items:center"><div style="width:36px; height:36px; background:var(--accent1); border-radius:18px; display:flex; flex-direction:column; justify-content:center"><p style="text-align:center; color:var(--bg1)"><strong>2</strong></p></div><div style="flex:1"><p><strong>粗利率も最も高い</strong></p><p>標準の機能で足りる</p></div></div>
<div style="display:flex; gap:10px; align-items:center"><div style="width:36px; height:36px; background:var(--accent1); border-radius:18px; display:flex; flex-direction:column; justify-content:center"><p style="text-align:center; color:var(--bg1)"><strong>3</strong></p></div><div style="flex:1"><p><strong>公共は縮小</strong></p><p>個別の対応が重い</p></div></div>
</div>
</div>
<div style="background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:8px 20px"><p><strong>営業 10 人を製造へ移し公共の新規の受注は止める</strong></p></div>
</div>
```

Source: 販売管理データ（2026 年度）

---

# 導入までの 40 日のうち 14 日は審査の順番待ち
> 工程ごとの日数と原因・打ち手

```layout
<div style="flex:1; display:flex; flex-direction:column; gap:12px">
<diagram style="flex:1">
type: xychart
title: ""
nodes: []
xychart:
  horizontal: true
  style: stacked
  labels: true
  highlight: [審査]
  colors:
    - {name: 待ち, color: accent1}
    - {name: 作業, color: accent2}
  categories: [申し込み, 審査, 設定, 教育, 切り替え]
  series:
    - {kind: bar, name: 作業, values: [2, 3, 5, 4, 2]}
    - {kind: bar, name: 待ち, values: [2, 14, 4, 2, 2]}
  table:
    - {name: 原因, values: [書類の不備, 担当が 1 人, 手順がばらつく, 日程が合わない, 夜間だけの作業]}
    - {name: 打ち手, values: [入力時に検査, 基準で自動化, 型をそろえる, 動画に変える, 昼にも行う]}
</diagram>
<div style="background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:8px 20px"><p><strong>審査の待ちを 4 日に縮めると全体は 30 日になる</strong></p></div>
</div>
```

Source: 導入の記録（2026 年度の 86 件の中央値）

---

# 費用の半分は人件費で先に減らすのは保守
> 2026 年度の費用と打ち手

```layout
<div style="flex:1; display:flex; flex-direction:column; gap:12px">
<div style="flex:1; display:flex; gap:12px">
<div style="flex:3; display:flex; flex-direction:column; gap:4px">
<p><strong>費用の割合（%）</strong></p>
<diagram>
type: pie
title: ""
pie: {style: doughnut, center: "79\n億円", highlight: [人件費]}
nodes:
  - {id: a, label: 人件費, value: 40}
  - {id: b, label: 仕入れ, value: 15}
  - {id: c, label: その他, value: 24}
</diagram>
</div>
<div style="width:24px; display:flex; align-items:center"><svg viewBox="0 0 28 80"><polygon points="0,0 28,40 0,80" fill="var(--accent1)"/></svg></div>
<div style="flex:5; display:flex; flex-direction:column; gap:4px">
<p><strong>人件費 40 億円の内訳</strong></p>
<diagram>
type: xychart
title: ""
nodes: []
xychart:
  horizontal: true
  labels: true
  highlight: [保守]
  categories: [開発, 保守, 営業, 導入支援, 管理]
  series:
    - {kind: bar, name: 人件費, values: [12, 11, 8, 6, 3]}
  table:
    - {name: 打ち手, values: [部品の共通化, 返答を自動化, 訪問を半減, 研修を動画に, 申請を電子化]}
    - {name: 見込み, values: ["−0.8", "−1.5", "−0.3", "−0.4", "−0.1"]}
</diagram>
</div>
</div>
<div style="background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:8px 20px"><p><strong>見込む 3.1 億円のうち 2.3 億円は保守と開発で減らす</strong></p></div>
</div>
```

Source: 管理会計（2026 年度）
