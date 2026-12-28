/**
 * useTemplateApply.ts — puts a template on a document, through the acceptance gate (apply-template.ts). Split out of
 * useDeckController (R1).
 *
 * Reading a template takes time, and the user may open or switch to another document meanwhile. So every way in here
 * writes to the document it was STARTED for (by id), never to "whichever is in front when it ends" (#1085).
 */
import { useCallback, useMemo } from "react";
import {
  applyTemplateBytes, applyTemplateBytesWithRepair, applyTemplateBytesAsFaithfulRemake, applyTemplateBytesAsAugmented,
  applyTemplateBytesAsAdjusted, type TemplateSetters,
} from "./apply-template";
import type { DocState, TemplateState } from "./useDocumentStore";
import type { MasterEntry } from "./useMasterRegistry";
import type { AugmentOptions } from "../engine/layout-augment-plan";
import type { TemplateAdjustRecipe } from "../engine/template-adjust";
import type { RepairPlan } from "../engine/template-repair";
import { stripTemplateExt } from "../shared/template-file";

type Bytes = ArrayBuffer | Uint8Array;

interface Deps {
  activeId: string;
  patchDoc: (id: string, patch: Partial<DocState>) => void;
  fillTemplate: (id: string, patch: Partial<TemplateState> & { parseError?: string | null }) => void;
}

export function useTemplateApply({ activeId, patchDoc, fillTemplate }: Deps) {
  const settersFor = useCallback((id: string): TemplateSetters => ({
    // A new template is not (yet) an entry of the list → linkMaster says so once it is.
    setTemplateData: (templateData) => patchDoc(id, { templateData, masterId: undefined }),
    setTemplateName: (templateName) => patchDoc(id, { templateName }),
    setParseError: (parseError) => patchDoc(id, { parseError }),
  }), [patchDoc]);
  const setters = useMemo(() => settersFor(activeId), [settersFor, activeId]);

  const applyMasterBytes = useCallback((buf: Bytes, name: string) => applyTemplateBytes(buf, name, setters), [setters]);
  // 修復オファーつき（テーマ2 スライス1）: rejected でも修復可能なら confirm に諮り「整形して取り込む」。
  // インポート経路（新しいテンプレートを取り込む時）だけが使う — レジストリ選択済みマスターは従来ゲートのまま。
  const applyMasterBytesWithRepair = useCallback(
    (buf: Bytes, name: string, confirm: (plan: RepairPlan) => Promise<boolean>) => applyTemplateBytesWithRepair(buf, name, setters, confirm),
    [setters],
  );
  // Re-make（第2の取り込み口・ADR-0027）: 元の見た目（装飾・配置・背景）を残し、フォントだけ整える。
  const applyMasterBytesAsRemake = useCallback((buf: Bytes, name: string) => applyTemplateBytesAsFaithfulRemake(buf, name, setters), [setters]);
  // #568「テンプレを強化」: 無い構造（N 列・比較・カード・KPI）を合成した派生 bytes を、検査ゲートを通して適用する。
  const applyMasterBytesAsAugmented = useCallback(
    (buf: Bytes, name: string, opts?: AugmentOptions) => applyTemplateBytesAsAugmented(buf, name, setters, opts),
    [setters],
  );
  // テンプレ調整（#570 段 2）: 元テンプレ bytes ＋レシピ → 派生。調整中にタブを替えても、調整を始めた資料に掛ける。
  const applyMasterBytesAsAdjusted = useCallback(
    (docId: string, buf: Bytes, recipe: TemplateAdjustRecipe, name: string) => applyTemplateBytesAsAdjusted(buf, recipe, name, settersFor(docId)),
    [settersFor],
  );
  /** The template on this document is this entry of the list (its ✓); the name follows the entry ("… (2)"). */
  const linkMaster = useCallback(
    (docId: string, entry: MasterEntry) => patchDoc(docId, { masterId: entry.id, templateName: stripTemplateExt(entry.name) }),
    [patchDoc],
  );
  /** Startup (#117): only for a document that still has no template when the default one is ready (#1085). */
  const applyDefaultMaster = useCallback(async (buf: Bytes, master: MasterEntry) => {
    const got: Parameters<typeof fillTemplate>[1] = {};
    const r = await applyTemplateBytes(buf, master.name, {
      setTemplateData: (t) => { got.templateData = t; got.masterId = master.id; },
      setTemplateName: (n) => { got.templateName = n; },
      setParseError: (e) => { got.parseError = e; },
    });
    fillTemplate(activeId, got);
    return r;
  }, [activeId, fillTemplate]);

  return { applyMasterBytes, applyMasterBytesWithRepair, applyMasterBytesAsRemake, applyMasterBytesAsAugmented, applyMasterBytesAsAdjusted, applyDefaultMaster, linkMaster };
}
