/**
 * layout-label.ts — what the screens call a layout. The bundled templates name theirs by a scheme for programs
 * ("Column.2Body.Equal"); people read 「2 列」. A layout of any other template keeps the name its maker gave it, and so does
 * the name written in the Markdown (`<!-- slide: … -->`): where the label is shown, the real name is in the tooltip.
 */
import { useTranslation } from "react-i18next";

export function useLayoutLabel(): (name: string) => string {
  const { t, i18n } = useTranslation();
  // "." and ":" separate keys in i18next, so the dictionary has "_" for "." and a name with ":" is never in it.
  return (name) => {
    const key = `layoutName.${name.replaceAll(".", "_")}`;
    return !name.includes(":") && i18n.exists(key) ? t(key as "layoutName.Title_1Title_Single") : name;
  };
}
