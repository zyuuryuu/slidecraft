/**
 * host-changes.ts — ADR-0042 D4: AI の変更を一覧にし、1 件（または 1 まとまり）ずつ戻す。PURE Node（transport・DOM
 * なし）— host.ts が確定のたびに record し（onMutated）、change-tools.ts が GUI に見せる。設計の詳細と、捨てた案は
 * docs/design/ai-change-list.md。
 *
 * 「同じスライド」はスライドの参照で追う（構造の操作は生き残ったスライドの参照を保ち、commitMutation の
 * reshareSlides が中身の同じスライドに前の参照を戻す）。1 件だけ戻すときは、今の deck の上でそのスライドだけを
 * 変更前に戻す（ホストの undo の時間軸は巻き戻さない＝後の変更は残る）。戻した結果は通常の確定として履歴に積むので、
 * 戻したこと自体も undo できる。そのスライドが後から変えられていれば、黙って上書きせず changed-later で断る。
 */
import { randomUUID } from "crypto";
import type { DeckIR, SlideIR } from "../engine/slide-schema";
import { slideTitle } from "../engine/md-serializer";
import type { Actor } from "./host-connections";

export type ChangeKind = "edit" | "insert" | "delete" | "move" | "replace";
export type ChangeStatus = "applied" | "reverted" | "changed-later";
export type RevertFail = { ok: false; reason: "change-not-found" | "already-reverted" | "changed-later" | "last-slide" };
export type RevertResult = { ok: true; deck: DeckIR; changeIds: string[] } | RevertFail;

interface ChangeRecord {
  changeId: string;
  batchId: string;
  docId: string;
  tool: string;
  kind: ChangeKind;
  at: number;
  before: DeckIR;
  after: DeckIR;
  /** edit: 変更前後の組。insert: 足した 1 枚（after 側）。delete: 消した 1 枚（before 側）。move: 動かした 1 枚。 */
  pairs: Array<{ before?: SlideIR; after?: SlideIR }>;
  /** #1011: どの AI アプリ（のどの会話）が変えたか。分からなければ無い。 */
  by?: Actor;
  /** move と replace は今の deck から戻ったかを判定できないので、戻したときに立てる。 */
  reverted: boolean;
}

/** 一覧の 1 行。slides の index は今の deck での位置（無ければ null）。title は今のタイトル（無ければ変更時のもの）。 */
export interface ChangeView {
  changeId: string;
  batchId: string;
  tool: string;
  kind: ChangeKind;
  at: string;
  slides: Array<{ index: number | null; title: string }>;
  status: ChangeStatus;
  canRevert: boolean;
  /** #1011: 変えた AI アプリの名前と、同じアプリの会話を見分ける番号。接続の内部の id は出さない。 */
  by?: ActorView;
}

export type ActorView = Pick<Actor, "name" | "seq">;
/** #1011: その文書に最後に触れた AI。mark は触れるたびに変わる印（GUI が「見ていない間に変わった」を判定する）。 */
export interface LastAi {
  by?: ActorView;
  mark: string;
}
const viewOf = (a: Actor | undefined): { by?: ActorView } => (a ? { by: { name: a.name, seq: a.seq } } : {});

const BATCH_GAP_MS = 120_000; // 「AI の 1 回の作業」＝人の変更をはさまず、2 分以内に続いた、同じ AI の変更
const MAX_PER_DOC = 200;
const titleOf = (s: SlideIR | undefined): string => (s ? slideTitle(s) ?? "" : "");
const STRUCT: Record<string, ChangeKind> = { insert_slide: "insert", duplicate_slide: "insert", delete_slide: "delete", move_slide: "move" };

function classify(tool: string, before: DeckIR, after: DeckIR, changed: number[] | undefined): Pick<ChangeRecord, "kind" | "pairs"> {
  const kind = STRUCT[tool];
  const inBefore = new Set(before.slides);
  const inAfter = new Set(after.slides);
  if (kind === "insert" && changed?.length === 1 && after.slides[changed[0]] && !inBefore.has(after.slides[changed[0]])) {
    return { kind, pairs: [{ after: after.slides[changed[0]] }] };
  }
  if (kind === "delete") {
    const gone = before.slides.filter((s) => !inAfter.has(s));
    if (gone.length === 1 && after.slides.length === before.slides.length - 1) return { kind, pairs: [{ before: gone[0] }] };
  }
  if (kind === "move" && changed?.length === 1 && inBefore.has(after.slides[changed[0]])) {
    return { kind, pairs: [{ before: after.slides[changed[0]], after: after.slides[changed[0]] }] };
  }
  if (!kind && changed && changed.length > 0 && before.slides.length === after.slides.length) {
    const pairs = changed.map((i) => ({ before: before.slides[i], after: after.slides[i] }));
    if (pairs.every((p) => p.before && p.after && !inBefore.has(p.after))) return { kind: "edit", pairs };
  }
  return { kind: "replace", pairs: [] };
}

