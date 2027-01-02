# MCP Integration (Drive It from an AI Agent)

Alledito ships a **headless stdio MCP server** (`alledito serve`) that lets
**upstream AI agents** such as Claude Desktop or Claude Code assemble slides.

The agent (the LLM) decides what goes into the slides, while Alledito's
**deterministic engine** handles layout selection, the fit check, validation,
and PPTX generation. Separating these roles lets you hand slide creation to an AI
that produces polished decks without breaking your template's fonts or color scheme.

- **The agent is the LLM**: The server never calls an LLM itself. It exposes only deterministic engine operations.
- **Headless**: It is a Node process that needs no webview and no browser (it runs independently of the GUI version).
- **No cloud transmission**: `alledito serve` itself sends nothing externally (see the egress section below).

::: tip What this page is
This is a **user-oriented overview** to help you grasp the "why and how" of connecting.
The **full specification** — every tool's arguments, return values, and error contract —
is collected in
[docs/mcp-server.md (GitHub)](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md).
:::

---

## Why MCP

Separate from the visual editor (writing in [Markdown notation](/en/guide/markdown-authoring) and checking in WYSIWYG)
and the [built-in offline AI](/en/guide/ai-setup), MCP adds value in situations like these.

- **You want to hand slide creation to your own agent** — Ask "turn this into slides" in the flow of a conversation,
  and the agent calls Alledito's tools to assemble them and write out a `.pptx`.
- **You want to run batches without launching the GUI** — Because it is headless, you can generate
  deterministically from a script or agent without starting a webview.
- **You want the engine's guarantees as-is** — The engine guarantees automatic layout selection, a warning when body text overflows,
  and template compliance, so the agent can **focus on content** (harness-over-model).

Because of this division of labor, the server exposes only deterministic operations — "read," "edit," "validate," "output" —
and leaves the intelligence (what to write) on the agent side.

---

## Setup — Two Paths

The MCP server communicates over stdio (standard input/output), and the agent normally spawns the process. **The MCP server is bundled with the app**, so in most cases no build is required.

### A. Use the packaged version (no build required, recommended)

The distribution installers (brew / .msi / .AppImage) **bundle a self-contained MCP server (`cli.cjs`) together with a Node runtime** (**bundled since v0.2.0**). It works even if Node is not installed on the system and without cloning the source.

**macOS (Homebrew)** — the cask places `alledito-mcp` on your PATH, so you can register it as-is:

```bash
brew install --cask zyuuryuu/slidecraft/alledito   # skip if already installed
claude mcp add alledito -- alledito-mcp           # for Claude Code
```

**Windows (`.exe` / `.msi`) and Linux (`.deb` / `.rpm`)** — installers from **v0.6.0 on** also put `alledito-mcp` on your PATH (per user; removed on uninstall), so the same one-line command works. On Windows it takes effect in terminals opened **after** the install. For an AppImage, extract it with `--appimage-extract` and register the absolute path of `squashfs-root/usr/bin/alledito-mcp`.

::: info The former name (slidecraft-mcp)
Up to v0.6.0 the app was called SlideCraft and this command was `slidecraft-mcp`. Entries with that name keep working. The ✨ AI connection screen can also replace them with the Alledito item.
:::

When registering via mcp.json in Claude Desktop / Cursor, write `{"command": "alledito-mcp"}`. To point directly at the bundled node plus cli.cjs without using the launcher, and for per-OS details, see "Two ways to use it" in the [MCP server specification](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md).

### B. Launch from source (development version)

Clone the source and build it. This path is for customizing agent integration or debugging the engine.

```bash
npm install
npm run build:mcp        # → generates dist/mcp/cli.js (esbuild, Node ESM; node_modules externalized = run inside the repo)
node dist/mcp/cli.js     # waits as an MCP server over stdio (normally the agent launches it)
```

