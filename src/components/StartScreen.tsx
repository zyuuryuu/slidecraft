/**
 * StartScreen.tsx — #980: スライドが 1 枚も無い間、空の 3 枠の代わりに出す始め方 3 つ。主ボタンは「AI と作る」。
 * 初回の案内（#259 のダイアログ）はこの画面に 1 つにまとめた: サンプルとドキュメントの入口もここにある。
 */
import { useTranslation } from "react-i18next";

export default function StartScreen({ notice, onWithAi, onPaste, onOpenFile, onSample, onDocs }: {
  /** Why the file just opened did not open: there is no preview here to say it. */
  notice?: string | null;
  onWithAi: () => void;
  onPaste: () => void;
  onOpenFile: () => void;
  onSample: () => void;
  onDocs: () => void;
}) {
  const { t } = useTranslation();
  const ways = [
    { key: "withAi", run: onWithAi, main: true },
    { key: "paste", run: onPaste, main: false },
    { key: "open", run: onOpenFile, main: false },
  ] as const;
  return (
    <div data-testid="start-screen" className="flex-1 min-h-0 overflow-auto bg-canvas flex">
      <div className="m-auto w-full max-w-[420px] px-6 py-8">
        {notice && <p role="alert" className="mb-4 px-3 py-2 rounded-lg border border-edge bg-surface text-sm text-fg whitespace-pre-wrap">{notice}</p>}
        <h2 className="text-lg font-semibold text-fg">{t("startScreen.title")}</h2>
        <div className="mt-4 flex flex-col gap-2">
          {ways.map((w) => (
            <button
              key={w.key} onClick={w.run} data-start={w.key}
              className={`px-4 py-3 rounded-lg text-left ${w.main ? "bg-accent hover:bg-accent-hi text-on-accent" : "bg-surface hover:bg-edge text-fg"}`}
            >
              <span className="block text-sm font-medium">{t(`startScreen.${w.key}`)}</span>
              <span className={`block mt-0.5 text-xs ${w.main ? "" : "text-muted"}`}>{t(`startScreen.${w.key}Hint`)}</span>
            </button>
          ))}
        </div>
        <div className="mt-4 flex gap-5 text-xs">
          <button onClick={onSample} className="text-accent-soft hover:text-fg">{t("startScreen.sample")}</button>
          <button onClick={onDocs} className="text-accent-soft hover:text-fg">{t("startScreen.docs")}</button>
        </div>
      </div>
    </div>
  );
}