/** 消えたスライドを戻す位置: 変更前の deck で前にあった、今も残っている一番近いスライドの後ろ。無ければ後ろの一番近いものの前。 */
function anchorIndex(slide: SlideIR, before: DeckIR, current: readonly SlideIR[]): number {
  const from = before.slides.indexOf(slide);
  for (let k = from - 1; k >= 0; k--) {
    const at = current.indexOf(before.slides[k]);
    if (at >= 0) return at + 1;
  }
  for (let k = from + 1; k < before.slides.length; k++) {
    const at = current.indexOf(before.slides[k]);
    if (at >= 0) return at;
  }
  return 0;
}

function isApplied(r: ChangeRecord, cur: readonly SlideIR[]): boolean {
  switch (r.kind) {
    case "edit":
      return r.pairs.every((p) => cur.includes(p.after as SlideIR));
    case "insert":
      return cur.includes(r.pairs[0].after as SlideIR);
    case "delete":
      return !cur.includes(r.pairs[0].before as SlideIR);
    default:
      return !r.reverted;
  }
}

function isReverted(r: ChangeRecord, cur: readonly SlideIR[]): boolean {
  switch (r.kind) {
    case "edit":
      return r.pairs.every((p) => cur.includes(p.before as SlideIR));
    case "insert":
    case "delete":
      return r.reverted && !isApplied(r, cur);
    default:
      return r.reverted;
  }
}

/** 今の deck の上で、その変更だけを戻した deck。戻せないときは理由。 */
function revertOne(r: ChangeRecord, deck: DeckIR): { ok: true; deck: DeckIR } | RevertFail {
  const cur = deck.slides;
  if (!isApplied(r, cur)) return { ok: false, reason: isReverted(r, cur) ? "already-reverted" : "changed-later" };
  const slides = [...cur];
  switch (r.kind) {
    case "edit":
      for (const p of r.pairs) slides[slides.indexOf(p.after as SlideIR)] = p.before as SlideIR;
      break;
    case "insert":
      if (slides.length <= 1) return { ok: false, reason: "last-slide" };
      slides.splice(slides.indexOf(r.pairs[0].after as SlideIR), 1);
      break;
    case "delete": {
      const s = r.pairs[0].before as SlideIR;
      slides.splice(anchorIndex(s, r.before, slides), 0, s);
      break;
    }
    case "move": {
      const s = r.pairs[0].before as SlideIR;
      const at = slides.indexOf(s);
      if (at < 0) return { ok: false, reason: "changed-later" };
      slides.splice(at, 1);
      slides.splice(anchorIndex(s, r.before, slides), 0, s);
      break;
    }
    case "replace":
      if (deck !== r.after && !(cur.length === r.after.slides.length && cur.every((s, i) => s === r.after.slides[i]))) return { ok: false, reason: "changed-later" };
      return { ok: true, deck: r.before };
  }
  return { ok: true, deck: { ...deck, slides } };
}

export class ChangeLog {
  private byDoc = new Map<string, ChangeRecord[]>();
  /** 文書ごとの、最後に人（GUI）が変更した時刻。まとまりの区切りに使う。 */
  private lastHuman = new Map<string, number>();
  private last = new Map<string, LastAi>();

  /** 確定した変更を 1 件記録する（host.ts の onMutated）。人の変更は一覧に出さず、まとまりの区切りとしてだけ覚える。 */
  record(docId: string, origin: "ai" | "gui", tool: string, before: DeckIR | null, after: DeckIR | null, changed: number[] | undefined, now: number = Date.now(), by?: Actor): ChangeRecord {
    const list = this.byDoc.get(docId) ?? [];
    if (origin === "gui") this.lastHuman.set(docId, now);
    // 2 つの AI が同じ文書を交互に変えても、まとまりは AI ごと（「この作業をまとめて戻す」が別の AI の分を巻き込まない・#1011）。
    const prev = list.findLast((r) => r.by?.id === by?.id);
    const human = this.lastHuman.get(docId) ?? -Infinity;
    const sameBatch = origin === "ai" && prev && now - prev.at < BATCH_GAP_MS && human <= prev.at;
    const b = before ?? { slides: [] };
    const a = after ?? { slides: [] };
    const rec: ChangeRecord = { changeId: randomUUID(), batchId: sameBatch ? prev.batchId : randomUUID(), docId, tool, at: now, before: b, after: a, by, reverted: false, ...classify(tool, b, a, changed) };
    if (origin === "ai") {
      list.push(rec);
      if (list.length > MAX_PER_DOC) list.splice(0, list.length - MAX_PER_DOC);
      this.byDoc.set(docId, list);
      this.last.set(docId, { ...viewOf(by), mark: rec.changeId });
    }
    return rec;
  }