::: tip Where exported files go
The `.pptx`, PDF and PNG files the AI exports, and the `.scft` files it saves, go to the `Alledito` folder in your Documents.
Nothing is written anywhere else, and an existing file is never overwritten: the new one gets a number.
`--root <dir>` changes the folder it reads and writes. `--no-fs` writes no file at all
(see the [MCP server spec](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md)).
:::

::: details Prerequisites for running from source
`alledito serve` imports only the pure TS engine (`src/engine/*`) and does not depend on DOM/Tauri.
Building from source requires Node.js 20+ (see "Running from source" in [Installation](/en/guide/installation)).
:::

---

## Connecting from an Agent

**The easiest way is to set it up from the GUI.** Open ✨ AI: it finds the AI apps on this PC (Claude Code / Claude Desktop / GitHub Copilot / VS Code + Copilot / Cursor (Grok Build)) and preselects one. Check what will be written and where, press **Add to … settings**, and Alledito is added to that app's settings.

| App | What **Add to … settings** does | Where it is written |
| --- | --- | --- |
| Claude Code | Runs `claude mcp add --scope user …` | `~/.claude.json` |
| Claude Desktop | Writes one `alledito` item to its config file (restart Claude Desktop afterwards) | `claude_desktop_config.json` |
| GitHub Copilot | Runs `copilot mcp add …` | `~/.copilot/mcp-config.json` |
| VS Code + Copilot | Writes one `alledito` item to the config file | `~/.copilot/mcp-config.json` (Copilot in VS Code and Copilot CLI read the same file) |
| Cursor (Grok Build) | Writes one `alledito` item to the config file | `~/.cursor/mcp.json` |

::: tip Claude Desktop or Claude Code?
If you use the Claude desktop app, choose **Claude Desktop**: Alledito then works in both the app's chats and its Code tab. To use it from `claude` in a terminal, choose **Claude Code**.

| Registered with | Chats in the app | Code in the app (running on this PC) | Claude Code in a terminal |
| --- | --- | --- | --- |
| Claude Desktop | Yes | Yes | No |
| Claude Code | No | Yes | Yes |

