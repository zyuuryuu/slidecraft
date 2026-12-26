/** ItemBody.tsx — the "内容" input of one item: its body paragraphs, as bullets without marks or as written. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { readGroupItem, writeGroupItem, type BodyMode } from "../../engine/group-form";
import type { Paragraph, SlideIR } from "../../engine/slide-schema";
import FieldTextarea from "./FieldTextarea";

interface Props {
  kind: SlideIR["groupKind"];
  paragraphs: Paragraph[];
  onParagraphs: (paragraphs: Paragraph[]) => void;
  /** Over the input. */
  caption: string;
  /** The input's own name. */
  label: string;
  rows: number;
  /** How a body with nothing in it yet is written. */
  emptyMode: BodyMode;
}

export default function ItemBody({ kind, paragraphs, onParagraphs, caption, label, rows, emptyMode }: Props) {
  const { t } = useTranslation();
  const item = readGroupItem(kind, paragraphs);
  // Emptying a body while retyping it must not turn text into bullets or back.
  const [lastMode, setLastMode] = useState<BodyMode | undefined>(item?.mode);
  const mode = item?.mode ?? lastMode ?? emptyMode;
  return (
    <div>
      <div className="text-[11px] text-muted mb-0.5">{mode === "bullets" ? t("slideForm.group.perLine", { label: caption }) : caption}</div>
      <FieldTextarea
        text={item?.body ?? ""}
        onText={(text) => { setLastMode(mode); onParagraphs(writeGroupItem(kind, paragraphs, "body", text, mode)); }}
        bullets={mode === "bullets"}
        rows={rows}
        label={label}
      />
    </div>
  );
}
