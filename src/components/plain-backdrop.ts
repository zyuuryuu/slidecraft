/**
 * plain-backdrop.ts — #978: つなぐ窓の背景をぼかさずに出す環境か。OS の「透明度を下げる」設定、Linux の WebView（WSLg を含む。
 * ぼかしを CPU で描くことがある）、GPU を使わない描画（SwiftShader など）で true。ぼかさないときは背景を濃くして読めるようにする。
 */
const SOFTWARE_GL = /swiftshader|llvmpipe|softpipe|basic render/i;

export function isPlainBackdrop(e: { reducedTransparency: boolean; linuxWebview: boolean; renderer: string }): boolean {
  return e.reducedTransparency || e.linuxWebview || SOFTWARE_GL.test(e.renderer);
}

function glRenderer(): string {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    const name = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return name;
  } catch {
    return "";
  }
}

let renderer: string | undefined;

export function plainBackdrop(inTauri: boolean): boolean {
  if (renderer === undefined) renderer = glRenderer();
  return isPlainBackdrop({
    reducedTransparency: window.matchMedia?.("(prefers-reduced-transparency: reduce)").matches ?? false,
    linuxWebview: inTauri && /Linux/.test(navigator.userAgent),
    renderer,
  });
}
