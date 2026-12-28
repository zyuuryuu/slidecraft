# TRIAL ONLY
T=$(ls public/templates/slide/*.pptx | head -1)
echo "== usual"; node trial/docs.mjs dist/mcp/cli.cjs "$T" "$HOME/Documents"
echo "== home with a Japanese name"; H="/tmp/山田 太郎"; mkdir -p "$H/Documents"; HOME="$H" node trial/docs.mjs dist/mcp/cli.cjs "$T" "$H/Documents"
echo "== not allowed to write"; R="/tmp/読み取り専用"; mkdir -p "$R/Documents"; chmod 555 "$R/Documents"; HOME="$R" node trial/docs.mjs dist/mcp/cli.cjs "$T" "$R/Documents" refused; exit 0
