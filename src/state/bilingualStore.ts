/**
 * 双语并排阅读状态。
 *
 * 语义边界（贯穿全文件）：
 *  - 只有“组级”对应：对齐组把双方段落分组，组内任何进度都只是定位辅助，
 *    绝不呈现为句级/词级对齐；
 *  - 位置锚定在“当前组”，而不是页码/滚动像素；
 *  - 改对齐时先把受影响位置标为“待重定位”，并作废在途滚动回调；
 *    旧回调（旧 token / programmatic）不得把视图拉回旧组；
 *  - 程序滚动（由联动发起）不反触联动；只有另一栏的“主动滚动”才转主控。
 *
 * 两种呈现：
 *  - rows（等高行共同滚动）：每组一行，两侧同一容器共同滚动；
 *    短侧留白、长译撑高整行；直观但短侧有空白。
 *  - columns（两栏独排按当前组联动）：两栏各自滚动，选段/滚动时按当前组
 *    定位另一栏；紧凑但需组内定位与回授控制。
 */

import type {
  AlignDoc,
  AlignIndex,
  AlignValidation,
  BookJson,
  BookParagraph,
  BilingualPosition,
  ResolvedGroup,
} from '../types';
import {
  groupIndexOf,
  isGap,
  resolveAlignment,
  validateAlignShape,
} from '../engine/align';
import { validateBookJson } from '../engine/book';
import * as db from '../db/database';

export type BilingualSide = 'src' | 'dst';
export type BilingualMode = 'rows' | 'columns';

export interface BilingualNotice {
  id: number;
  text: string;
  kind: 'info' | 'warn';
}

/** 联动发起的一次程序滚动请求（视图据此滚动；带 token 以便识别过期回调）。 */
export interface ScrollRequest {
  side: BilingualSide;
  token: number;
  /** 目标组（任何请求都归属一个组） */
  groupIndex: number;
  /** 目标：组首（组级）或组内某段（组内定位） */
  target: { kind: 'group' } | { kind: 'para'; para: number };
}

export interface BilingualState {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  mode: BilingualMode;
  srcBook: BookJson | null;
  dstBook: BookJson | null;
  align: AlignDoc | null;
  validation: AlignValidation | null;
  index: AlignIndex | null;
  /** 当前组下标；-1 = 尚无 */
  currentGroupIndex: number;
  /** 进入当前组时主动选中的一侧与段落（组内锚点，仍是组级语义） */
  anchorSide: BilingualSide;
  anchorPara: number;
  /** 主控栏（columns 模式下由主动滚动决定） */
  leadSide: BilingualSide;
  srcFontSize: number;
  dstFontSize: number;
  lineHeight: number;
  /** 两栏宽度比例：src 占比 0..1 */
  srcWidthRatio: number;
  pendingScroll: { src: ScrollRequest | null; dst: ScrollRequest | null };
  /** 改对齐后、重定位落定前的“待重定位”状态 */
  relocating: boolean;
  alignGeneration: number;
  notices: BilingualNotice[];
  /** 每次改变当前组递增：视图据此重新触发高亮动画 */
  highlightSeq: number;
  /** 当前组整体进度（组级，仅辅助） */
  progress: number;
}

const DEMO_ALIGN_ID = 'demo-bilingual';

export class BilingualStore {
  private listeners = new Set<() => void>();
  private noticeSeq = 0;
  private scrollToken = 0;
  private alignGeneration = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** 原文/译文段落号 → 段落下标 */
  private srcPos = new Map<number, number>();
  private dstPos = new Map<number, number>();

  state: BilingualState = {
    status: 'loading',
    error: null,
    mode: 'rows',
    srcBook: null,
    dstBook: null,
    align: null,
    validation: null,
    index: null,
    currentGroupIndex: -1,
    anchorSide: 'src',
    anchorPara: 0,
    leadSide: 'src',
    srcFontSize: 18,
    dstFontSize: 17,
    lineHeight: 1.75,
    srcWidthRatio: 0.5,
    pendingScroll: { src: null, dst: null },
    relocating: false,
    alignGeneration: 0,
    notices: [],
    highlightSeq: 0,
    progress: 0,
  };

