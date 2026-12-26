/**
 * ime.ts — 日本語などの変換（IME）中のキーかどうか。Enter で送る入力欄は、送る前にこれで弾く。
 *
 * isComposing だけでは足りない: WebKit（macOS 版アプリの WKWebView・Safari）は変換を確定する Enter の keydown を
 * compositionend の後に出し、isComposing は false になる（WebKit bug 165004）。その Enter も keyCode は 229 のまま。
 */
export function isImeKey(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229;
}
