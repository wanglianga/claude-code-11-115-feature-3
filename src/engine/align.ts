/**
 * 双语对齐引擎（纯函数，无 DOM）。
 *
 * 输入：两份图书 + 人工确认的对齐文档（只声明组级对应）。
 * 校验并解析为 AlignIndex，供阅读控件做“选一侧 → 定位另一侧对应组”。
 *
 * 硬规则（冲突一律先报错，绝不擅选）：
 *  - 组内同一侧段落必须在书内位置连续；
 *  - 同侧段落不得出现在多个组；
 *  - 组序两侧必须一致（每侧的组首段位置沿文档组序严格递增）。
 *
 * 软情形（可应用，但如实说明）：
 *  - 声明段落在当前版本缺失 ⇒ 该项成为“缺口”，显示占位，不借用相邻段；
 *  - 某组一侧声明为空 ⇒ 单侧缺失，显示缺口。
 *
 * 重要的语义边界：这里只有“组级”对应。组内任何进度都只是定位辅助，
 * 不得被呈现为句级/词级对齐。
 */

import type {
  AlignDoc,
  AlignIndex,
  AlignValidation,
  BookJson,
  ResolvedGroup,
} from '../types';

function posMap(book: BookJson): Map<number, number> {
  const m = new Map<number, number>();
  book.paragraphs.forEach((p, i) => m.set(p.n, i));
  return m;
}

function isIntArray(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'number' && Number.isInteger(x));
}

/** 校验对齐文档的静态结构（与图书无关的部分）。 */
export function validateAlignShape(raw: unknown): AlignDoc {
  if (typeof raw !== 'object' || raw === null) throw new Error('对齐文档不是对象');
  const o = raw as Record<string, unknown>;
  for (const k of ['id', 'srcBookId', 'srcEdition', 'dstBookId', 'dstEdition', 'version'] as const) {
    if (typeof o[k] !== 'string' || !(o[k] as string)) throw new Error(`对齐文档缺少 ${k}`);
  }
  if (!Array.isArray(o.groups)) throw new Error('对齐文档 groups 必须是数组');
  const ids = new Set<string>();
  const groups = (o.groups as unknown[]).map((g, i) => {
    if (typeof g !== 'object' || g === null) throw new Error(`第 ${i} 个对齐组不是对象`);
    const q = g as Record<string, unknown>;
    if (typeof q.id !== 'string' || !q.id) throw new Error(`第 ${i} 个对齐组缺少 id`);
    if (ids.has(q.id)) throw new Error(`对齐组 id「${q.id}」重复`);
    ids.add(q.id);
    if (!isIntArray(q.src)) throw new Error(`对齐组「${q.id}」的 src 必须是整数数组`);
    if (!isIntArray(q.dst)) throw new Error(`对齐组「${q.id}」的 dst 必须是整数数组`);
    if (q.src.length === 0 && q.dst.length === 0) {
      throw new Error(`对齐组「${q.id}」两侧都为空，至少声明一侧`);
    }
    return { id: q.id, src: [...q.src], dst: [...q.dst] };
  });
  if (groups.length === 0) throw new Error('对齐文档没有任何对齐组');
  return {
    id: o.id as string,
    srcBookId: o.srcBookId as string,
    srcEdition: o.srcEdition as string,
    dstBookId: o.dstBookId as string,
    dstEdition: o.dstEdition as string,
    version: o.version as string,
    groups,
  };
}

/** 在给定位置序列中，判断是否严格递增且相邻（连续）。 */
function isConsecutive(positions: number[]): boolean {
  for (let i = 1; i < positions.length; i++) {
    if (positions[i] !== positions[i - 1] + 1) return false;
  }
  return true;
}

/**
 * 校验对齐文档与两份图书是否一致，并解析出索引。
 * 只要存在硬冲突即 ok:false、index:null；缺失段落降级为 notes。
 */
