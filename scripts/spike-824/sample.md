# 表現力の試作（#824）

---

# SlideCraft が選ばれる 3 つの理由

```layout
<div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:24px">
  <div style="background:color-mix(in srgb, var(--accent1) 12%, white); border-radius:12px; padding:24px; display:flex; flex-direction:column; gap:12px">
    <icon name="rocket" style="color:var(--accent1); width:56px"/>
    <h3>速く作る</h3>
    <p>原稿を書けば、会社テンプレに沿ったスライドが数分で出ます。</p>
  </div>
  <div style="background:color-mix(in srgb, var(--accent1) 12%, white); border-radius:12px; padding:24px; display:flex; flex-direction:column; gap:12px">
    <icon name="shield-check" style="color:var(--accent1); width:56px"/>
    <h3>崩れない</h3>
    <p>色と書体はテーマの値だけ。ブランドから外れません。</p>
  </div>
  <div style="background:color-mix(in srgb, var(--accent1) 12%, white); border-radius:12px; padding:24px; display:flex; flex-direction:column; gap:12px">
    <icon name="sparkles" style="color:var(--accent1); width:56px"/>
    <h3>AI が直せる</h3>
    <p>はみ出しや読みにくさは診断で返るので、AI が自分で直せます。</p>
  </div>
</div>
```

---

# 導入の流れ

```layout
<div style="display:flex; flex-direction:column; gap:16px">
  <div style="display:flex; gap:16px; align-items:center">
    <div style="background:var(--accent1); border-radius:8px; padding:12px 20px"><h3 style="color:var(--bg1)">1</h3></div>
    <div style="flex:1"><h3>テンプレを選ぶ</h3><p>会社の .potx をそのまま読み込みます。</p></div>
    <icon name="folder" style="color:var(--accent2); width:40px"/>
  </div>
  <div style="display:flex; gap:16px; align-items:center">
    <div style="background:var(--accent1); border-radius:8px; padding:12px 20px"><h3 style="color:var(--bg1)">2</h3></div>
    <div style="flex:1"><h3>原稿を書く</h3><p>Markdown か、AI に頼んで下書きを作ります。</p></div>
    <icon name="file-text" style="color:var(--accent2); width:40px"/>
  </div>
  <div style="display:flex; gap:16px; align-items:center">
    <div style="background:var(--accent1); border-radius:8px; padding:12px 20px"><h3 style="color:var(--bg1)">3</h3></div>
    <div style="flex:1"><h3>書き出す</h3><p>PowerPoint でそのまま編集できる PPTX になります。</p></div>
    <icon name="package" style="color:var(--accent2); width:40px"/>
  </div>
</div>
```
