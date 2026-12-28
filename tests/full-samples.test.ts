/**
 * full-samples.test.ts — samples/full/ の「満杯原稿」（同梱テンプレごとに、文章を入る上限まで詰めた手動テスト用の原稿）を守る。
 *
 * 満杯原稿は「ちょうど上限」であることに意味がある。テンプレの枠や描画が変わって上限がずれたら、ここで気づく。
 *  (1) 同梱テンプレの全部に 1 本ずつある。
 *  (2) そのテンプレで開いたとき、溢れ・消失の warn が出ない（＝入れすぎていない）。
 *  (3) いちばん詰まった本文が、実際に入る枠の行数の 8 割以上を使う（診断の見積もり）（＝スカスカになっていない）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import * as S from "../src/mcp/session";
import { bodyTextFit } from "../src/engine/text-fit";
import { slideBindingPlan } from "../src/engine/group-binding";
import { arrangedLayout } from "../src/engine/body-arrange-layout";
import { autoSelectLayout } from "../src/engine/template-loader";
import { visualOccupancy } from "../src/engine/visual-placement";

const ROOT = resolve(__dirname, "..");
const TEMPLATES = resolve(ROOT, "public/templates/slide");
const DECKS: Record<string, { template: string; slides: number }> = {
  "full-01-tech-report.md": { template: "技術報告_スタンダード水色_TemplateOnly.pptx", slides: 15 },
  "full-02-handout.md": { template: "配布資料_公文書高密度_TemplateOnly.pptx", slides: 14 },
  "full-03-magazine.md": { template: "ビジュアルデッキ_マガジン_TemplateOnly.pptx", slides: 16 },
  "full-04-pitch.md": { template: "セールスピッチ_Pitch_TemplateOnly.pptx", slides: 12 },
  "full-05-executive.md": { template: "エグゼクティブ_Executive_TemplateOnly.pptx", slides: 11 },
  "full-06-campaign.md": { template: "マーケ_Campaign_TemplateOnly.pptx", slides: 15 },
};
/** 溢れでも消失でもない warn（文体の助言）と、既知の誤検知・未修正の不具合。直ったら行を消す。 */
const ALLOWED = new Set([
  "touten-used", // 文章を詰めた原稿なので読点は使う
  "full-01-tech-report.md:arrange-cramped", // #946 横長の図での誤警告
  "full-01-tech-report.md:figure-text-lost", // #1133 xychart の xlabel が描かれない（誤警告ではない。描けるようになったら 5 行とも消す）
  "full-02-handout.md:figure-text-lost", // #1133
  "full-03-magazine.md:figure-text-lost", // #1133
  "full-04-pitch.md:figure-text-lost", // #1133
  "full-05-executive.md:figure-text-lost", // #1133
]);

describe("samples/full の満杯原稿", () => {
  it("同梱テンプレの全部に 1 本ずつある", () => {
    expect(Object.keys(DECKS)).toEqual(readdirSync(resolve(ROOT, "samples/full")).filter((f) => f.endsWith(".md")).sort());
    expect(Object.values(DECKS).map((d) => d.template).sort()).toEqual(readdirSync(TEMPLATES).filter((f) => f.endsWith(".pptx")).sort());
  });

  for (const [file, { template, slides }] of Object.entries(DECKS)) {
    it(`${file} は溢れず、上限近くまで詰まっている`, async () => {
      const s = S.createSession(null);
      await S.newProject(s, readFileSync(resolve(TEMPLATES, template)), readFileSync(resolve(ROOT, "samples/full", file), "utf8"));
      const deck = S.getDeck(s);
      expect(deck.slides).toHaveLength(slides);

      const warns = S.getDiagnostics(s).issues.filter((i) => i.level === "warn" && !ALLOWED.has(i.id!) && !ALLOWED.has(`${file}:${i.id}`));
      expect(warns.map((i) => `${i.slideIndex + 1}: ${i.id} ${i.message}`)).toEqual([]);

      // 本文が実際に入る枠（Takeaway 付きなどで小さくなる）で測る。診断 body-box-overflow と同じ束縛・見積もり。
      const { catalog, template: loaded } = S.requireLoaded(s);
      const fill = deck.slides.flatMap((slide, i) => {
        const name = autoSelectLayout(slide, i, deck.slides.length, catalog);
        const layout = arrangedLayout(slide, loaded.layouts.find((l) => l.name === name)!);
        const occupied = visualOccupancy(slide, layout.placeholders);
        const boxes = catalog.find((e) => e.name === layout.name)!.placeholders;
        return slideBindingPlan(slide, layout).assignments
          .filter((a) => a.placeholder.role === "body" && !occupied.has(a.placeholder.idx))
          .map((a) => ({ box: boxes.find((b) => b.idx === a.placeholder.idx)!, paragraphs: a.content.content.paragraphs }))
          .filter(({ box }) => box.maxLines >= 5) // 小さい枠（ラベル・数値）は見積もりが粗いので除く
          .map(({ box, paragraphs }) => {
            const fit = bodyTextFit(paragraphs, box.style!);
            return fit.lines / fit.maxLines;
          });
      });
      expect(Math.max(...fill), `最も詰まった本文 ${Math.max(...fill).toFixed(2)}`).toBeGreaterThanOrEqual(0.8);
    });
  }
});
