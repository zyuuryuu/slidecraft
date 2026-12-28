/**
 * slide-media.ts — 1 枚のスライドの画像を PPTX の ZIP に書く（placeholder-filler から分離・R1）。
 *
 * PowerPoint は `<a:blip r:embed>` に SVG を置くと画像を表示できない。PNG を r:embed に置き、SVG は拡張 `asvg:svgBlip`
 * （[MS-ODRAWXML] CT_SVGBlip。PowerPoint が自分で書く形）で並べる。LibreOffice とプレビューは SVG をそのまま描くので、
 * 見た目の確認では気づけない。WebP は古い PowerPoint が読めないため、変換できる環境では PNG にする。
 *
 * 変換（toPng）は画面側が渡す（R2）。無い環境（MCP）では SVG に透明な PNG を添える: SVG を読める PowerPoint
 * （Microsoft 365・2019 以降）では絵が出て、読めないアプリでは空白になる。WebP はそのまま入れる。
 *
 * Pure logic (R2): no DOM / Tauri.
 */
import type JSZip from "jszip";
import { dataUriToImage, type SlideMedia } from "./slide-figure-ooxml";

/** 画像のデータ URI → PNG。描けない画像なら例外。 */
export type ImageToPng = (src: string) => Promise<Uint8Array>;

const BLANK_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const SVG_EXT_URI = "{96DAC541-7B7A-43D3-8B79-37D633B846F1}";
const svgRId = (rId: string) => `${rId}Svg`;

const withSvgBlip = (xml: string, rId: string) => xml.replace(`<a:blip r:embed="${rId}"/>`,
  `<a:blip r:embed="${rId}"><a:extLst><a:ext uri="${SVG_EXT_URI}">`
  + `<asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${svgRId(rId)}"/></a:ext></a:extLst></a:blip>`);

export interface WrittenMedia {
  slideXml: string;
  rels: { rId: string; target: string }[];
  /** 拡張子 → ContentType（[Content_Types] の Default）。 */
  types: Map<string, string>;
  /** PNG を作れず透明な PNG を添えた SVG がある（SVG を読めないアプリでは空白＝呼び出し側が知らせる）。 */
  svgWithoutPng: boolean;
}

/** 画像を書き込み、必要なら slideXml の blip に SVG の参照を足す。`mermaidPng` が無ければ Mermaid の絵は書かない。 */
export async function writeSlideMedia(
  zip: JSZip, slideNum: number, slideXml: string, media: readonly SlideMedia[],
  mermaidPng: ((svg: string) => Promise<Uint8Array>) | undefined, toPng: ImageToPng | undefined,
): Promise<WrittenMedia> {
  const out: WrittenMedia = { slideXml, rels: [], types: new Map(), svgWithoutPng: false };
  const put = (rId: string, name: string, ext: string, mime: string, bytes: Uint8Array) => {
    zip.file(`ppt/media/${name}.${ext}`, bytes);
    out.types.set(ext, mime);
    out.rels.push({ rId, target: `../media/${name}.${ext}` });
  };
  for (const m of media) {
    if (m.source.kind === "mermaid") {
      if (mermaidPng) put(m.rId, `mermaid${slideNum}${m.suffix}`, "png", "image/png", await mermaidPng(m.source.svg));
      continue;
    }
    const name = `image${slideNum}${m.suffix}`;
    const { src } = m.source;
    const img = dataUriToImage(src)!; // planSlideFigures only plans decodable images
    const png = (img.ext === "svg" || img.ext === "webp") && toPng ? await toPng(src).catch(() => undefined) : undefined;
    if (img.ext === "svg") {
      put(m.rId, name, "png", "image/png", png ?? dataUriToImage(BLANK_PNG)!.bytes);
      if (!png) out.svgWithoutPng = true;
      put(svgRId(m.rId), name, "svg", img.mime, img.bytes);
      out.slideXml = withSvgBlip(out.slideXml, m.rId);
    } else if (png) put(m.rId, name, "png", "image/png", png);
    else put(m.rId, name, img.ext, img.mime, img.bytes);
  }
  return out;
}
