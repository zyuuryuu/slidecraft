/**
 * ai-settings-simplify-823.test.tsx — #823 後半「アプリ内の AI」の設定を簡素化（新しい機能は足さない・ADR-0042 D1）。
 *  1. 既定で見える操作は「プロバイダ・（モデル＋更新）・（キー＋表示＋記憶）」と「詳細」の開閉だけ。
 *     候補数（Best-of-N）・Base URL の手入力・ローカル限定のスイッチは「詳細」（1 つの折りたたみ）に入る。
 *  2. Base URL は、既定の値が無い Custom（OpenAI 互換）のときだけ詳細の外に出す（必須の項目を隠さない）。
 *  3. オフライン AI（builtin）ではキーも URL も出さない（従来どおり）。
 *  4. ローカル限定が有効なとき（従来どおり）と、モデル一覧が取れず「Base URL を確認」と出ているときは詳細が開いている。
 *  5. 詳細の見出しは ja「詳細」／en「Details」（協働パネルの「詳細」と同じ語）。
 */
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import en from "../src/i18n/locales/en.json";
import AiSettingsPopover from "../src/components/AiSettingsPopover";
import type { AiGeneration } from "../src/components/useAiGeneration";

const noop = () => {};
const WARN = { ok: false, needsUserAction: true, tone: "warn", label: "APIキー未設定", hint: "" };
function fakeAi(over: Partial<Record<string, unknown>> = {}): AiGeneration {
  return {
    provider: "openai", setProvider: noop, cfg: { apiKey: "", baseURL: "https://api.openai.com/v1", model: "" },
    preset: { native: false, keyRequired: true }, setField: noop, rememberKey: true, setRememberKey: noop,
    models: [], modelsError: "", refreshModels: noop, ollamaModels: null, switchToOllama: noop, connection: WARN,
    switchToBuiltin: noop, stopBuiltin: noop, builtinStatus: { kind: "idle" }, weightsPresent: null, builtinModel: null,
    localModelOnly: false, setLocalModelOnly: noop, localBlocked: false, bestOfN: 1, setBestOfN: noop, ...over,
  } as unknown as AiGeneration;
}

/** The markup outside / inside the single <details> (詳細). */
function split(html: string): { outside: string; inside: string; open: boolean } {
  const m = html.match(/<details([^>]*)>([\s\S]*?)<\/details>/);
  if (!m) throw new Error("no <details>");
  return { outside: html.replace(m[0], ""), inside: m[2], open: /\bopen\b/.test(m[1]) };
}
const BASE_URL = 'placeholder="' + ja.aiSettings.baseUrlPlaceholder.replace(/"/g, "&quot;") + '"';

describe("#823 アプリ内 AI の設定: 上級者向けは「詳細」1 つに畳む", () => {
  it("OpenAI: 候補数・Base URL・ローカル限定は詳細の中、キーとモデルは外", () => {
    const html = renderToStaticMarkup(<AiSettingsPopover ai={fakeAi()} />);
    expect(html.match(/<details/g)?.length).toBe(1);
    const { outside, inside, open } = split(html);
    expect(open).toBe(false);
    for (const s of [ja.aiSettings.bestOfNLabel, 'type="number"', BASE_URL, ja.localOnly.localModelOnly]) {
      expect(inside, s).toContain(s);
      expect(outside, s).not.toContain(s);
    }
    expect(outside).toContain('type="password"');
    expect(outside).toContain(ja.aiSettings.modelPlaceholder);
  });

  it("Custom（既定の URL が無い）: Base URL は詳細の外に出す", () => {
    const { outside, inside } = split(renderToStaticMarkup(
      <AiSettingsPopover ai={fakeAi({ provider: "custom", cfg: { apiKey: "", baseURL: "", model: "" }, preset: { native: false, keyRequired: false } })} />,
    ));
    expect(outside).toContain(BASE_URL);
    expect(inside).not.toContain(BASE_URL);
  });

  it("Claude（native）: Base URL はどこにも無い", () => {
    const html = renderToStaticMarkup(<AiSettingsPopover ai={fakeAi({ provider: "claude", preset: { native: true, keyRequired: true } })} />);
    expect(html).not.toContain(BASE_URL);
  });

  it("オフライン AI: キーも URL も出さない", () => {
    const html = renderToStaticMarkup(<AiSettingsPopover ai={fakeAi({ provider: "builtin", cfg: { apiKey: "", baseURL: "", model: "" } })} />);
    expect(html).not.toContain('type="password"');
    expect(html).not.toContain(BASE_URL);
  });

  it("ローカル限定が有効なら詳細は開いている", () => {
    expect(split(renderToStaticMarkup(<AiSettingsPopover ai={fakeAi({ localModelOnly: true })} />)).open).toBe(true);
  });

  it("モデル一覧が取れない（エラーが Base URL の確認を促す）ときは詳細が開いている", () => {
    expect(split(renderToStaticMarkup(<AiSettingsPopover ai={fakeAi({ modelsError: "Failed to fetch" })} />)).open).toBe(true);
    expect(split(renderToStaticMarkup(<AiSettingsPopover ai={fakeAi({ modelsError: "" })} />)).open).toBe(false);
  });

  it("見出しは ja「詳細」／en「Details」", () => {
    expect(ja.localOnly.advancedSettings).toBe("詳細");
    expect(en.localOnly.advancedSettings).toBe("Details");
  });
});
