/**
 * template-tools.ts — #568 段 3 / #570 段 3 の MCP 口: 開いている doc のテンプレから**派生テンプレ**を作って適用する
 * （augment_template / adjust_template）＋ get_deck_issues の本文倍率提案（overflow-scale-hint）。
 *
 * - 派生は常に「元テンプレ bytes ＋ レシピ（書体置換 → 倍率 → 合成の固定順）」から作り直す（Issue #570 裁定）。
 *   元 bytes とレシピは doc（Session）ごとに WeakMap で持つ（session.ts は R1 凍結なので触らない）。だから
 *   adjust を 2 回呼んでも倍率は重ならず、adjust と augment をどちらから呼んでも結果は同じ。
 *   元 bytes は最初の派生時点の doc のテンプレ（open/new 直後のもの）。.scft を保存して開き直すと、派生済みの
 *   テンプレが新しい「元」になる（レシピはデッキに保存しない — デッキ側に倍率を持たない・R8）。
 * - 元テンプレは書き換えない（adjustTemplate / augmentAndVerify は派生 bytes を返す）。適用は new_project と同じ
 *   健全性ゲート（loadTemplate → buildCatalog → assessTemplateHealth）を通す。deck は変えない（undo 履歴の外）。
 *   rev の前進と collab への通知（deckChanged{templateChanged}・#616）は呼び出し側（server.ts mutateTemplate →
 *   host-core commitTemplateChange）が `changed:true` を見て行う。
 * - 何も変わらない（足すものが無い／元にできない）ときは適用せず理由を返す（never-silent）。
 */
import { z } from "zod";
import type { Session } from "./session";
import { requireLoaded, getDiagnostics } from "./session";
import { GuardError } from "./guard-errors";
import { loadTemplate, type TemplateData } from "../engine/template-loader";
import { buildCatalog, assessTemplateHealth } from "../engine/template-catalog";
import { adjustTemplate, isNoopRecipe, type TemplateAdjustRecipe } from "../engine/template-adjust";
import { augmentAndVerify } from "../engine/layout-augment";
import { ALL_AUGMENT_STRUCTURES, type AugmentStructure } from "../engine/layout-augment-structures";
import { expandColorMap, readTemplateColors } from "../engine/template-colors";
import { colorPairs, contrastIssues } from "../engine/template-color-check";
import { DEFAULT_SHRINK_RULE, type ShrinkRule } from "../engine/column-font-shrink";
import type { DeckIssue } from "../engine/deck-diagnostics";
import type { DeckIR } from "../engine/slide-schema";
import { countOverflows, overflowScaleIssue, suggestBodyScale, type OverflowScaleSuggestion } from "../engine/overflow-scale-hint";
import { ooxmlBytes } from "../engine/ooxml-zip";

interface Derivation {
  source: Uint8Array; // 元テンプレ（不変）
  sourceName: string;
  recipe?: TemplateAdjustRecipe;
  structures?: AugmentStructure[];
  rule?: ShrinkRule;
}
const derivations = new WeakMap<Session, Derivation>();

const bytesOf = (t: TemplateData) => ooxmlBytes(t.zip, "STORE");

async function derivationOf(s: Session): Promise<Derivation> {
  const { template } = requireLoaded(s);
  return derivations.get(s) ?? { source: await bytesOf(template), sourceName: s.meta.templateName };
}

/** 元 bytes ＋ レシピ → 派生 bytes（固定順）。合成のゲート不合格は理由付きで返す。 */
async function build(d: Derivation) {
  let bytes = d.source;
  if (d.recipe && !isNoopRecipe(d.recipe)) bytes = await adjustTemplate(bytes, d.recipe);
  if (!d.structures?.length) return { bytes, added: [], skipped: [], failures: [] as string[] };
  const r = await augmentAndVerify(bytes, { structures: d.structures, rule: d.rule });
  return { bytes: r.bytes, added: r.added, skipped: r.plan.skipped, failures: r.failures, reason: r.reason };
}

const derivedName = (d: Derivation) => `${d.sourceName || "テンプレ"}${d.recipe && !isNoopRecipe(d.recipe) ? "（調整）" : ""}${d.structures?.length ? "（強化）" : ""}`;

