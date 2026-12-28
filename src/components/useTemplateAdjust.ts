/**
 * useTemplateAdjust.ts — #570 段 2「テンプレ調整」の状態とライフサイクル（App から切り出し・R1）。
 *
 * - start(): 前に出ている資料が**今使っているテンプレート**を「元テンプレ」として固定し（一覧で最後に選んだものではない・#1084）、
 *   theme の書体スロットと、替えられる色（#860）を読む。テンプレートとデッキも退避する（プレビュー中に容量が変わると
 *   デッキの自動分割＝re-fit が走り得るので、キャンセルで戻すため）。
 * - preview(recipe): **元テンプレ＋レシピ**から毎回派生を作ってゲート経由で適用する（調整の上塗りをしない）。
 *   連打は直列化し、最後に要求されたレシピだけが最終的に適用される（古い結果が新しい結果を上書きしない）。
 * - apply(recipe): 最新レシピの派生を「<元名>（調整）」としてマスター一覧に登録・選択する。元テンプレは
 *   一覧にそのまま残る（元ファイルは書き換えない）。
 * - cancel(): 退避したテンプレートとデッキを、そのままのオブジェクトで戻す（保存済みの資料は保存済みのまま）。
 *
 * 途中でタブを替えても、効く先は始めた資料（session.docId）だけ。その資料が閉じられたら調整も終わる。
 */
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { NO_INPUTS, type AdjustInputs } from "./adjust-inputs";
import type { AdjustResult } from "./apply-template";
import { isNoopRecipe, readThemeFontSlots, type TemplateAdjustRecipe, type ThemeFontSlots } from "../engine/template-adjust";
import { readTemplateColors } from "../engine/template-colors";
import { colorChoices, type ColorChoices } from "../engine/template-color-check";
import { loadTemplate } from "../engine/template-loader";
import type { MasterEntry } from "./useMasterRegistry";
import type { DocState, TemplateState } from "./useDocumentStore";
import type { DeckIR } from "../engine/slide-schema";
import { ooxmlBytes } from "../engine/ooxml-zip";

type Snapshot = TemplateState & { deck: DeckIR | null };

export interface AdjustSession {
  /** The document being adjusted. */
  docId: string;
  sourceName: string;
  bytes: Uint8Array;
  slots: ThemeFontSlots;
  /** #860: the colours this template lets the user change, read once from the source. */
  colors?: ColorChoices;
}

interface Deps {
  docs: DocState[];
  activeId: string;
  registerMaster: (name: string, bytes: Uint8Array) => MasterEntry;
  linkMaster: (docId: string, entry: MasterEntry) => void;
  /** Apply source + recipe as a derived template to that document (useTemplateApply). */
  applyAdjusted: (docId: string, bytes: Uint8Array, recipe: TemplateAdjustRecipe, name: string) => Promise<AdjustResult>;
  restore: (docId: string, to: Snapshot) => void;
}

/** A template whose colours cannot be read still opens the panel — without the colour fields. */
const readColorChoices = async (bytes: Uint8Array) =>
  Promise.all([loadTemplate(bytes), readTemplateColors(bytes)]).then(([tpl, colors]) => colorChoices(tpl, colors)).catch(() => undefined);

const key = (r: TemplateAdjustRecipe) => JSON.stringify(isNoopRecipe(r) ? {} : r);

export function useTemplateAdjust({ docs, activeId, registerMaster, linkMaster, applyAdjusted, restore }: Deps) {
  const { t } = useTranslation();
  const [open, setSession] = useState<AdjustSession | null>(null);
  const session = open && docs.some((d) => d.id === open.docId) ? open : null;
  const [inputs, setInputs] = useState<AdjustInputs>(NO_INPUTS);
  const [busy, setBusy] = useState(false);
  const snapshot = useRef<Snapshot | null>(null);
  // Serialisation: one adjust at a time; the latest requested recipe wins.
  const chain = useRef<Promise<void>>(Promise.resolve());
  const latest = useRef<string>("");
  const applied = useRef<{ key: string; bytes?: Uint8Array }>({ key: "" });
  // Set once apply/cancel begins: a debounced preview firing in that window must not land AFTER the
  // source is restored (or after the derived master is registered).
  const closing = useRef(false);

  const adjustedName = useCallback((s: AdjustSession) => s.sourceName + t("app.adjustSuffix"), [t]);

  const start = useCallback(async () => {
    const doc = docs.find((d) => d.id === activeId);
    if (!doc?.templateData) return;
    const { templateData, templateName, masterId, history } = doc;
    const bytes = await ooxmlBytes(templateData.zip, "STORE");
    const [slots, colors] = await Promise.all([readThemeFontSlots(bytes), readColorChoices(bytes)]);
    snapshot.current = { templateData, templateName, masterId, deck: history.present };
    closing.current = false;
    applied.current = { key: key({}) };
    latest.current = key({});
    setInputs(NO_INPUTS);
    setSession({ docId: doc.id, sourceName: templateName || "template", bytes, slots, colors });
  }, [docs, activeId]);

  const run = useCallback((s: AdjustSession, recipe: TemplateAdjustRecipe): Promise<void> => {
    latest.current = key(recipe);
    chain.current = chain.current.then(async () => {
      if (latest.current !== key(recipe) || applied.current.key === key(recipe)) return; // superseded / already shown
      setBusy(true);
      try {
        const r = await applyAdjusted(s.docId, s.bytes, recipe, adjustedName(s));
        if (r.ok) applied.current = { key: key(recipe), bytes: r.adjustedBytes };
      } finally {
        setBusy(false);
      }
    });
    return chain.current;
  }, [adjustedName, applyAdjusted]);

  const preview = useCallback((recipe: TemplateAdjustRecipe) => {
    if (session && !closing.current) void run(session, recipe);
  }, [session, run]);

  const cancel = useCallback(async () => {
    if (!session) return;
    closing.current = true;
    latest.current = "";
    await chain.current;
    if (snapshot.current) restore(session.docId, snapshot.current);
    setSession(null);
  }, [session, restore]);

  const apply = useCallback(async (recipe: TemplateAdjustRecipe) => {
    if (!session) return;
    if (isNoopRecipe(recipe)) return cancel(); // nothing to keep → back to the source, no new master
    closing.current = true;
    await run(session, recipe);
    const done = applied.current;
    if (done.key === key(recipe) && done.bytes) linkMaster(session.docId, registerMaster(adjustedName(session), done.bytes));
    setSession(null);
  }, [session, run, cancel, registerMaster, linkMaster, adjustedName]);

  return { session, inputs, setInputs, busy, start, preview, apply, cancel };
}
