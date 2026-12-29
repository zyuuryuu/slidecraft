/**
 * BodyField.tsx — a body text: ONE field to write in freely. How it is written is read by typed-lines ("・", "①",
 * 全角の字下げ …). The field keeps showing the very characters that were typed; the notation they are stored in shows only
 * when the slide is opened again, or when the text changes from elsewhere (undo, the AI).
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { paragraphsToText, textToParagraphs } from "../../engine/field-text";
import { pastedTable, readTypedLines } from "../../engine/typed-lines";
import type { Paragraph } from "../../engine/slide-schema";
import type { NotationId } from "../../engine/slide-notations";
import PlaceholderField from "./PlaceholderField";
import type { FieldName } from "./placeholder-label";

interface Props {
  notation: NotationId;
  contentIdx: string;
  paragraphs: Paragraph[];
  onParagraphs: (paragraphs: Paragraph[]) => void;
  /** Cells pasted from a spreadsheet: they become a table of the slide. */
  onTable: (rows: string[][]) => void;
  name: FieldName;
  notDrawn: boolean;
  autoFocus?: boolean;
}

const readTyped = (typed: string) => textToParagraphs(readTypedLines(typed));

export default function BodyField({ paragraphs, onParagraphs, onTable, ...field }: Props) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState<string>();
  const stored = paragraphsToText(paragraphs);
  // What was typed counts only while it still says what the slide says. (A cleared body is absent from the slide.)
  const own = typed !== undefined && paragraphsToText(readTyped(typed)).trimEnd() === stored.trimEnd();
  return (
    <PlaceholderField
      {...field}
      text={own ? typed : stored}
      onText={(text) => { setTyped(text); onParagraphs(readTyped(text)); }}
      placeholder={t("slideForm.body.hint")}
      freeForm
      onPaste={(e) => {
        const rows = pastedTable(e.clipboardData.getData("text/plain"));
        if (!rows) return;
        e.preventDefault();
        onTable(rows);
      }}
    />
  );
}