export function resolveAlignment(doc: AlignDoc, srcBook: BookJson, dstBook: BookJson): AlignValidation {
  const errors: string[] = [];
  const notes: string[] = [];

  if (doc.srcBookId !== srcBook.id) {
    errors.push(`对齐文档声明原文图书 ${doc.srcBookId}，实际为 ${srcBook.id}`);
  }
  if (doc.dstBookId !== dstBook.id) {
    errors.push(`对齐文档声明译文图书 ${doc.dstBookId}，实际为 ${dstBook.id}`);
  }
  if (doc.srcEdition !== srcBook.edition) {
    notes.push(`原文对齐声明版本 ${doc.srcEdition}，当前版本 ${srcBook.edition}；按段落号重定位`);
  }  if (doc.dstEdition !== dstBook.edition) {
    notes.push(`译文对齐声明版本 ${doc.dstEdition}，当前版本 ${dstBook.edition}；按段落号重定位`);
  }

  const srcPos = posMap(srcBook);
  const dstPos = posMap(dstBook);

  // 同侧段落是否被多个组声明
  const srcSeen = new Map<number, string>();
  const dstSeen = new Map<number, string>();
  for (const g of doc.groups) {
    for (const p of g.src) {
      const prev = srcSeen.get(p);
      if (prev !== undefined && prev !== g.id) {
        errors.push(`原文段 ${p} 同时出现在对齐组「${prev}」与「${g.id}」`);
      }
      srcSeen.set(p, g.id);
    }
    for (const p of g.dst) {
      const prev = dstSeen.get(p);
      if (prev !== undefined && prev !== g.id) {
        errors.push(`译文段 ${p} 同时出现在对齐组「${prev}」与「${g.id}」`);
      }
      dstSeen.set(p, g.id);
    }
  }

  const groups: ResolvedGroup[] = doc.groups.map((g, index) => {
    const srcPresent: number[] = [];
    const srcMissing: number[] = [];
    for (const p of g.src) (srcPos.has(p) ? srcPresent : srcMissing).push(p);
    const dstPresent: number[] = [];
    const dstMissing: number[] = [];
    for (const p of g.dst) (dstPos.has(p) ? dstPresent : dstMissing).push(p);

    // 组内连续性：按书内位置，当前版本存在的段落必须连续
    const srcPositions = srcPresent.map((p) => srcPos.get(p)!);
    const dstPositions = dstPresent.map((p) => dstPos.get(p)!);
    // 声明顺序应与书内顺序一致（否则是数据错误）
    if (!isStrictlyIncreasing(srcPositions)) {
      errors.push(`对齐组「${g.id}」原文段顺序与书内顺序不一致`);
    }
    if (!isStrictlyIncreasing(dstPositions)) {
      errors.push(`对齐组「${g.id}」译文段顺序与书内顺序不一致`);
    }
    if (!isConsecutive(srcPositions)) {
      errors.push(`对齐组「${g.id}」原文段在当前版本中不连续`);
    }
    if (!isConsecutive(dstPositions)) {
      errors.push(`对齐组「${g.id}」译文段在当前版本中不连续`);
    }
    if (srcMissing.length > 0) {
      notes.push(`对齐组「${g.id}」原文段 ${srcMissing.join('、')} 在当前版本缺失，显示为缺口，不借用相邻段`);
    }
    if (dstMissing.length > 0) {
      notes.push(`对齐组「${g.id}」译文段 ${dstMissing.join('、')} 在当前版本缺失，显示为缺口，不借用相邻段`);
    }
    if (g.dst.length === 0) notes.push(`对齐组「${g.id}」无译文（单侧缺失），保留缺口`);
    if (g.src.length === 0) notes.push(`对齐组「${g.id}」无原文（单侧缺失），保留缺口`);

    return {
      id: g.id,
      index,
      declaredSrc: [...g.src],
      declaredDst: [...g.dst],
      srcPresent,
      dstPresent,
      srcMissing,
      dstMissing,
    };
  });

  // 组序两侧一致：每组首段位置沿文档组序严格递增（跳过空侧）
  const srcFirsts = groups
    .filter((g) => g.srcPresent.length > 0)
    .map((g) => ({ id: g.id, first: srcPos.get(g.srcPresent[0])!, index: g.index }));
  const dstFirsts = groups
    .filter((g) => g.dstPresent.length > 0)
    .map((g) => ({ id: g.id, first: dstPos.get(g.dstPresent[0])!, index: g.index }));

  checkIncreasing(srcFirsts, '原文', errors);
  checkIncreasing(dstFirsts, '译文', errors);

  if (errors.length > 0) {
    return { ok: false, errors, notes, index: null };
  }

  const index: AlignIndex = {
    groups,
    srcGroupOf: new Map(),
    dstGroupOf: new Map(),
    srcPos,
    dstPos,
  };
  for (const g of groups) {
    for (const p of g.srcPresent) index.srcGroupOf.set(p, g.index);
    for (const p of g.dstPresent) index.dstGroupOf.set(p, g.index);
  }
  return { ok: true, errors, notes, index };
}

