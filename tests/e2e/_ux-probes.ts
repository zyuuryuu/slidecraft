/**
 * _ux-probes.ts — what tests/e2e/ux-budget.spec.ts measures in a real browser (#649, ADR-0039): the size of the
 * things you press, the contrast of the text, and the predicted time of a task. Limits and the frozen lists are in
 * the spec; here is only how to measure.
 */
import type { Locator, Page } from "@playwright/test";

/** WCAG 2.2 2.5.8 (AA): targets of at least 24×24 CSS px. A smaller one passes when a 24 px circle on its centre
 *  touches no other target and no other small target's circle (the standard's spacing exception). A control inside a
 *  sentence passes too. Returns "label (w×h)" of what fails. */
export function smallTargets(root: Locator): Promise<{ label: string; size: string }[]> {
  return root.evaluate((el) => {
    const MIN = 24;
    const SEL = "button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=menuitem], [role=switch], [role=tab]";
    const shown = (e: Element) => (e as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true });
    // A visually hidden input is pressed through its label.
    const targets = [...el.querySelectorAll<HTMLElement>(SEL)].filter(shown).map((e) => {
      const own = e.getBoundingClientRect();
      const label = e instanceof HTMLInputElement ? e.labels?.[0] : undefined;
      const r = label && label.getBoundingClientRect().width * label.getBoundingClientRect().height > own.width * own.height ? label.getBoundingClientRect() : own;
      return { e, r, small: r.width < MIN - 0.01 || r.height < MIN - 0.01, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    }).filter((t) => t.r.width > 1 && t.r.height > 1);
    const inline = (e: HTMLElement) => getComputedStyle(e).display === "inline" && !!e.parentElement?.textContent?.replace(e.textContent ?? "", "").trim();
    const crowded = (t: (typeof targets)[number]) => targets.some((o) => {
      if (o === t || o.e.contains(t.e) || t.e.contains(o.e)) return false;
      const dx = Math.max(o.r.left - t.cx, 0, t.cx - o.r.right), dy = Math.max(o.r.top - t.cy, 0, t.cy - o.r.bottom);
      return Math.hypot(dx, dy) < MIN / 2 - 0.01 || (o.small && Math.hypot(o.cx - t.cx, o.cy - t.cy) < MIN - 0.01);
    });
    return targets.filter((t) => t.small && !inline(t.e) && crowded(t)).map((t) => ({
      label: (t.e.getAttribute("aria-label") || t.e.textContent?.trim() || t.e.title || t.e.tagName.toLowerCase()).replace(/\s+/g, " ").slice(0, 40),
      size: `${Math.round(t.r.width)}×${Math.round(t.r.height)}`,
    }));
  });
}

/** WCAG 2.2 1.4.3 (AA): text of at least 4.5:1 against what is behind it, 3:1 when large (24 px, or 18.66 px bold).
 *  Not judged: disabled controls (the standard exempts them), emoji, the slides themselves, and text over a picture. */
export function lowContrast(root: Locator): Promise<{ label: string; ratio: number }[]> {
  return root.evaluate((el) => {
    type C = [number, number, number, number];
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    // Through a pixel, because a computed colour may be in any notation (oklch, color-mix…).
    const rgba = (css: string): C => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (a: C, b: C): C => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1) as C;
    const lum = (c: C) => {
      const [r, g, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    /** The colours behind and of the text, painted from the page up; null = a picture or gradient is behind. */
    const colours = (e: HTMLElement): { bg: C; fg: C } | null => {
      const chain: HTMLElement[] = [];
      for (let n: HTMLElement | null = e; n; n = n.parentElement) chain.unshift(n);
      let bg: C = [255, 255, 255, 1];
      let alpha = 1;
      for (const n of chain) {
        const s = getComputedStyle(n);
        alpha *= Number(s.opacity);
        const c = rgba(s.backgroundColor);
        if (s.backgroundImage !== "none") return null;
        bg = over([c[0], c[1], c[2], c[3] * alpha], bg);
      }
      const f = rgba(getComputedStyle(e).color);
      return { bg, fg: over([f[0], f[1], f[2], f[3] * alpha], bg) };
    };
    // A slide drawn by SlidePreview: a box sized inline in px, 13.33 : 7.5. Its colours are the deck's, not ours.
    const slides = [...el.querySelectorAll<HTMLElement>("div[style]")].filter((d) =>
      d.style.width.endsWith("px") && d.style.height.endsWith("px") && Math.abs(parseFloat(d.style.width) / parseFloat(d.style.height) - 13.333 / 7.5) < 0.01);
    const out = new Map<string, number>();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? "").replace(/\s+/g, " ").trim();
      const e = n.parentElement!;
      if (!/[\p{L}\p{N}]/u.test(text) || e.closest("script, style, :disabled, [aria-disabled=true]")) continue;
      if (slides.some((d) => d.contains(e))) continue;
      if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const box = e.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue; // read aloud only
      const found = colours(e);
      if (!found) continue;
      const [hi, lo] = [lum(found.fg), lum(found.bg)].sort((a, b) => b - a);
      const ratio = (hi + 0.05) / (lo + 0.05);
      // Line numbers and the text of the manuscript editor are one place each, whatever is written there.
      const label = e.closest(".cm-gutters") ? "（行番号）" : e.closest(".cm-line") ? "（原稿の文字）" : /^\d+$/.test(text) ? "（番号）" : text.slice(0, 40);
      const s = getComputedStyle(e);
      const px = parseFloat(s.fontSize);
      const large = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) out.set(label, Math.min(Math.round(ratio * 100) / 100, out.get(label) ?? 99));
    }
    return [...out].map(([label, ratio]) => ({ label, ratio }));
  });
}

/** KLM (Keystroke-Level Model; Card, Moran & Newell 1980): a task's time as the sum of its operators. Seconds. */
const SECONDS = { K: 0.2, P: 1.1, H: 0.4, M: 1.35 };

/** Does a task on the real screen and adds up its operators, so the prediction follows what the screen asks for:
 *  if a step is added or a button goes away, the task has to be rewritten here and its time changes. */
export class Klm {
  private ops = "";
  private onMouse = true;
  constructor(private readonly page: Page) {}
  private home(mouse: boolean): void {
    if (this.onMouse !== mouse) this.ops += "H";
    this.onMouse = mouse;
  }
  /** Decide, move to `target` and press it. */
  async press(target: Locator): Promise<void> {
    this.home(true);
    this.ops += "MPK";
    await target.click();
  }
  /** A shortcut such as Control+v (one press per key). */
  async keys(combo: string): Promise<void> {
    this.home(false);
    this.ops += "M" + "K".repeat(combo.split("+").length);
    await this.page.keyboard.press(combo);
  }
  get operators(): string { return this.ops; }
  get seconds(): number { return Math.round([...this.ops].reduce((s, o) => s + SECONDS[o as keyof typeof SECONDS], 0) * 100) / 100; }
}
