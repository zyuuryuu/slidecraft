/**
 * CollabSetup (つながらないとき in the connect drawer) — stdio-first registration (#297). Locks:
 *  1. it shows 接続を確認 and 詳細 (the stdio snippet is under 詳細), unconditionally — no url/token required.
 *  2. url / token / the `--transport http` snippet render ONLY inside the collapsed "advanced" block,
 *     and are ABSENT from the default (closed) render — not just visually hidden.
 *  3. the token is masked by default inside the advanced block; a reveal toggle shows the real value.
 *  4. ja/en carry the same collabPanel.* key set (no missing translation falls back to raw key).
 */
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import "../src/i18n"; // init side-effect → useTranslation interpolates (ja default) instead of echoing keys
import CollabSetup, { AdvancedHttp } from "../src/components/CollabSetup";
import { STDIO_SNIPPET, DESKTOP_JSON_SNIPPET, httpSnippet, maskToken } from "../src/components/collab-panel-snippets";
import ja from "../src/i18n/locales/ja.json";
import en from "../src/i18n/locales/en.json";

const URL = "http://127.0.0.1:54321/mcp";
const TOKEN = "s3cr3t-per-launch-token";

const setupProps = {
  connected: true,
  locked: false,
  showMcpb: false,
  url: URL,
  token: TOKEN,
  hostJsonPath: "/Users/x/.slidecraft/host.json",
  onStop: () => {},
};

describe("collabPanel.* i18n key parity", () => {
  it("ja and en expose the exact same set of collabPanel keys", () => {
    expect(Object.keys(ja.collabPanel).sort()).toEqual(Object.keys(en.collabPanel).sort());
  });
});

describe("httpSnippet / maskToken (pure helpers)", () => {
  it("builds the --transport http claude mcp add command from url + token", () => {
    expect(httpSnippet(URL, TOKEN)).toBe(
      `claude mcp add --transport http slidecraft ${URL} --header "Authorization: Bearer ${TOKEN}"`,
    );
  });

  it("masks a token without leaking its characters", () => {
    const masked = maskToken(TOKEN);
    expect(masked).not.toBe(TOKEN);
    expect(masked).not.toContain(TOKEN);
    expect(masked).not.toContain("s3cr3t");
  });
});

describe("CollabSetup (つながらないとき): default render", () => {
  const html = renderToStaticMarkup(<CollabSetup {...setupProps} />);

  it("#823: the raw stdio/JSON strings are folded under 詳細", () => {
    expect(html).toContain(ja.connectTargets.detailsSummary);
    expect(html).not.toContain(STDIO_SNIPPET);
    expect(html).not.toContain(DESKTOP_JSON_SNIPPET.replace(/"/g, "&quot;"));
  });

  it("does NOT render the endpoint url, the raw token, or the HTTP snippet by default", () => {
    expect(html).not.toContain(URL);
    expect(html).not.toContain(TOKEN);
    expect(html).not.toContain("--transport http");
  });

  it("still renders the checks and 詳細 when url/token are not yet available", () => {
    const html2 = renderToStaticMarkup(<CollabSetup {...setupProps} connected={false} url={undefined} token={undefined} />);
    expect(html2).toContain(ja.collabPanel.doctorButton);
    expect(html2).toContain(ja.connectTargets.detailsSummary);
  });
});

describe("AdvancedHttp: the folded HTTP-direct disclosure", () => {
  it("renders nothing but the toggle when closed", () => {
    const html = renderToStaticMarkup(
      <AdvancedHttp open={false} onToggle={() => {}} url={URL} token={TOKEN} hostJsonPath="/x/host.json" />,
    );
    expect(html).not.toContain(URL);
    expect(html).not.toContain(TOKEN);
    expect(html).not.toContain("--transport http");
  });

  it("reveals url + masked token + the http snippet when open", () => {
    const html = renderToStaticMarkup(
      <AdvancedHttp open onToggle={() => {}} url={URL} token={TOKEN} hostJsonPath="/x/host.json" />,
    );
    expect(html).toContain(URL);
    expect(html).toContain("--transport http");
    // token itself stays masked until the user clicks reveal — even inside the opened block
    expect(html).not.toContain(TOKEN);
    expect(html).toContain(maskToken(TOKEN));
  });
});