  /** AI が文書を作った（変更の一覧には出ないが、タブに「どの AI の資料か」を出す）。 */
  opened(docId: string, by: Actor | undefined): void {
    this.last.set(docId, { ...viewOf(by), mark: "opened" });
  }

  lastAi(docId: string): LastAi | undefined {
    return this.last.get(docId);
  }

  list(docId: string, current: DeckIR | null): ChangeView[] {
    const cur = current?.slides ?? [];
    return (this.byDoc.get(docId) ?? []).map((r) => {
      const status: ChangeStatus = isApplied(r, cur) ? "applied" : isReverted(r, cur) ? "reverted" : "changed-later";
      // The slide to point at: the one now in the deck (after a revert that is the "before" slide), else the changed one.
      const shown = r.kind === "replace" ? [] : (r.pairs.map((p) => (p.after && cur.includes(p.after) ? p.after : p.before && cur.includes(p.before) ? p.before : p.after ?? p.before)) as SlideIR[]);
      const slides = shown.map((s) => {
        const at = cur.indexOf(s);
        return { index: at >= 0 ? at : null, title: titleOf(s) };
      });
      const canRevert = status === "applied" && current !== null && revertOne(r, current).ok;
      return { changeId: r.changeId, batchId: r.batchId, tool: r.tool, kind: r.kind, at: new Date(r.at).toISOString(), slides, status, canRevert, ...viewOf(r.by) };
    });
  }

  /** 変更前後のスライド（差分を見せる用）。edit と、insert/delete/move の 1 枚。replace は deck 全体。 */
  detail(changeId: string): { record: Pick<ChangeRecord, "docId" | "kind" | "tool">; before: DeckIR; after: DeckIR; pairs: Array<{ before?: SlideIR; after?: SlideIR }> } | undefined {
    const r = this.find(changeId);
    return r ? { record: { docId: r.docId, kind: r.kind, tool: r.tool }, before: r.before, after: r.after, pairs: r.pairs } : undefined;
  }

  docOf(changeId: string): string | undefined {
    return this.find(changeId)?.docId;
  }

  docOfBatch(batchId: string): string | undefined {
    for (const [docId, list] of this.byDoc) if (list.some((r) => r.batchId === batchId)) return docId;
    return undefined;
  }

  revert(changeId: string, current: DeckIR): RevertResult {
    const r = this.find(changeId);
    if (!r) return { ok: false, reason: "change-not-found" };
    const res = revertOne(r, current);
    if (!res.ok) return res;
    r.reverted = true;
    return { ok: true, deck: res.deck, changeIds: [r.changeId] };
  }

  /** まとまりを新しい順に全部戻す。戻し済みのものは飛ばす。1 つでも戻せなければ何も変えない（原子的）。 */
  revertBatch(batchId: string, current: DeckIR): RevertResult {
    const docId = this.docOfBatch(batchId);
    if (!docId) return { ok: false, reason: "change-not-found" };
    const recs = (this.byDoc.get(docId) ?? []).filter((r) => r.batchId === batchId).reverse();
    let deck = current;
    const done: ChangeRecord[] = [];
    for (const r of recs) {
      if (!isApplied(r, deck.slides) && isReverted(r, deck.slides)) continue;
      const res = revertOne(r, deck);
      if (!res.ok) return res;
      deck = res.deck;
      done.push(r);
    }
    if (done.length === 0) return { ok: false, reason: "already-reverted" };
    for (const r of done) r.reverted = true;
    return { ok: true, deck, changeIds: done.map((r) => r.changeId) };
  }

  dropDoc(docId: string): void {
    this.byDoc.delete(docId);
    this.lastHuman.delete(docId);
    this.last.delete(docId);
  }

  private find(changeId: string): ChangeRecord | undefined {
    for (const list of this.byDoc.values()) {
      const r = list.find((x) => x.changeId === changeId);
      if (r) return r;
    }
    return undefined;
  }
}
