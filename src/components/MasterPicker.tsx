/**
 * MasterPicker.tsx — the 🎨 pull-down in the Draft header: shows the current template and opens MasterMenu with
 * select + import / Re-make / delete only (the adjust panel, the augment banner and the creator dialog render behind
 * the Draft modal). In the main view the same MasterMenu, with every operation, is in TemplateDialog (#843).
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { MasterEntry } from "./useMasterRegistry";
import { MasterMenu } from "./MasterMenu";
import BarTip from "./BarTip";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { BarMenuContent } from "./BarMenu";
import { BAR_HOVER } from "./bar-button";

interface MasterPickerProps {
  masters: MasterEntry[];
  activeId: string;
  onSelect: (id: string) => void;
  /** Import a new master (.pptx) FAITHFULLY — keep its own layouts/placeholders. Omit → SELECT only. */
  onImport?: () => void;
  /** Re-make (ADR-0027): import a .pptx keeping the source's DESIGN (decorations/layouts) and normalising
   *  only the fonts. Omit → SELECT only. */
  onRemake?: () => void;
  /** Delete an imported master (built-ins are never deletable). Omit → no delete affordance. */
  onRemove?: (id: string) => void;
}

export default function MasterPicker({ masters, activeId, onSelect, onImport, onRemake, onRemove }: MasterPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const active = masters.find((m) => m.id === activeId);
  const name = active ? active.name : t("masterPicker.selectMaster");

  return (
    // #724: the shadcn DropdownMenu (Base UI) — Portal, arrow keys, Esc / outside click, an item closes the menu itself.
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <BarTip label={t("masterPicker.buttonTitle")} shrink>
      <DropdownMenuTrigger
        render={
          <Button
            variant="secondary"
            // #692: `shrink` (not the Button's shrink-0) + min-w-0 let the name truncate on a narrow window.
            className={`px-3 font-normal ${BAR_HOVER} shrink min-w-0 max-w-[380px] justify-start`}
          />
        }
        aria-expanded={open}
        // #741: the prefix can be hidden on a narrow window → the accessible name comes from here (also drops the 🎨 / ▾ glyphs).
        aria-label={t("masterPicker.buttonLabel", { name })}
      >
        <span className="shrink-0">🎨</span>
        {/* #692: say what the button is before the name; the NAME truncates first (#713). Below 860px the prefix is dropped. */}
        <span className="min-w-0 truncate shrink-[0.01] max-[860px]:hidden">{t("masterPicker.buttonPrefix")}</span>
        <span className="min-w-0 truncate shrink-[1000]">{name}</span>
        <span className="shrink-0 text-muted text-xs">▾</span>
      </DropdownMenuTrigger>
      </BarTip>
      {/* Opens below the trigger, right-aligned (as before). */}
      <BarMenuContent align="end" className="w-auto min-w-[300px] max-w-[360px]">
        <MasterMenu
          masters={masters}
          activeId={activeId}
          onSelect={onSelect}
          onImport={onImport}
          onRemake={onRemake}
          onRemove={onRemove}
        />
      </BarMenuContent>
    </DropdownMenu>
  );
}
