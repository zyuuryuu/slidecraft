/**
 * slide-pattern-parts.ts — the pieces the page patterns (slide-patterns.ts, slide-patterns-dense.ts) are put together
 * from: number cards, findings beside a chart, the so-what line. Each returns layout-block text. Pure (R2).
 */

export interface SlidePattern {
  id: string;
  label: string;
  /** The question the page answers — what the AI chooses by. */
  when: string;
  /** What to keep and what may change when filling it in. */
  tips: string;
  markdown: string;
}

export const fence = (lang: string, body: string): string => `\`\`\`${lang}\n${body}\n\`\`\``;

export const PANEL = "background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px";

/** One number card: label, value, and what it is compared with. */
export const card = (label: string, value: string, note: string): string =>
  `<div style="flex:1; ${PANEL}; padding:12px 20px"><p>${label}</p><h2>${value}</h2><p>${note}</p></div>`;

/** One reason: the number that proves it on the left, the claim and its detail on the right. */
export const reason = (value: string, claim: string, detail: string): string =>
  `<div style="flex:1; display:flex; gap:12px"><div style="width:210px; background:var(--accent1); border-radius:10px; padding:12px; display:flex; flex-direction:column; justify-content:center"><h2 style="text-align:center; color:var(--bg1)">${value}</h2></div><div style="flex:1; ${PANEL}; padding:12px 24px; display:flex; flex-direction:column; justify-content:center; gap:6px"><h3>${claim}</h3><p>${detail}</p></div></div>`;

/** A number card that fills a tall row: the same three lines, centred. */
export const fact = (label: string, value: string, note: string): string =>
  `<div style="flex:1; ${PANEL}; padding:16px; display:flex; flex-direction:column; justify-content:center; gap:8px"><p style="text-align:center">${label}</p><h2 style="text-align:center">${value}</h2><p style="text-align:center">${note}</p></div>`;

/** A chart with what to read from it: the chart takes the wide side, two or three findings the narrow one. */
export const chartWithFindings = (yaml: string, findings: [string, string][]): string =>
  fence("layout", `<div style="flex:1; display:flex; gap:24px">
<diagram style="flex:1">
${yaml}
</diagram>
<div style="width:320px; ${PANEL}; padding:16px 20px; display:flex; flex-direction:column; justify-content:center; gap:18px">
${findings.map(([head, detail]) => `<div><h3>${head}</h3><p>${detail}</p></div>`).join("\n")}
</div>
</div>`);

/** A chart under its own heading, for two charts side by side. */
export const titledChart = (flex: number, title: string, yaml: string): string =>
  `<div style="flex:${flex}; display:flex; flex-direction:column; gap:4px">
<p><strong>${title}</strong></p>
<diagram>
${yaml}
</diagram>
</div>`;

/** The so-what: what follows from the page, in one line under everything else. */
export const soWhat = (text: string): string => `<div style="${PANEL}; padding:8px 20px"><p><strong>${text}</strong></p></div>`;
