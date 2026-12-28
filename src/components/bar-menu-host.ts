/**
 * bar-menu-host.ts — どこに描いているかを BarMenu の部品（区画・項目）に伝える（#843）。
 * 既定（null）はメニューの中。ダイアログの中では `close` を渡す: 同じ中身（MasterMenu）を普通のボタンで描き、押したら
 * ダイアログを閉じる（メニューの項目と同じ振る舞い）。中身を 2 か所に書かないための仕組み（R8）。
 */
import { createContext } from "react";

export const BarMenuHost = createContext<{ close: () => void } | null>(null);
