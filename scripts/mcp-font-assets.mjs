// mcp-font-assets.mjs — the ONE list of font files shipped next to the bundled MCP server (#904).
//
// The server's slide pages (get_slide_image / get_deck_image / get_slide_html / get_deck_html) embed the Noto
// fonts subset to the characters they draw (src/mcp/font-subset-node.ts). The GUI's own copy of the fonts is
// compiled into the app executable, so a Node process cannot read it: cli.cjs / host.cjs need real files.
// They look in the `fonts/` directory beside themselves; `to` is relative to the server's directory.
//
// Used by scripts/mcpb-manifest.mjs (.mcpb) and scripts/verify-deb-launcher.mjs (CI's real .deb check).
// src-tauri/tauri.bundle.conf.json is static JSON and repeats it; tests/mcp-font-assets.test.ts pins the match.

export const MCP_FONT_ASSETS = [
  { from: "public/fonts/NotoSansJP-Variable.ttf", to: "fonts/NotoSansJP-Variable.ttf" },
  { from: "public/fonts/NotoSerifJP-Variable.ttf", to: "fonts/NotoSerifJP-Variable.ttf" },
  // The OFL requires its text to travel with the fonts, MIT likewise with the wasm.
  { from: "public/fonts/OFL-NotoSansJP.txt", to: "fonts/OFL-NotoSansJP.txt" },
  { from: "public/fonts/OFL-NotoSerifJP.txt", to: "fonts/OFL-NotoSerifJP.txt" },
  { from: "node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm", to: "fonts/harfbuzz-subset.wasm" },
  { from: "node_modules/harfbuzzjs/LICENSE", to: "fonts/LICENSE-harfbuzzjs.txt" },
];
