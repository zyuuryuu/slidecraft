/**
 * image-to-png.ts — an SVG / WebP picture → PNG with the browser's own renderer, for the PPTX export
 * (engine/slide-media): PowerPoint needs a PNG beside an SVG, and older versions cannot read WebP.
 */

/** A vector picture is drawn at least this wide, so it stays crisp where the PNG is what gets shown. */
const SVG_MIN_WIDTH = 1600;

export async function imageToPng(src: string): Promise<Uint8Array> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("image failed to load"));
    img.src = src;
  });
  const { naturalWidth: w, naturalHeight: h } = img;
  if (!w || !h) throw new Error("image has no size");
  const scale = src.startsWith("data:image/svg") ? Math.max(1, SVG_MIN_WIDTH / w) : 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("canvas.toBlob produced no PNG");
  return new Uint8Array(await blob.arrayBuffer());
}
