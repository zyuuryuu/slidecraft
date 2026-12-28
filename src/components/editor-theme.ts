/**
 * editor-theme.ts — the look of the manuscript editor (CodeMirror), painted with the app's theme tokens (src/index.css), so
 * it follows Dark / Light / Modern. Before #649 it was One Dark in every theme: a black editor in the light app.
 * Which part of the text gets which colour stays One Dark's; only the colours are ours.
 */
import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { color as oneDark, oneDarkHighlightStyle } from "@codemirror/theme-one-dark";

const TOKEN_OF: Record<string, string> = {
  [oneDark.chalky]: "warn", [oneDark.whiskey]: "warn", [oneDark.coral]: "danger-soft", [oneDark.cyan]: "cyan", [oneDark.sage]: "ok",
  [oneDark.malibu]: "accent-soft", [oneDark.violet]: "brand-soft", [oneDark.stone]: "muted", [oneDark.ivory]: "fg", [oneDark.invalid]: "fg",
};

export const editorHighlight = HighlightStyle.define(
  oneDarkHighlightStyle.specs.map((s) => (s.color ? { ...s, color: `var(--${TOKEN_OF[s.color] ?? "fg"})` } : s)),
);

const look = EditorView.theme({
  "&": { height: "100%", color: "var(--fg)", backgroundColor: "var(--canvas)" },
  ".cm-scroller": { overflow: "auto" },
  ".cm-content": { caretColor: "var(--fg)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--fg)" },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--accent) 8%, transparent)" },
  ".cm-gutters": { backgroundColor: "var(--canvas)", color: "var(--faint)", borderRight: "1px solid var(--edge)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--surface)", color: "var(--fg)" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "color-mix(in srgb, var(--accent) 30%, transparent)" },
  ".cm-tooltip": { backgroundColor: "var(--panel)", color: "var(--fg)", border: "1px solid var(--edge2)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--edge)", color: "var(--fg)" },
  ".cm-completionDetail": { color: "var(--muted)" },
});

export const editorTheme = [look, syntaxHighlighting(editorHighlight)];
