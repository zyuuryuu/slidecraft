/**
 * instructions.ts — ADR-0051: the MCP server's `instructions` (sent once at connection). The shortest path through the
 * tools, for an AI that has no SKILL.md; apps that load tools on demand also use it to decide when to look here.
 * It is sent to every session, so tests/mcp-context-budget.test.ts holds it under 2KB. Every tool named must exist.
 */
export const SERVER_INSTRUCTIONS = [
  "SlideCraft: PowerPoint (.pptx) スライドを、会社や内蔵のテンプレートの書体・配色・レイアウトのまま Markdown から作り、直す。",
  "手順（読み物は会話に残るので、同じものを読み直さない）：",
  "1. bootstrap を 1 回（資料を開く前）。利用者が開いている資料を直すなら request_document（使えるときだけ）。",
  "2. use_template(id) で始め、返った docId を以後のすべてに渡す。get_authoring_guide を 1 回読む（bootstrap は呼び直さない）。",
  "3. 図は get_diagram_guide(type)、報告書のページは get_slide_pattern(id) を、使う種類だけ読む。",
  "4. 初稿は set_deck_markdown で全体を 1 回で入れ、その後は set_slide_markdown で直すスライドだけ書く。",
  "5. 編集の返事の diagnostics は、必ず直す課題のうち、まだ伝えていないものだけ。直してから次へ進む。一通り済んだら get_deck_issues を 1 回。",
  "6. 課題が片付いたら get_deck_image を 1 回。直した後は onlyChanged:true、細部だけ get_slide_image。",
].join("\n");