/** 派生 bytes を doc のテンプレとして入れる（new_project と同じ健全性ゲート）。deck は変えない。 */
async function install(s: Session, bytes: Uint8Array, d: Derivation): Promise<{ templateName: string; overflow: { before: number; after: number } }> {
  const overflowBefore = countOverflows(getDiagnostics(s).issues);
  const template = await loadTemplate(bytes);
  const catalog = buildCatalog(template);
  const health = assessTemplateHealth(catalog);
  if (health.status === "rejected") throw new Error(`派生テンプレが使用できません: ${health.findings.filter((f) => f.level === "block").map((f) => f.message).join(" ")}`);
  s.template = template;
  s.catalog = catalog;
  s.meta.templateName = derivedName(d);
  s.dirty = true;
  derivations.set(s, d);
  return { templateName: s.meta.templateName, overflow: { before: overflowBefore, after: countOverflows(getDiagnostics(s).issues) } };
}

/** augment_template: 無い構造を合成して足す（structures 省略＝全構造）。前回までに足した構造は保つ（和集合）。 */
export async function augmentDocTemplate(s: Session, structures?: readonly AugmentStructure[], rule?: ShrinkRule) {
  const d = await derivationOf(s);
  const want = new Set([...(d.structures ?? []), ...(structures ?? ALL_AUGMENT_STRUCTURES)]);
  // 省略は doc の現在の rule を保つ。比較は既定値で正規化（省略と明示 "steps" は同じ派生 — PR #606 D1）。
  const nextRule = rule ?? d.rule;
  const ruleChanged = (nextRule ?? DEFAULT_SHRINK_RULE) !== (d.rule ?? DEFAULT_SHRINK_RULE);
  const next: Derivation = { ...d, structures: ALL_AUGMENT_STRUCTURES.filter((x) => want.has(x)), rule: nextRule };
  const r = await build(next);
  if (r.failures.length) return { ok: false as const, changed: false, failures: r.failures };
  const fresh = r.added.filter((a) => !(d.structures ?? []).includes(a.structure) || ruleChanged);
  const asked = new Set(structures ?? ALL_AUGMENT_STRUCTURES);
  const skipped = [
    ...r.skipped.filter((x) => asked.has(x.structure)).map((x) => ({ structure: x.structure, reason: x.reason })),
    ...r.added.filter((a) => asked.has(a.structure) && !fresh.includes(a)).map((a) => ({ structure: a.structure, reason: `この doc では「${a.name}」として追加済みです。` })),
  ];
  if (fresh.length === 0) return { changed: false, added: [], skipped, ...(r.reason ? { reason: r.reason } : {}) };
  const res = await install(s, r.bytes, next);
  return { changed: true, ...res, added: fresh.map((a) => ({ structure: a.structure, name: a.name })), skipped };
}