function isStrictlyIncreasing(xs: number[]): boolean {
  for (let i = 1; i < xs.length; i++) if (xs[i] <= xs[i - 1]) return false;
  return true;
}

function checkIncreasing(
  items: Array<{ id: string; first: number; index: number }>,
  sideLabel: string,
  errors: string[],
) {
  // items 已按文档组序排列（filter 保序）
  for (let i = 1; i < items.length; i++) {
    if (items[i].first <= items[i - 1].first) {
      errors.push(
        `组序两侧不一致：${sideLabel}侧对齐组「${items[i].id}」排在了「${items[i - 1].id}」之前（应为书内顺序）`,
      );
      return; // 报一次即可，避免刷屏
    }
  }
}

// ---------------------------------------------------------------- 查询辅助

/** 某侧段落号所在的组下标；未入组返回 undefined。 */
export function groupIndexOf(index: AlignIndex, side: 'src' | 'dst', para: number): number | undefined {
  return (side === 'src' ? index.srcGroupOf : index.dstGroupOf).get(para);
}

/** 某侧段落号在组内的序号（0 起）；不在组内返回 -1。 */
export function ordinalInGroup(g: ResolvedGroup, side: 'src' | 'dst', para: number): number {
  const list = side === 'src' ? g.srcPresent : g.dstPresent;
  return list.indexOf(para);
}

/**
 * 组内进度（仅定位辅助，非句级对应）。
 * 返回该段在本组本侧的位置比例（基于段序号），调用方必须标注为组级/辅助。
 */
export function groupProgress(g: ResolvedGroup, side: 'src' | 'dst', para: number): number {
  const list = side === 'src' ? g.srcPresent : g.dstPresent;
  const i = list.indexOf(para);
  if (i < 0 || list.length === 0) return 0;
  return (i + 1) / list.length;
}

/**
 * 给定某侧段落号，返回另一侧的“定位锚段”：该组另一侧的第一个存在段落。
 * 若对应组该侧为空（缺口），返回 null —— 不借用相邻段。
 */
export function counterpartAnchor(
  index: AlignIndex,
  from: 'src' | 'dst',
  para: number,
): { groupId: string; groupIndex: number; anchorPara: number | null } | null {
  const gi = groupIndexOf(index, from, para);
  if (gi === undefined) return null;
  const g = index.groups[gi];
  const other = from === 'src' ? g.dstPresent : g.srcPresent;
  return { groupId: g.id, groupIndex: gi, anchorPara: other.length > 0 ? other[0] : null };
}

/** 组是否在某侧为缺口（无任何存在段落）。 */
export function isGap(g: ResolvedGroup, side: 'src' | 'dst'): boolean {
  return (side === 'src' ? g.srcPresent : g.dstPresent).length === 0;
}

/**
 * 判断某侧某段落与相邻组之间是否存在“未入组”的空档（用于说明，不改变内容）。
 * 返回该段前/后最近的对齐组下标（若相邻，则无空档）。
 */
export function unalignedNeighbors(
  index: AlignIndex,
  side: 'src' | 'dst',
  book: BookJson,
): Array<{ para: number; betweenGroups: [number, number] | null }> {
  const pos = side === 'src' ? index.srcPos : index.dstPos;
  const groupOf = side === 'src' ? index.srcGroupOf : index.dstGroupOf;
  const out: Array<{ para: number; betweenGroups: [number, number] | null }> = [];
  book.paragraphs.forEach((p) => {
    if (groupOf.has(p.n)) return;
    // 找前一个已入组段与后一个已入组段
    let prevGi: number | undefined;
    let nextGi: number | undefined;
    for (let i = pos.get(p.n)! - 1; i >= 0; i--) {
      const gi = groupOf.get(book.paragraphs[i].n);
      if (gi !== undefined) { prevGi = gi; break; }
    }
    for (let i = pos.get(p.n)! + 1; i < book.paragraphs.length; i++) {
      const gi = groupOf.get(book.paragraphs[i].n);
      if (gi !== undefined) { nextGi = gi; break; }
    }
    out.push({
      para: p.n,
      betweenGroups: prevGi !== undefined && nextGi !== undefined ? [prevGi, nextGi] : null,
    });
  });
  return out;
}
