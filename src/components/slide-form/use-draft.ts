/**
 * use-draft.ts — an input whose stored value is a tidied form of what was typed (trimmed, a refused text not stored
 * at all). While typing it shows the typed text, so a space at the end or a half-typed word is not taken away;
 * when the stored value changes from elsewhere (undo, the AI), it shows that.
 */
import { useState } from "react";

export function useDraft(value: string, store: (text: string) => string | null) {
  const [draft, setDraft] = useState<{ text: string; stored: string; refused: boolean } | null>(null);
  const live = draft && draft.stored === value ? draft : null;
  return {
    text: live ? live.text : value,
    /** The typed text is not in the slide. */
    refused: live?.refused ?? false,
    /** `store` returns what the slide now holds, or null when it refused the text. */
    onText: (text: string) => {
      const stored = store(text);
      setDraft({ text, stored: stored ?? value, refused: stored === null });
    },
    /** Show the stored value again. */
    reset: () => setDraft(null),
  };
}