const FontMap = z.array(z.object({ from: z.string().min(1), to: z.string().min(1) }).strict());
const Hex = z.string().regex(/^#?[0-9A-Fa-f]{6}$/, "6 桁の 16 進で指定してください（例: 1A2B3C）");
const ColorMap = z.array(z.object({ from: Hex, to: Hex }).strict());
const Factor = z.number().positive();
export const RecipeSchema = z
  .object({
    fonts: z.object({ latin: FontMap.optional(), ea: FontMap.optional(), scope: z.enum(["theme", "theme+inline"]).optional() }).strict().optional(),
    scale: z.object({ title: Factor.optional(), body: Factor.optional(), other: Factor.optional() }).strict().optional(),
    colors: ColorMap.optional(),
  })
  .strict();

/** レシピの比較キー: no-op は「無し」と同じ・キー順に依らない。 */
function recipeKey(r: TemplateAdjustRecipe | undefined): string {
  if (!r || isNoopRecipe(r)) return "";
  const canon = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v;
  return JSON.stringify(canon(r));
}

/** #860: 配色の置換で文字が読みにくくなる枠（悪い順に 10 件まで）。画面の警告と同じ判定。 */
async function colorWarningsOf(source: Uint8Array, recipe: TemplateAdjustRecipe): Promise<string[]> {
  if (!recipe.colors?.length) return [];
  const [tpl, colors] = await Promise.all([loadTemplate(source), readTemplateColors(source)]);
  const issues = contrastIssues(colorPairs(tpl), expandColorMap(recipe.colors, colors));
  return issues.slice(0, 10).map((i) => `${i.layout} / ${i.frame}: 文字 #${i.text} と背景 #${i.under} の比が ${i.ratio.toFixed(1)}:1（目安 ${i.min}:1 以上）`);
}

/** adjust_template: レシピ（JSON 文字列）で書体置換・倍率・配色置換を掛けた派生を適用する。前回の合成は保つ（固定順で掛け直す）。 */
export async function adjustDocTemplate(s: Session, recipeJson: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(recipeJson);
  } catch {
    throw new GuardError("recipe が JSON として読めません（例: {\"scale\":{\"body\":0.9}}）。", "invalid-argument");
  }
  const v = RecipeSchema.safeParse(parsed);
  if (!v.success) throw new GuardError(`recipe が不正です: ${v.error.issues.map((i) => `${i.path.join(".") || "(root)"} ${i.message}`).join(" / ")}`, "invalid-argument");
  const d = await derivationOf(s);
  // 実効レシピが今と同じ（{} 等の no-op を含む）なら適用しない — changed:true と言って何も変えない嘘を返さない（PR #606 D2）。
  if (recipeKey(v.data) === recipeKey(d.recipe)) return { changed: false, recipe: v.data, reason: "このレシピでは doc のテンプレは変わりません（no-op か、既に適用済みのレシピ）。" };
  const next: Derivation = { ...d, recipe: v.data };
  const r = await build(next);
  if (r.failures.length) return { ok: false as const, changed: false, failures: r.failures };
  const colorWarnings = await colorWarningsOf(d.source, v.data);
  return { changed: true, ...(await install(s, r.bytes, next)), recipe: v.data, ...(colorWarnings.length ? { colorWarnings } : {}) };
}

// ── get_deck_issues: 本文倍率の提案（#570 段 3）──
const suggestionCache = new WeakMap<TemplateData, WeakMap<DeckIR, OverflowScaleSuggestion | null>>();

/** 今のレシピの本文倍率に相対倍率 factor を掛けた**絶対**レシピ（adjust_template は元テンプレから作り直すため）。
 *  hint の試算と、hints に載せる提案レシピの両方がこれを使う（同じレシピを試算し、同じレシピを提案する）。 */
function scaledRecipe(prev: TemplateAdjustRecipe | undefined, factor: number): TemplateAdjustRecipe {
  const body = Math.round((prev?.scale?.body ?? 1) * factor * 10000) / 10000;
  return { ...(prev ?? {}), scale: { ...(prev?.scale ?? {}), body } };
}

/** 溢れがあるときだけ提案を 1 件足す（無ければ入力の配列をそのまま返す＝応答は従来どおり）。
 *  hint 用に、adjust_template に渡す**絶対**レシピ（前回の本文倍率 × 提案倍率）も返す。
 *  試算は adjust_template と同じ build（元テンプレ bytes ＋ 絶対レシピ・合成も同じ固定順）で作る（PR #682・R8）。
 *  派生がまだ無い doc では元＝今のテンプレ・レシピ無しなので、従来の「今の bytes × 候補倍率」と同じ bytes になる。 */
export async function withOverflowScaleHint(s: Session, issues: DeckIssue[]): Promise<{ issues: DeckIssue[]; recipe?: string }> {
  if (countOverflows(issues) === 0 || s.disabledReviewRules.has("overflow-scale-hint")) return { issues };
  const { deck, template } = requireLoaded(s);
  let byDeck = suggestionCache.get(template);
  if (!byDeck) suggestionCache.set(template, (byDeck = new WeakMap()));
  let sug = byDeck.get(deck);
  if (sug === undefined) {
    const d = await derivationOf(s);
    const trial = async (factor: number) => {
      const r = await build({ ...d, recipe: scaledRecipe(d.recipe, factor) });
      return r.failures.length ? undefined : r.bytes; // 合成が通らない倍率は適用もできない → 候補から外す
    };
    byDeck.set(deck, (sug = (await suggestBodyScale(await bytesOf(template), deck, trial)) ?? null));
  }
  if (!sug) return { issues };
  return { issues: [...issues, overflowScaleIssue(sug, issues)], recipe: JSON.stringify(scaledRecipe(derivations.get(s)?.recipe, sug.scale)) };
}
