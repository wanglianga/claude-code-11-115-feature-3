/**
 * 全局类型定义：图书 JSON 格式、阅读位置、书签、排版产物。
 *
 * 位置模型：稳定段落号 para + 段内 Unicode 码点偏移 cp。
 * 页码只是当前布局下的派生值，绝不入库。
 */

/** 图书 JSON 中的一段。n 为跨版本稳定的段落号。 */
export interface BookParagraph {
  n: number;
  type: 'heading' | 'body';
  /** 仅标题段使用，1 表示章级标题 */
  level?: number;
  text: string;
}

export interface TocEntry {
  title: string;
  /** 指向的稳定段落号 */
  para: number;
}

export interface BookJson {
  id: string;
  title: string;
  /** 版本标识：替换图书时按版保留旧书签 */
  edition: string;
  paragraphs: BookParagraph[];
  toc: TocEntry[];
}

/** 阅读位置 / 书签锚点 */
export interface Anchor {
  /** 稳定段落号 */
  para: number;
  /** 段内 Unicode 码点偏移（0..该段码点总数） */
  cp: number;
}

export interface Position extends Anchor {
  bookId: string;
  updatedAt: number;
}

export interface Bookmark extends Anchor {
  id: string;
  bookId: string;
  /** 创建书签时的图书版本；换版后旧书签保留 */
  edition: string;
  /** 位置附近原文摘录，便于辨认 */
  excerpt: string;
  createdAt: number;
}

export interface ReaderSettings {
  id: 'global';
  fontSize: number;
  /** 行距倍数 */
  lineHeight: number;
  fontFamily: string;
}

/** 排版参数：任一变化都会使旧布局失效（版本号递增） */
export interface LayoutKey {
  fontSize: number;
  lineHeight: number;
  fontFamily: string;
  /** 内容区宽度 px */
  width: number;
  /** 内容区高度 px（一页可用高度） */
  height: number;
  /** 字体与测量条件是否就绪；未就绪的布局不算“当前版” */
  fontsReady: boolean;
}

/** 一个显示字素（grapheme cluster）：断行的最小单位，绝不拆开 */
export interface Cluster {
  text: string;
  /** 段内码点偏移 [cpStart, cpEnd) */
  cpStart: number;
  cpEnd: number;
  width: number;
}

/** 排版产物：一行 */
export interface Line {
  /** 稳定段落号 */
  para: number;
  cpStart: number;
  cpEnd: number;
  text: string;
  width: number;
  height: number;
  isHeading: boolean;
  /** 该段的第一行 / 最后一行 */
  paraStart: boolean;
  paraEnd: boolean;
  /** 空段占位行 */
  empty?: boolean;
}

/** 排版产物：一页（行号区间，闭开） */
export interface Page {
  /** 章内页码，从 0 开始 */
  index: number;
  lineStart: number;
  lineEnd: number;
}

export type PaginateResult =
  | { ok: true; pages: Page[] }
  | { ok: false; reason: string };

// ============================================================================
// 双语并排阅读：对齐组、解析索引、双语位置
//
// 输入为两份本地图书 + 人工确认的对齐组。每组列双方连续段，可一对多或单侧缺失，
// 只声明“组级”对应；同侧段不得入多组，组序两侧必须一致。冲突先报错、绝不擅选。
// 组内进度只能作为定位辅助，绝不能假称为句级对应。
// ============================================================================

/** 一个对齐组：两侧段落号列表，各自在本书内按顺序连续；任一侧可为空（单侧缺失）。 */
export interface AlignGroupJson {
  /** 组 id（稳定，用于保存当前组） */
  id: string;
  /** 原文侧段落号（按书内顺序连续） */
  src: number[];
  /** 译文侧段落号（按书内顺序连续）；空数组 = 该组无译文 */
  dst: number[];
}

/** 对齐文档：两份图书 + 组列表。 */
export interface AlignDoc {
  id: string;
  srcBookId: string;
  srcEdition: string;
  dstBookId: string;
  dstEdition: string;
  /** 对齐版本标识 */
  version: string;
  groups: AlignGroupJson[];
}

/** 解析后的对齐组：已按当前版本剔除缺失段，保留声明列表用于说明。 */
export interface ResolvedGroup {
  id: string;
  /** 组序（0 起，等于对齐文档中的顺序） */
  index: number;
  declaredSrc: number[];
  declaredDst: number[];
  /** 当前原文版本中实际存在的段落号（书序） */
  srcPresent: number[];
  /** 当前译文版本中实际存在的段落号（书序） */
  dstPresent: number[];
  /** 声明了但当前版本缺失的段落号 */
  srcMissing: number[];
  dstMissing: number[];
}

/** 对齐解析索引。 */
export interface AlignIndex {
  groups: ResolvedGroup[];
  /** 原文段落号 → 组下标 */
  srcGroupOf: Map<number, number>;
  /** 译文段落号 → 组下标 */
  dstGroupOf: Map<number, number>;
  /** 段落号 → 书内位置下标（用于缺口/相邻判断） */
  srcPos: Map<number, number>;
  dstPos: Map<number, number>;
}

/** 对齐校验结果。errors 非空 ⇒ 硬冲突，拒绝应用；notes 为可应用的降级说明。 */
export interface AlignValidation {
  ok: boolean;
  errors: string[];
  notes: string[];
  index: AlignIndex | null;
}

/** 双语续读位置：保存两书版本、对齐版本与当前组（页码等派生值不入库）。 */
export interface BilingualPosition {
  /** = 对齐 id */
  id: string;
  srcBookId: string;
  dstBookId: string;
  srcEdition: string;
  dstEdition: string;
  /** 保存时的对齐版本标识 */
  alignVersion: string;
  /** 当前组 id */
  groupId: string;
  /** 进入该组时主动选中的那一侧（用于恢复主控栏） */
  anchorSide: 'src' | 'dst';
  /** 主动选中的段落号（组内锚点，仍是组级语义） */
  anchorPara: number;
  updatedAt: number;
}

/** 一章的排版状态（增量推进） */
export interface ChapterLayout {
  chapterIndex: number;
  /** 本章第一段在 paragraphs 中的下标 */
  startIdx: number;
  /** 本章段落数 */
  paraCount: number;
  lines: Line[];
  /** 含未闭合当前页；最后一页在 complete=false 时右边界待定 */
  pages: Page[];
  /** 边界已正式确定的页数（闭合页数） */
  closedPageCount: number;
  /** 已从章首连续排完的段数（正式页边界只覆盖这部分） */
  preparedCount: number;
  complete: boolean;
  /** 不可分页时给出原因并转连续阅读 */
  paginatable: boolean;
  fallbackReason: string | null;
  /** 排版会话版本；不等于当前版本的结果一律丢弃 */
  generation: number;
}
