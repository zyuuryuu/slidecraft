/**
 * useMemoDraft.ts — #862: サムネイルから書きかけの依頼メモ（1 つだけ）。
 *
 * 書いている間に AI がスライドを挿入・移動・削除しても、書き始めたスライドを指し続ける（engine/slide-remap.ts）。
 * 決められなくなったら index は null — 別のスライドに付けず、文も捨てない（別のサムネイルの 💬 で引き継げる）。
 * 書きかけは文書ごとではなく 1 つで、書き始めた文書（docId）を表示している間だけ見せる。
 */
import { useCallback, useState } from "react";
import type { DeckIR } from "../engine/slide-schema";
import { titleOf, trackSlide } from "../engine/slide-remap";

export interface MemoDraft {
  /** 開くたびに変わる。送信中に開き直した書きかけを、前の送信の完了で閉じないため。 */
  id: number;
  docId: string;
  deck: DeckIR;
  /** null＝元のスライドが見つからない。 */
  index: number | null;
  /** 元のスライドのタイトル（最後に指していた時点）。 */
  title: string;
  text: string;
}

export function useMemoDraft(docId: string | undefined, deck: DeckIR | null) {
  const [stored, setStored] = useState<MemoDraft | null>(null);

  // "Adjust state on a prop change" during render (not an effect): the box never paints under the wrong slide.
  let draft = stored;
  if (stored && deck && stored.docId === docId && stored.deck !== deck) {
    const index = stored.index === null ? null : trackSlide(stored.deck, deck, stored.index);
    draft = { ...stored, deck, index, title: index === null ? stored.title : titleOf(deck.slides[index]) };
    setStored(draft);
  }

  const open = useCallback(
    (index: number) => {
      if (!docId || !deck) return;
      setStored((prev) => ({
        id: (prev?.id ?? 0) + 1,
        docId,
        deck,
        index,
        title: titleOf(deck.slides[index]),
        text: prev?.docId === docId ? prev.text : "", // another thumbnail's 💬 carries the text over
      }));
    },
    [docId, deck],
  );
  const setText = useCallback((text: string) => setStored((prev) => prev && { ...prev, text }), []);
  /** id を渡すと、その書きかけのときだけ閉じる。 */
  const close = useCallback((id?: number) => setStored((prev) => (id !== undefined && prev?.id !== id ? prev : null)), []);

  return { draft: draft && draft.docId === docId ? draft : null, open, setText, close };
}