The [Claude Code documentation](https://code.claude.com/docs/en/desktop#mcp-servers-from-the-claude-desktop-chat-app) says that Code in the app reads both settings. On a PC that has only the Claude Code inside the desktop app and no `claude` command, Claude Desktop is preselected. If you switch to Claude Code, Alledito registers through the copy inside the app (v0.6.0 does not list Claude Code there).
:::

When it writes a config file, your other settings stay as they are, and a copy of the original (`<file name>.alledito-backup-<time>`) is kept in the same folder. If the app is not found or its config file cannot be read, nothing is written: the panel says why and copies what to paste by hand (for Cursor it opens the install link).

Adding it to the settings alone does not connect the app. There are three steps, and the panel shows where you are.

1. **Add to settings** — press **Add to … settings** in Alledito.
2. **Ask in the AI app** — quit Claude Desktop and open it again first (closing the window does not quit it). In Claude Code, ask in a new session. For Claude, a button opens the app with the request typed in; you send it yourself. For Claude Code in a terminal, that button works once you have used Claude Code on the PC before.
3. **Allow** — Alledito asks for your permission once. Press **Allow**. If the AI has stopped answering, go back to the AI app and ask the same thing again.

When the app connects, the panel closes by itself. If it does not connect, **Not connecting?** (shown after you add it to the settings) offers **Check connection**; the raw strings for manual setup (commands, JSON), direct HTTP, and the list of allowed clients are under **Details** there. Once connected, ✨ AI is a column on the right, with **Allowed apps** (where you can revoke them), **Connection setup** and **Stop** in the "…" menu next to the connection status.

Below are examples for registering by hand (**packaged version (A, recommended)**). On macOS with brew installed, `alledito-mcp` works as-is.

### Claude Code

```bash
claude mcp add alledito -- alledito-mcp
```

::: details If the `claude` command is not found (you use only the Claude Code in the desktop app)
On a PC that has only the Claude Code included in the Claude desktop app, `claude` may not work in a terminal. If you only use the app, register with **Claude Desktop** from ✨ AI: it works in both chats and Code. To register with Claude Code by hand, use one of these ways.

- **Edit the config file** — quit Claude, make a copy of `.claude.json` in your user folder (Windows: `%USERPROFILE%\.claude.json`; macOS and Linux: `~/.claude.json`), and add `alledito` to the outermost `mcpServers`. The file holds other settings too, so keep them and add only this one item. If there is no `mcpServers`, create it at the outermost level like this.

```json
{
  "mcpServers": {
    "alledito": {
      "type": "stdio",
      "command": "alledito-mcp"
    }
  }
}
```

- **Install the `claude` command** — follow the [official Claude Code steps](https://code.claude.com/docs/en/quickstart) to install the CLI, then run the line above in a newly opened terminal.

To make the registration apply in every folder, as the config file does, use `claude mcp add --scope user alledito -- alledito-mcp`. It takes effect in new sessions.
:::

### Claude Desktop / Cursor (Grok Build)

**Claude Desktop** can also be set up with the `.mcpb` file in the release Assets (macOS: `alledito-darwin-arm64.mcpb`, Windows: `alledito-win32-x64.mcpb`). Add it under **Settings → Extensions** in Claude Desktop, or drag it onto the settings screen. No JSON editing is needed, and Node is included. **Not connecting?** in the GUI also offers the download. For Cursor, or a release without the `.mcpb`, register the JSON below.

The six built-in templates are available even without the GUI (`list_templates` → `use_template`). To use templates you imported in the GUI, start the Alledito GUI. **The order does not matter**: if you start the GUI after the AI app, the next tool call connects to it, with no restart. Templates you import after that also appear in the AI's list, and deleted ones disappear from it. The collaboration host starts with the GUI, so there is no button to press.

- **You approve each AI app once, in the GUI.** A dialog says that the app is asking to connect; press **Allow** if you recognize it. Closing the dialog or pressing **Deny** refuses it. While it waits, the AI gets `authorization-pending`. The permission is remembered across restarts. Allowed apps are listed under **…** → **Allowed apps** in ✨ AI, where you can revoke them. An app you denied keeps working on its own until you restart the GUI. If the app quit before you pressed **Allow**, the dialog appears once more the next time it connects.
- **You can work on different decks at the same time.** Open two or more sessions of the same AI app and let each make its own deck: they stay connected side by side, with no extra dialog. Each deck an AI makes opens in its own tab. If the AI does not say which deck it means, Alledito refuses, so the deck you are looking at is never changed by mistake. An AI sees only the decks it made and the decks you gave it ([Give an open deck to an AI](#give-an-open-deck-to-an-ai)).
- **An app with a deck open on its own does not switch over by itself.** When the GUI is found, the result's `note` asks to save the deck and close it with `close_document`; the calls after that go to the GUI. When you quit the GUI, the next call goes back to working alone (with no deck) and the `note` says so.
- **If an allowed app is suddenly refused (`authorization-denied`, reason `proof-failed`)**, it has lost the secret that proves its permission, or another program used the same name. If you recognize the app, revoke it in the list above, then restart the AI app (or the GUI) and allow it again.

To register by hand, add it under `mcpServers` in `claude_desktop_config.json` (Cursor, renamed Grok Build in 2026-12: `~/.cursor/mcp.json`, or `.cursor/mcp.json` in the project root).

```json
{
  "mcpServers": {
    "alledito": {
      "command": "alledito-mcp"
    }
  }
}
```

> **If it does not connect**: run `alledito-mcp --doctor`. It starts the server and shows its response, version, number of tools and `--root` on one screen (the same check as **Check connection** in the GUI).

### Give an open deck to an AI

Allowing an app to connect does not show it your open decks. You give decks one at a time.

- **Give it yourself** — in ✨ AI, press **Share with AI** under "This deck and AI". You get a text with a share code (a throwaway string that hands over this deck once). Send it in the chat that should use the deck. It works once, within 10 minutes. For another chat, make a new text with **Share with another chat**.
- **When the AI asks** — if an AI wants to use a deck, Alledito asks you. Choose the deck and press **Allow**. Closing the dialog gives nothing.
- **When you first connect** — tick "Also let it use the open deck" in the connection dialog to do both at once.

While a deck is shared you cannot add, duplicate, delete or reorder its slides, paste or move images, change its template, bulk-edit it with AI, accept suggestions in bulk, or close it. You can still edit text, tables and figures, and undo or redo. To stop sharing, do one of these.

- **Stop sharing this deck** in the bar above the deck: no AI can use this deck any more. What the AI changed stays in the deck, and your other decks stay shared. The notes on this deck and its "AI changes" list are cleared.
- **…** → **Allowed apps** in ✨ AI: revoke a whole app, or one deck.

You can give one deck to two chats. An AI does not overwrite a slide that you or another chat changed without its knowing. "AI changes" shows which AI made each change; chats of the same app are told apart by `#1` and `#2`.

A permission ends 24 hours after its last use, or when you quit Alledito. Share the deck again to continue.

::: warning In a chat you give confidential decks to, turn off web access and similar tools
An AI app can send the contents of a deck elsewhere with its other tools, such as web search. Alledito cannot stop that, so turn those tools off in the AI app. Also, a permission belongs to the app: if you paste the share text or the deck's `docId` into another chat of the same app, that chat may be able to use the deck too.
:::

### GitHub Copilot (VS Code, CLI)

Copilot in VS Code and GitHub Copilot CLI read the same user file, `~/.copilot/mcp-config.json` (under `COPILOT_HOME` if set). With Copilot CLI, one line registers it:

```bash
copilot mcp add alledito -- alledito-mcp
```

To write the file yourself, add it under `mcpServers` (each server with `"type": "stdio"`):

```json
{
  "mcpServers": {
    "alledito": {
      "type": "stdio",
      "command": "alledito-mcp",
      "tools": ["*"]
    }
  }
}
```

VS Code's `.vscode/mcp.json` and profile `mcp.json` (the `servers` format) belong to the Local harness, which VS Code plans to remove in 2027-02. For new setups use `~/.copilot/mcp-config.json` above ([VS Code MCP configuration](https://code.visualstudio.com/docs/agents/reference/mcp-configuration), [Copilot CLI MCP](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers)).

::: details Registering when a Windows client cannot spawn a `.cmd`, on v0.5.0 or older, with an AppImage, or with the source version (B)
- **Windows**: from v0.6.0 on, `alledito-mcp` (really `alledito-mcp.cmd`) is on PATH. If your client cannot spawn a `.cmd` directly, set `command` to `cmd` and `args` to `["/c", "alledito-mcp"]` (Claude Code: `claude mcp add alledito -- cmd /c alledito-mcp`).
- **Installers v0.5.0 or older** (no launcher): register the **absolute path to the bundled node plus `cli.cjs`**. Windows: `command` = `<install dir>\node.exe`, `args` = `["<install dir>\cli.cjs"]` (same folder). Linux: `command` = `/usr/bin/node`, `args` = `["/usr/lib/Alledito/cli.cjs"]`.
- **AppImage**: run `./Alledito_<ver>_amd64.AppImage --appimage-extract` and set `command` to the absolute path of `squashfs-root/usr/bin/alledito-mcp`.
- **Source version (B)**: set `command` to `node` and `args` to `["/absolute/path/to/slidecraft/dist/mcp/cli.js"]` (an absolute path). In Claude Code: `claude mcp add alledito -- node /absolute/path/to/slidecraft/dist/mcp/cli.js`.

In all of these cases Copilot also needs `"type": "stdio"` (Copilot CLI: `copilot mcp add alledito -- <command> <args>`). For the per-OS mechanics and caveats, see the [MCP server specification](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md).
:::

After registration, Alledito's tools (described below) become visible to the agent.

::: warning Don't register the HTTP endpoint directly (anti-pattern)
For every client, register the **stdio command (`alledito-mcp`) only** — the single entry shown above. Do **not**
register the collab host's **HTTP endpoint (`http://127.0.0.1:PORT/mcp` + bearer token)** with your agent directly.
The collab host's **port is ephemeral and its token rotates on every launch** by design (deliberately not pinned, for
security), so a direct registration forces you to **rewrite the config every time you restart the GUI**.

If you register `alledito-mcp` instead, the CLI looks for the host on every tool call and **forwards** to its HTTP endpoint
while the GUI is running (the CLI fetches the port/token internally — **you never touch them**); with no GUI it runs solo.
So **one static config auto-switches between collab and solo, and the port/token chase disappears** (the adaptive front,
ADR-0033).

If you're already registering the HTTP endpoint directly, remove it and switch to the stdio command
(Claude Code: `claude mcp remove alledito` → `claude mcp add alledito -- alledito-mcp`).
:::

---

## Setting Up the Skill (SKILL.md)

An MCP connection hands over **tools** (engine operations). In addition, giving the agent **a procedure for "how to author"**
lets it reliably produce the deck you intend. That procedure lives in
[`SKILL.md`](https://github.com/zyuuryuu/slidecraft/blob/main/SKILL.md) — within 40 lines it gives **only the order of
operations**: connect → `bootstrap` (the whole authoring contract in one call) → provision a template → `set_slide_markdown` →
diagrams → the `get_deck_issues` feedback loop (one visual check, at the end) → `validate_deck`/`export_pptx`. The contracts
themselves (never-silent, the envelope, `data:image` only, …) are spoken by the server: they are in the `bootstrap` response and
the tool descriptions (ADR-0037 D3).

**How to hand it over (by agent):**

- **Claude Code / Agent Skills** — **place `SKILL.md` as a skill** (with `name` / `description` in the frontmatter).
  When working inside the repository, it is read as-is.
- **Claude Desktop and the like** — at the start of the conversation, **hand over the contents of `SKILL.md` as system instructions / context** (paste or attach).

::: tip The runtime contract takes precedence
`SKILL.md` is a **generic procedure**. The **exact formatting, layout names, and body budget** for the template currently loaded
are always most-current and authoritative in the **self-describing contract** that `bootstrap()` (which bundles
`get_authoring_guide()` and the other cold reads) returns at runtime. Tell the agent to "call `bootstrap` first" (`SKILL.md` states this too).
:::

---

## Overview of the Main Tools

The server exposes many tools, but the flow you need to remember is simple. First, use **`get_authoring_guide`**
to receive "how to write for this template," then author accordingly. That is the basic loop.

### Entry points (open / create a project)

| Tool | Role |
|---|---|
| `open_project(dataBase64)` | Loads a base64 `.scft`. Returns `{slideCount, diagnostics, contract}` |
| `new_project(templateBase64, markdown?)` | Creates a new project from a base64 `.pptx` template (plus optional Markdown). Goes through the same formatting path as the GUI's Write draft |
| `create_template(spec?)` | When there are no template bytes, **generates a template** from a name, fonts, and a 9-color palette and returns a `templateId` for `use_template`. Missing pieces are filled from a preset |

### Read the contract (learn how to write)

| Tool | Role |
|---|---|
| `get_authoring_guide()` | **The entry point for authoring.** Markdown formatting resolved to this template's layout names, separator comments (`<!-- col/kpi/step -->`), tables/code, the body budget, and pointers to the diagram guide |
| `get_diagram_types()` | The menu of diagram kinds (the **12** authorable types) |
| `get_diagram_guide(type)` | The syntax plus a JSON example for the chosen diagram type |
| `get_slide_pattern(id?)` | Page patterns for management reports (16 of them: KPI dashboard, variance bridge, driver tree, plan vs. actual, option comparison, roadmap, decision request, …). Without an `id`, the menu; with one, a finished slide in Markdown to fill in |

Choosing between diagram styles works the same as in the visual editor. The **12** native types go in ` ```diagram ` (DiagramSpec),
while `class` / `state` / `ER` / `mindmap` go in ` ```mermaid `. See [Diagrams](/en/guide/diagrams) for details.

### Read / edit slide content

| Tool | Role |
|---|---|
| `get_slide(index)` | A **structured read** of one slide (resolved layout, presence of a diagram, bullet count, budget, capacity — measured body usage, predictedSplit — a split dry-run, that slide's issues, Markdown). One call is enough to plan an edit |
| `get_slide_markdown(index)` | The raw Markdown of one slide (layout already resolved) |
| `get_slide_image(index)` | Returns the slide's **current rendering as a PNG** (the AI's visual design check). Screenshots the same shared rendering as the preview / HTML export, using a locally installed Chrome/Edge (960×540 px). Optional feature (see below) |
| `get_slide_html(index)` | Returns the slide's **current rendering as a self-contained HTML string** (the same shared rendering `get_slide_image` screenshots — zero `<script>`, fonts embedded). Works even without a local Chrome/Edge — rasterize it with whatever means the caller has |
| `get_deck_image(start?, columns?, maxSlides?, onlyChanged?)` | Returns **thumbnails of the whole deck as ONE PNG** (a grid; each cell is labeled with its 0-based index). Do the finishing check with one call instead of one `get_slide_image` per slide. Defaults: 5 columns, at most 30 slides (fewer when you ask for few columns, so the thumbnails stay legible); the remainder is reported as `truncated:true` with `nextStart`. `onlyChanged:true` returns only the slides whose rendering changed since the last look |
| `get_deck_html(start?, columns?, maxSlides?)` | The same contact sheet as `get_deck_image`, as a **self-contained HTML string** (for environments without a browser) |
| `set_slide_markdown(index, markdown)` | Replaces one slide (diagrams/mermaid are auto-preserved, validated, and invalid input is never-silent rejected) |
| `set_slide_diagram(index, source, format, ...)` | Sets a diagram from DiagramSpec/Mermaid. Replaces an existing diagram, or adds to the body area on a text slide. On a slide with two or more diagrams, `figure` says which one |
| `apply_design_intent(index, intent)` | Applies **spatial intent** to a diagram (text left / diagram right, node emphasis, orientation change). *Only for slides that have a diagram* |

To circle or box part of a screenshot, read a rough position from `get_image_grid` (the image with a 10% grid over it) and pass it to `snap_mark`. It returns a `<!-- mark: … -->` line fitted to the outline of that part ([syntax](/en/guide/markdown-authoring#red-circles-and-boxes-on-images-tables-and-diagrams-mark)).

::: warning Beware of replacing the whole deck
`set_deck_markdown(markdown)` replaces the entire deck, and **diagrams are not preserved**.
When you want to fix just one slide, use `set_slide_markdown` or `insert_slide`.
:::

::: tip The visual check (`get_slide_image`) needs a browser
`get_slide_image` shoots with a **locally installed Chrome/Edge only** — it is **never bundled or
auto-downloaded** (so a stale, unpatched browser is never shipped). If none is found it does not fail
silently but returns `{ok:false, code:"browser-not-found"}` with guidance (set `SLIDECRAFT_BROWSER` to
point at one). Capture runs network-dead in a throwaway profile, and embedded fonts keep CJK from
tofu-ing. It is an **optional** feature — authoring and export work fine without a browser.
:::

### Structure operations (slide order)

| Tool | Role |
|---|---|
| `insert_slide(index, markdown, position?)` | Inserts one slide before/after (other slides' diagrams are preserved = surgical) |
| `delete_slide(index)` | Deletes (the last remaining slide is never-silent rejected) |
| `move_slide(fromIndex, toIndex)` | Reorders (diagrams/layout preserved) |
| `duplicate_slide(index, position?)` | Duplicates (diagrams/tables/code byte-identical) |

### Deterministic levers (automatic handling of overflow and formatting)

| Tool | Role |
|---|---|
| `split_overflowing_slides()` | Mechanically splits every overflowing text slide **without shrinking the font**. Never runs by itself |
| `convert_bullets_to_table(index)` | Key-value bullets → GFM table (succeeds with "nothing applicable" when there is no target) |

### Adjusting templates and diagnostics

| Tool | Role |
|---|---|
| `augment_template(structures?)` | Switches to a derived template with the layouts the template lacks (2 / 3 columns, comparison, cards, KPI). The original template is unchanged |
| `adjust_template(recipe)` | Switches to a derived template with replaced fonts, scaled text sizes and changed colors |
| `set_review_rules(rules)` | Turns review rules (such as "missing title") on or off one by one, for the current session only |

### Working with a person (only while connected to the GUI)

| Tool | Role |
|---|---|
| `request_document(shareCode?, reason?)` | Gets permission to use a deck the person has open, and the `docId` to pass in later calls. With a share code it works at once; without one the person chooses a deck on screen |
| `get_user_focus(docId)` | The slides the person has selected in that deck, so "fix this slide" works |
| `list_request_memos()` | Reads the notes the person attached to slides |
| `resolve_request_memo(memoId, resolution?)` | Marks a note as done, with a short word on what was done |

Listing and undoing the AI's changes is up to the person, so it exists only in the GUI ([Working with your AI app](/en/guide/ai-setup#working-with-your-ai-app)).

### Ready-made requests (MCP prompts)

AI apps that support MCP prompts offer these in a menu or as slash commands.

| Prompt | What it does |
|---|---|
| `make_deck` | Makes a deck from a request or manuscript, confirming the outline first |
| `fix_selected_slides` | Revises the slides selected in the GUI as you instruct |
| `review_deck` | Reviews the whole deck, fixes what it can and reports |

### Validate, save, and output

| Tool | Role |
|---|---|
| `validate_deck()` | Deck validation plus `exportReadiness` (scans for un-convertible Mermaid) |
| `save_project()` | Saves a `.scft`. It goes to the Alledito folder in Documents and `{path, file}` is returned (`includeBase64: true` returns the contents as `{dataBase64}` instead of a file). The three below work the same way |
| `export_pptx(onUnsupportedMermaid?, charts?)` | Generates a `.pptx` headlessly as native vectors and returns `{dataBase64, skipped}`. `charts: "native"` turns pie, bar, line and radar charts into PowerPoint charts whose data can be edited |
| `export_pdf(onUnsupportedMermaid?)` | Prints the deck to PDF and returns `{dataBase64, pages, skipped}` (one slide per page, selectable text; needs a local Chrome/Edge) |
| `export_png(onUnsupportedMermaid?)` | Turns every slide into a PNG (1920×1080) in one ZIP, numbered in order, and returns `{dataBase64, slides, width, height, skipped}` (needs a local Chrome/Edge; for a long deck, start with `--root` to write a file instead) |

::: tip Handling un-convertible Mermaid
The 13 native diagram types and tables come out as editable PPTX shapes. Convertible Mermaid also becomes native diagrams automatically.
On the other hand, **`gitGraph` / `sankey` / `C4` and the like cannot be drawn headlessly**, so `export_pptx` rejects them by default
(it does not silently drop them). Passing `onUnsupportedMermaid: "skip"` omits those slides and reports them in `skipped`.
You can check in advance via `exportReadiness` from `validate_deck`.
:::

---

## The Typical Loop (from the Agent's Point of View)

The flow an agent follows is roughly as follows.

0. **Provision a template** — Pass an existing `.scft` to `open_project`, or a `.pptx` to `new_project`.
   If there are no bytes, generate one with `create_template(...)` and pass the returned `templateId` to `use_template` as `id`.
1. **Read the contract** — Grasp the formatting from the `contract` returned on open and from `get_authoring_guide`. To include a diagram,
   get the syntax via `get_diagram_types` → `get_diagram_guide(type)`.
2. **Author / edit** — One slide at a time with `set_slide_markdown(i, md)` (stay within the budget). For structure,
   `insert_/delete_/move_/duplicate_slide`; for diagrams, `set_slide_diagram`. Check state as a structured read with `get_slide(i)`.
3. **Follow the next move** — Follow the `hints` attached to each edit's return (deterministic — the same deck yields the same hints).
   Key-value → `convert_bullets_to_table(i)`. The `diagnostics` of an edit hold only the must-fix issues that have not been sent yet.
   For overflow, shorten, rearrange or divide, whichever suits the content (no slide is split automatically). The same issue is never sent twice, so leaving one on purpose is fine.
   When done, call `get_deck_issues` once to check the whole deck.
4. **Validate** — Check `exportReadiness` with `validate_deck`.
5. **Output** — `export_pptx` (or `save_project`) makes the file, in the Alledito folder in Documents.

::: details How errors are returned (overview)
Every rejection returns as JSON with `{ ok: false }`, and only unexpected exceptions become `isError: true`.
Domain rejections (invalid Markdown, deleting the last remaining slide, etc.) carry only `error`; guard rejections (out-of-range index, not open, etc.)
carry a machine-readable `code`. For the full contract, see
[docs/mcp-server.md](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md).
:::

---

## Collaborative Host Mode (GUI Launches → AI Rides Along on the Same Deck)

You register **one command** (`alledito serve` / `alledito mcp`), and it **checks on every tool call whether the GUI
is running** (an adaptive front — ADR-0033). If the GUI is hosting a collab session, the AI **rides along**
on it and edits the decks the human gave it (otherwise it runs solo). **You never write two MCP configs.**

- **Lifecycle for multiple documents** — `list_documents` / `request_document` / `close_document`. Under GUI collab
  the AI can work on several decks. It passes `docId` every time, and `close_document` only gives its permission back (the deck stays with the person). Solo mode has only `close_document`; closing the deck lets the server switch over to the GUI (ADR-0040 D2).
- **Server-side `undo` / `redo`** — step the deck's truth back / forward. **These work in solo mode too** (the payoff
  of unifying onto a single control plane — ADR-0033 D1).
- **Using registered templates** — Once the GUI feeds a master registry into the host with `register_templates`,
  the AI can browse the list with `list_templates` and **mint a new project** with `use_template(id, markdown?)`.
  Because it can pick a template without carrying the bytes, this is the shortest path via the host (in solo mode,
  bring the template bytes, use `create_template`, or pick Midnight or one of the GUI's six built-in templates with the same `list_templates` → `use_template`).

This enables collaboration where the AI rides along on a deck the human gave it from the GUI, and the human reviews the result.
When the GUI and AI edits conflict, it is detected via optimistic locking and the client re-fetches.

---

## About Data Transmission (Egress)

- `alledito serve` itself sends nothing to the cloud or to an LLM.
- However, **the moment you connect to an agent, the deck's contents are passed to that agent's model**.
  The very choice to "connect" is opt-in egress. When handling confidential slides,
  make the call based on whether you are connecting to a local or cloud agent.
- The GUI's AI Assist has a separate "local-model-only mode," which governs GUI → LLM transmission
  (a different boundary from the MCP path). See [AI Setup](/en/guide/ai-setup) for details.

---

## Related Pages

- [Diagrams](/en/guide/diagrams) — the 12 kinds of the `diagram` fence and how to write `mermaid`
- [Markdown Notation](/en/guide/markdown-authoring) — the grammar of the Markdown the agent writes
- [Templates](/en/guide/templates) — importing `.pptx` and creating new ones
- [AI Setup](/en/guide/ai-setup) — the built-in offline AI and local-model-only mode
- [FAQ](/en/guide/faq) — frequently asked questions
- [docs/mcp-server.md (GitHub)](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md) — the full specification of all tools, resources, and the error contract
