---
layout: home

hero:
  name: SlideCraft
  text: Markdown → PowerPoint
  tagline: Your template stays untouched. Your editing stays the same. Only the finish looks handcrafted.
  actions:
    - theme: brand
      text: Starter Guide
      link: /en/guide/getting-started
    - theme: alt
      text: Install
      link: /en/guide/installation
    - theme: alt
      text: GitHub
      link: https://github.com/zyuuryuu/slidecraft

features:
  - icon: 📝
    title: Write in Markdown
    details: Headings, bullet lists, tables, and diagrams — all in Markdown, plus cards, numbered steps, and red circles or boxes to point things out. Leave layout and styling to the template and the engine, so you can focus on the content.
  - icon: 📊
    title: 13 native diagrams + Mermaid
    details: Flowcharts, sequence diagrams, Gantt charts, KPIs, and 8 more — output as editable PPTX shapes. class/state/ER/mindmap come through via Mermaid.
  - icon: 🎨
    title: Your company's template, or one of six built in
    details: Import your company's .pptx and its colors, fonts, and layouts are applied as-is. No template at hand? Pick one of six made for reports, handouts, pitches, executive briefings, marketing and more.
  - icon: 🤖
    title: Work with the AI app you already use
    details: SlideCraft finds Claude, GitHub Copilot, Cursor and others and connects with one confirmation. Attach requests to slides, then check what the AI changed and undo it one change at a time.
  - icon: 🖥
    title: Refine it in a form
    details: Edit tables as a grid, and KPIs, steps, cards and comparisons item by item. Put the final touches in yourself, without writing Markdown, while the styling stays intact.
  - icon: 🔒
    title: Works offline
    details: Writing, editing and exporting all work without AI. For material that must not go to the cloud, use the built-in AI (llamafile), which runs entirely on your machine.
---

## What is SlideCraft

**SlideCraft** is a desktop app (Tauri v2 + React + TypeScript) that fills slides written in Markdown/YAML into a **company PowerPoint template** to produce a
`.pptx`. You write the text in Markdown while the template and the engine handle placement and styling — a division of labor that lets you build polished slides **without breaking fonts or layouts**.

- **Write** — Markdown ([Authoring Guide](/en/guide/markdown-authoring) · [Diagrams](/en/guide/diagrams))
- **See / Refine** — a preview that reflects the template's colors and fonts, where you adjust content and design separately ([Two-Stage Editing](/en/guide/editing-and-export))
- **Ship** — a `.pptx` made of editable shapes, a PDF, PNG images, or a standalone HTML deck with transitions
- **Work with AI** — connect the AI app you already use and ask it to draft or revise ([AI setup](/en/guide/ai-setup) · [MCP guide](/en/guide/mcp))

Start with [Install](/en/guide/installation) → [Starter Guide](/en/guide/getting-started).

::: tip Early release (0.x)
See the [changelog](/en/changelog) for what is new in the latest version. Since this is a 0.x release, breaking changes may occur even in MINOR updates. Please send bugs and requests via [Reporting Issues](/en/guide/reporting-issues).
:::