  // ---------------------------------------------------------- React 集成

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): BilingualState => this.state;

  private commit() {
    this.state = { ...this.state };
    this.listeners.forEach((fn) => fn());
  }

  // ---------------------------------------------------------- 初始化

  async init(): Promise<void> {
    try {
      let align = await db.getAlignment(DEMO_ALIGN_ID);
      if (!align) {
        const [srcRaw, dstRaw, alignRaw] = await Promise.all([
          fetchJson('/books/bilingual-src.json'),
          fetchJson('/books/bilingual-dst.json'),
          fetchJson('/books/bilingual-align.json'),
        ]);
        const src = validateBookJson(srcRaw);
        const dst = validateBookJson(dstRaw);
        const doc = validateAlignShape(alignRaw);
        await db.saveBook(src);
        await db.saveBook(dst);
        await db.saveAlignment(doc);
        align = doc;
      }
      const srcBook = await db.getBook(align.srcBookId);
      const dstBook = await db.getBook(align.dstBookId);
      if (!srcBook || !dstBook) throw new Error('对齐引用的图书不存在');
      await this.applyBooksAndAlignment(srcBook, dstBook, align, { restore: true });
      this.state.status = 'ready';
      this.commit();
    } catch (e) {
      this.state.status = 'error';
      this.state.error = e instanceof Error ? e.message : String(e);
      this.commit();
    }
  }

  /**
   * 应用两份图书 + 对齐：先校验，冲突则报错且不擅选（保留旧状态）。
   * 成功时先标“待重定位”，再落定当前组。
   */
  private async applyBooksAndAlignment(
    srcBook: BookJson,
    dstBook: BookJson,
    alignDoc: AlignDoc,
    opts: { restore: boolean },
  ): Promise<boolean> {
    const res = resolveAlignment(alignDoc, srcBook, dstBook);
    if (!res.ok) {
      // 硬冲突：先报错，不擅自挑选其中一种对齐
      this.state.validation = res;
      this.notify(`对齐冲突，未应用：${res.errors[0]}`, 'warn');
      return false;
    }

    // 1) 作废在途滚动，标记待重定位（旧回调不得拉回旧组）
    this.alignGeneration++;
    this.state.pendingScroll = { src: null, dst: null };
    this.state.relocating = true;
    this.commit();

    // 2) 换书/换对齐
    this.srcPos = posMap(srcBook);
    this.dstPos = posMap(dstBook);
    this.state.srcBook = srcBook;
    this.state.dstBook = dstBook;
    this.state.index = res.index;
    this.state.validation = res;
    this.state.align = alignDoc;
    this.state.alignGeneration = this.alignGeneration;

    for (const note of res.notes) this.notifyInternal(note, 'info');

    // 3) 落定当前组
    const idx = res.index;
    if (!idx) return false;
    let restored: { groupIndex: number; anchorSide: BilingualSide; anchorPara: number } | null = null;
    if (opts.restore) {
      const saved = await db.getBilingualPosition(alignDoc.id);
      if (saved) restored = this.restoreFromSaved(saved, idx);
    }
    if (!restored) {
      restored = { groupIndex: this.state.currentGroupIndex, anchorSide: this.state.anchorSide, anchorPara: this.state.anchorPara };
      if (restored.groupIndex < 0 || restored.groupIndex >= idx.groups.length) {
        restored = { groupIndex: 0, anchorSide: 'src', anchorPara: idx.groups[0]?.srcPresent[0] ?? 0 };
      }
    }
    this.setCurrentGroup(restored.groupIndex, restored.anchorSide, restored.anchorPara, { issueScroll: false });
    this.state.relocating = false;
    this.persist();
    this.commit();
    return true;
  }

  private restoreFromSaved(
    saved: BilingualPosition,
    index: AlignIndex,
  ): { groupIndex: number; anchorSide: BilingualSide; anchorPara: number } | null {
    // 优先按组 id 恢复
    const byId = index.groups.findIndex((g) => g.id === saved.groupId);
    let gi = byId;
    let reason: string | null = null;
    if (gi < 0) {
      reason = `上次所在组「${saved.groupId}」在当前对齐中不存在`;
      // 退而按锚段所在组
      const g = groupIndexOf(index, saved.anchorSide, saved.anchorPara);
      gi = g ?? -1;
    }
    if (gi < 0) {
      reason = (reason ? reason + '；' : '') + '锚段也不在任何组内';
      gi = 0;
    }
    const editionsChanged =
      saved.srcEdition !== this.state.srcBook?.edition || saved.dstEdition !== this.state.dstBook?.edition;
    if (editionsChanged) {
      this.notifyInternal(
        `续读：对齐保存的版本 ${saved.srcEdition}/${saved.dstEdition} 与当前版本 ${this.state.srcBook?.edition}/${this.state.dstBook?.edition} 不同，已按段落号在当前对齐中重定位`,
        'info',
      );
    }
    if (reason) {
      this.notifyInternal(`${reason}，已重定位到第 ${gi + 1} 组`, 'warn');
    }
    const g = index.groups[gi];
    const anchorSide = saved.anchorSide;
    const list = anchorSide === 'src' ? g.srcPresent : g.dstPresent;
    let anchorPara = saved.anchorPara;
    if (!list.includes(anchorPara)) anchorPara = list[0] ?? (anchorSide === 'src' ? g.dstPresent[0] : g.srcPresent[0]) ?? 0;
    return { groupIndex: gi, anchorSide, anchorPara };
  }

  // ---------------------------------------------------------- 选择 / 导航

  /** 主动选任一侧段落：另一边定位对应组，并标明组级。 */
  selectParagraph(side: BilingualSide, para: number): void {
    const index = this.state.index;
    if (!index) return;
    const gi = groupIndexOf(index, side, para);
    if (gi === undefined) {
      this.notify(`段落 ${para} 未纳入任何对齐组，无法定位对应组（不擅自挂到相邻组）`, 'warn');
      return;
    }
    // columns：主动选段成为主控侧，本侧组内定位、另一侧定位组首。
    // rows：内容同处一行，已被看见，无需滚动，只更新高亮与当前组。
    if (this.state.mode === 'columns') this.state.leadSide = side;
    this.setCurrentGroup(gi, side, para, { issueScroll: this.state.mode === 'columns' });
    this.persist();
    this.commit();
  }

  /** 选一个组（组级导航）。 */
  goToGroup(groupIndex: number): void {
    const index = this.state.index;
    if (!index || groupIndex < 0 || groupIndex >= index.groups.length) return;
    const { side, para } = pickAnchor(index.groups[groupIndex], 'src');
    this.setCurrentGroup(groupIndex, side, para, { issueScroll: true });
    this.persist();
  }

  nextGroup(): void {
    if (!this.state.index) return;
    const gi = Math.min(this.state.index.groups.length - 1, this.state.currentGroupIndex + 1);
    this.goToGroup(gi);
  }

  prevGroup(): void {
    const gi = Math.max(0, this.state.currentGroupIndex - 1);
    this.goToGroup(gi);
  }

  private setCurrentGroup(
    groupIndex: number,
    anchorSide: BilingualSide,
    anchorPara: number,
    opts: { issueScroll: boolean },
  ) {
    const index = this.state.index;
    if (!index) return;
    const changed = groupIndex !== this.state.currentGroupIndex;
    this.state.currentGroupIndex = groupIndex;
    this.state.anchorSide = anchorSide;
    this.state.anchorPara = anchorPara;
    if (changed) this.state.highlightSeq++;
    this.state.progress =
      index.groups.length > 0 ? (groupIndex + 1) / index.groups.length : 0;

    if (opts.issueScroll) {
      if (this.state.mode === 'columns') {
        // 主动选中侧：组内定位到该段；另一侧：定位到组首（组级）
        if (groupIndexOf(index, anchorSide, anchorPara) === groupIndex) {
          this.issueScroll(anchorSide, groupIndex, { kind: 'para', para: anchorPara });
        }
        const other: BilingualSide = anchorSide === 'src' ? 'dst' : 'src';
        this.issueScroll(other, groupIndex, { kind: 'group' });
      } else {
        // 等高行共同滚动：只滚共享容器到当前组行（issuing 由视图按 currentGroupIndex 完成）
        this.state.pendingScroll = {
          src: { side: 'src', token: ++this.scrollToken, groupIndex, target: { kind: 'group' } },
          dst: null,
        };
      }
    }
    this.commit();
  }

  private issueScroll(
    side: BilingualSide,
    groupIndex: number,
    target: { kind: 'group' } | { kind: 'para'; para: number },
  ) {
    const token = ++this.scrollToken;
    this.state.pendingScroll = {
      ...this.state.pendingScroll,
      [side]: { side, token, groupIndex, target },
    };
  }

  /** 视图完成一次程序滚动后回执；过期 token 直接忽略（旧回调不拉回旧组）。 */
  ackScroll(side: BilingualSide, token: number): void {
    const p = this.state.pendingScroll[side];
    if (!p || p.token !== token) return; // 过期回调
    this.state.pendingScroll = { ...this.state.pendingScroll, [side]: null };
    this.commit();
  }

  /**
   * 报告滚动落点。
   *  - cause='programmatic'：由联动发起，绝不反触联动（直接忽略）；
   *  - cause='user'：只有这种“主动滚动”才转主控并联动另一栏。
   */
  reportScroll(
    side: BilingualSide,
    groupIndex: number,
    opts: { cause: 'user' | 'programmatic' },
  ): void {
    if (opts.cause === 'programmatic') {
      // 程序滚动不反触联动
      return;
    }
    const index = this.state.index;
    if (!index || groupIndex < 0 || groupIndex >= index.groups.length) return;

    if (this.state.mode === 'rows') {
      // 共同滚动：只更新当前组，不转主控、不联动另一栏
      if (groupIndex !== this.state.currentGroupIndex) {
        const { side: as, para } = pickAnchor(this.state.index!.groups[groupIndex], side);
        this.setCurrentGroup(groupIndex, as, para, { issueScroll: false });
        this.persist();
      }
      return;
    }

    // columns：主动滚动才转主控
    this.state.leadSide = side;
    if (groupIndex === this.state.currentGroupIndex) {
      this.commit();
      return;
    }
    const g = index.groups[groupIndex];
    const { side: as, para: anchorPara } = pickAnchor(g, side);
    // 更新当前组（不再回滚本侧，只联动另一侧到组首）
    this.state.currentGroupIndex = groupIndex;
    this.state.anchorSide = as;
    this.state.anchorPara = anchorPara;
    this.state.highlightSeq++;
    this.state.progress = index.groups.length > 0 ? (groupIndex + 1) / index.groups.length : 0;
    const other: BilingualSide = side === 'src' ? 'dst' : 'src';
    this.issueScroll(other, groupIndex, { kind: 'group' });
    this.commit();
    this.persist();
  }

  // ---------------------------------------------------------- 呈现设置

  setMode(mode: BilingualMode): void {
    if (mode === this.state.mode) return;
    this.state.mode = mode;
    this.state.pendingScroll = { src: null, dst: null };
    // 切换后把当前组重新对齐到两栏
    if (this.state.index && this.state.currentGroupIndex >= 0) {
      const gi = this.state.currentGroupIndex;
      this.issueScroll('src', gi, { kind: 'group' });
      this.issueScroll('dst', gi, { kind: 'group' });
    }
    this.commit();
  }

  /** 调单侧字号：只影响该侧；当前组不变（不串组）。 */
  setFontSize(side: BilingualSide, px: number): void {
    const v = Math.max(12, Math.min(34, Math.round(px)));
    if (side === 'src') this.state.srcFontSize = v;
    else this.state.dstFontSize = v;
    // 字号变了，两侧可能错位：把当前组重新对齐（仍停在当前组，不串组）
    if (this.state.index && this.state.currentGroupIndex >= 0) {
      const gi = this.state.currentGroupIndex;
      if (this.state.mode === 'columns') {
        this.issueScroll('src', gi, { kind: 'group' });
        this.issueScroll('dst', gi, { kind: 'group' });
      } else {
        this.state.pendingScroll = {
          src: { side: 'src', token: ++this.scrollToken, groupIndex: gi, target: { kind: 'group' } },
          dst: null,
        };
      }
    }
    this.commit();
  }

  setLineHeight(x: number): void {
    this.state.lineHeight = Math.max(1.2, Math.min(2.4, Math.round(x * 20) / 20));
    this.commit();
  }

  /** 调整两栏宽度比例（src 占比）。 */
  setSrcWidthRatio(r: number): void {
    this.state.srcWidthRatio = Math.max(0.25, Math.min(0.75, r));
    this.commit();
  }

  /** 互换栏宽：布局重算，但当前组 / 主控保持不变。 */
  swapColumns(): void {
    this.state.srcWidthRatio = Math.round((1 - this.state.srcWidthRatio) * 100) / 100;
    this.commit();
  }

  // ---------------------------------------------------------- 对齐变更 / 图书替换

  /**
   * 应用新的对齐文档（如人工调整对齐后）。
   * 先标“待重定位”并作废在途回调；冲突则报错、保留旧对齐，且不写入库。
   */
  async applyAlignment(raw: unknown): Promise<boolean> {
    if (!this.srcBookObj() || !this.dstBookObj()) return false;
    let doc: AlignDoc;
    try {
      doc = validateAlignShape(raw);
    } catch (e) {
      this.notify(`对齐文档无效：${e instanceof Error ? e.message : String(e)}`, 'warn');
      return false;
    }
    const ok = await this.applyBooksAndAlignment(this.srcBookObj()!, this.dstBookObj()!, doc, { restore: false });
    // 只在成功应用后落库，避免冲突文档覆盖已保存的有效对齐
    if (ok) await db.saveAlignment(doc);
    return ok;
  }

  /** 替换译文图书（如删段版）：按段落号重定位，删掉的段保留缺口，不借邻段。 */
  async applyDstBook(raw: unknown): Promise<boolean> {
    let book: BookJson;
    try {
      book = validateBookJson(raw);
    } catch (e) {
      this.notify(`译文图书无效：${e instanceof Error ? e.message : String(e)}`, 'warn');
      return false;
    }
    if (!this.alignObj()) return false;
    const align: AlignDoc = { ...this.alignObj()!, dstEdition: book.edition };
    const ok = await this.applyBooksAndAlignment(this.srcBookObj()!, book, align, { restore: false });
    if (ok) {
      await db.saveBook(book);
      await db.saveAlignment(align);
    }
    return ok;
  }

  /** 载入随附示例译文 v2（删除某译段）与冲突对齐样本。 */
  async loadDstV2(): Promise<void> {
    try {
      await this.applyDstBook(await fetchJson('/books/bilingual-dst-v2.json'));
    } catch (e) {
      this.notify(`载入译文 v2 失败：${e instanceof Error ? e.message : String(e)}`, 'warn');
    }
  }

  /** 演示“冲突先报错不擅选”：导入一份含硬冲突的对齐文档。 */
  async loadConflictSample(): Promise<void> {
    try {
      const ok = await this.applyAlignment(await fetchJson('/books/bilingual-align-conflict.json'));
      if (!ok) this.notify('冲突样本：已拒绝应用（未擅自选择），当前对齐保持不变', 'info');
    } catch (e) {
      this.notify(`载入冲突样本失败：${e instanceof Error ? e.message : String(e)}`, 'warn');
    }
  }

  // ---------------------------------------------------------- 查询辅助

  private srcBookObj(): BookJson | null {
    return this.state.srcBook;
  }
  private dstBookObj(): BookJson | null {
    return this.state.dstBook;
  }
  private alignObj(): AlignDoc | null {
    return this.state.align;
  }

  groups(): ResolvedGroup[] {
    return this.state.index?.groups ?? [];
  }

  /** 某组某侧当前版本存在的段落（按书序）。 */
  paragraphsOfGroup(side: BilingualSide, groupIndex: number): BookParagraph[] {
    const g = this.state.index?.groups[groupIndex];
    const book = side === 'src' ? this.state.srcBook : this.state.dstBook;
    if (!g || !book) return [];
    const list = side === 'src' ? g.srcPresent : g.dstPresent;
    const pos = side === 'src' ? this.srcPos : this.dstPos;
    return list
      .map((n) => {
        const i = pos.get(n);
        return i === undefined ? null : book.paragraphs[i];
      })
      .filter((p): p is BookParagraph => p !== null);
  }

  /** 某组该侧是否缺口（无任何存在段落）。 */
  groupIsGap(side: BilingualSide, groupIndex: number): boolean {
    const g = this.state.index?.groups[groupIndex];
    return g ? isGap(g, side) : true;
  }

  /** 某组该侧声明但当前版本缺失的段落号。 */
  missingOfGroup(side: BilingualSide, groupIndex: number): number[] {
    const g = this.state.index?.groups[groupIndex];
    if (!g) return [];
    return side === 'src' ? g.srcMissing : g.dstMissing;
  }

  /** 组内进度说明（明确标注“仅定位辅助”，不是句级对齐）。 */
  groupProgressLabel(): string {
    const index = this.state.index;
    if (!index || this.state.currentGroupIndex < 0) return '';
    const g = index.groups[this.state.currentGroupIndex];
    const side = this.state.anchorSide;
    const list = side === 'src' ? g.srcPresent : g.dstPresent;
    const ord = list.indexOf(this.state.anchorPara);
    const total = list.length;
    if (ord < 0 || total === 0) return `第 ${this.state.currentGroupIndex + 1} 组（组级）`;
    return `第 ${this.state.currentGroupIndex + 1} 组 · 组内第 ${ord + 1}/${total} 段（仅定位辅助，非句级）`;
  }

  /** 当前组某侧某段的组内序号（0 起）；-1 不在组内。 */
  ordinalInGroup(side: BilingualSide, para: number): number {
    const index = this.state.index;
    if (!index) return -1;
    const gi = groupIndexOf(index, side, para);
    if (gi === undefined) return -1;
    const g = index.groups[gi];
    return (side === 'src' ? g.srcPresent : g.dstPresent).indexOf(para);
  }

  // ---------------------------------------------------------- 持久化

  private persist() {
    const { align, currentGroupIndex, anchorSide, anchorPara, srcBook, dstBook, index } = this.state;
    if (!align || !srcBook || !dstBook || !index || currentGroupIndex < 0) return;
    const group = index.groups[currentGroupIndex];
    if (!group) return;
    const pos: BilingualPosition = {
      id: align.id,
      srcBookId: srcBook.id,
      dstBookId: dstBook.id,
      srcEdition: srcBook.edition,
      dstEdition: dstBook.edition,
      alignVersion: align.version,
      groupId: group.id,
      anchorSide,
      anchorPara,
      updatedAt: Date.now(),
    };
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      void db.saveBilingualPosition(pos);
    }, 250);
  }

  // ---------------------------------------------------------- 通知

  private notifyInternal(text: string, kind: 'info' | 'warn'): void {
    const id = ++this.noticeSeq;
    this.state.notices = [...this.state.notices, { id, text, kind }];
    setTimeout(() => {
      this.state.notices = this.state.notices.filter((n) => n.id !== id);
      this.commit();
    }, 6000);
  }

  notify(text: string, kind: 'info' | 'warn' = 'info'): void {
    this.notifyInternal(text, kind);
    this.commit();
  }
}

function posMap(book: BookJson): Map<number, number> {
  const m = new Map<number, number>();
  book.paragraphs.forEach((p, i) => m.set(p.n, i));
  return m;
}

/**
 * 为一组挑一个锚（优先给定侧，若该侧为缺口则退回另一侧）。
 * 组级语义：返回该侧首段即可，不涉及句级。
 */
function pickAnchor(
  g: ResolvedGroup,
  prefer: BilingualSide,
): { side: BilingualSide; para: number } {
  if (prefer === 'src' && g.srcPresent.length > 0) return { side: 'src', para: g.srcPresent[0] };
  if (prefer === 'dst' && g.dstPresent.length > 0) return { side: 'dst', para: g.dstPresent[0] };
  if (g.srcPresent.length > 0) return { side: 'src', para: g.srcPresent[0] };
  if (g.dstPresent.length > 0) return { side: 'dst', para: g.dstPresent[0] };
  return { side: prefer, para: 0 };
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  return res.json();
}

export const bilingualStore = new BilingualStore();
