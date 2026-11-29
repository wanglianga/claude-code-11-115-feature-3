import { describe, expect, it } from 'vitest';
import {
  counterpartAnchor,
  groupIndexOf,
  isGap,
  ordinalInGroup,
  resolveAlignment,
  validateAlignShape,
} from '../src/engine/align';
import type { AlignDoc, BookJson } from '../src/types';

const srcBook: BookJson = {
  id: 'S',
  title: '原文',
  edition: 'v1',
  paragraphs: [
    { n: 1, type: 'heading', level: 1, text: 'H1' },
    { n: 2, type: 'body', text: 'a' },
    { n: 3, type: 'body', text: 'b' },
    { n: 4, type: 'body', text: 'c' },
    { n: 5, type: 'body', text: 'd' },
  ],
  toc: [],
};
const dstBook: BookJson = {
  id: 'D',
  title: '译文',
  edition: 'v1',
  paragraphs: [
    { n: 1, type: 'heading', level: 1, text: 'H1' },
    { n: 2, type: 'body', text: 'a1' },
    { n: 3, type: 'body', text: 'a2' },
    { n: 4, type: 'body', text: 'b1' },
    { n: 5, type: 'body', text: 'b2' },
  ],
  toc: [],
};

const doc = (groups: AlignDoc['groups']): AlignDoc => ({
  id: 'demo',
  srcBookId: 'S',
  srcEdition: 'v1',
  dstBookId: 'D',
  dstEdition: 'v1',
  version: 'a1',
  groups,
});

describe('对齐结构校验', () => {
  it('合法结构解析通过', () => {
    const d = validateAlignShape({
      id: 'x', srcBookId: 'S', srcEdition: 'v1', dstBookId: 'D', dstEdition: 'v1', version: 'a1',
      groups: [{ id: 'g1', src: [1], dst: [1] }],
    });
    expect(d.groups).toHaveLength(1);
  });

  it('空文档 / 双侧空组被拒绝', () => {
    expect(() => validateAlignShape({ id: 'x', srcBookId: 'S', srcEdition: 'v1', dstBookId: 'D', dstEdition: 'v1', version: 'a1', groups: [] })).toThrow(/没有任何对齐组/);
    expect(() => validateAlignShape({ id: 'x', srcBookId: 'S', srcEdition: 'v1', dstBookId: 'D', dstEdition: 'v1', version: 'a1', groups: [{ id: 'g', src: [], dst: [] }] })).toThrow(/至少声明一侧/);
  });
});

describe('对齐解析（组级对应）', () => {
  it('一对多：短原文段对应两段长译，组内进度仅 ordinal', () => {
    const res = resolveAlignment(
      doc([
        { id: 'g1', src: [1], dst: [1] },
        { id: 'g2', src: [2], dst: [2, 3] },
        { id: 'g3', src: [3], dst: [4] },
        { id: 'g4', src: [4], dst: [] }, // 单侧缺失
        { id: 'g5', src: [5], dst: [5] },
      ]),
      srcBook,
      dstBook,
    );
    expect(res.ok).toBe(true);
    expect(res.notes.some((n) => n.includes('无译文'))).toBe(true);
    const idx = res.index!;
    expect(groupIndexOf(idx, 'src', 2)).toBe(1);
    expect(groupIndexOf(idx, 'dst', 3)).toBe(1);
    expect(isGap(idx.groups[3], 'dst')).toBe(true);
    expect(ordinalInGroup(idx.groups[1], 'dst', 3)).toBe(1);
    // 原文段 4 对应的译文侧为空 ⇒ 锚点为 null，不借用相邻段
    const c = counterpartAnchor(idx, 'src', 4)!;
    expect(c.anchorPara).toBeNull();
  });

  it('同侧段入多组 ⇒ 硬冲突', () => {
    const res = resolveAlignment(
      doc([
        { id: 'g1', src: [1], dst: [1] },
        { id: 'g2', src: [2, 3], dst: [2, 3] },
        { id: 'g3', src: [3], dst: [4] }, // 段 3 重复
      ]),
      srcBook,
      dstBook,
    );
    expect(res.ok).toBe(false);
    expect(res.index).toBeNull();
    expect(res.errors.some((e) => e.includes('同时出现在'))).toBe(true);
  });

  it('组序两侧不一致 ⇒ 硬冲突（以原文侧乱序为例）', () => {
    const res = resolveAlignment(
      doc([
        { id: 'g1', src: [3], dst: [2] },
        { id: 'g2', src: [2], dst: [3, 4] }, // 原文首段 2 排在 3 之后
      ]),
      srcBook,
      dstBook,
    );
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('组序两侧不一致'))).toBe(true);
  });

  it('组内同侧不连续 ⇒ 硬冲突', () => {
    const res = resolveAlignment(
      doc([
        { id: 'g1', src: [1, 3], dst: [1] }, // 原文 1,3 不连续
        { id: 'g2', src: [2], dst: [2] },
      ]),
      srcBook,
      dstBook,
    );
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('不连续'))).toBe(true);
  });

  it('声明段落在当前版本缺失 ⇒ 降级为缺口（note），其余仍可用', () => {
    const dstV2: BookJson = {
      ...dstBook,
      edition: 'v2',
      paragraphs: dstBook.paragraphs.filter((p) => p.n !== 3), // 删掉译段 3
    };
    const res = resolveAlignment(
      doc([
        { id: 'g1', src: [1], dst: [1] },
        { id: 'g2', src: [2], dst: [2, 3] }, // 译段 3 被删
        { id: 'g3', src: [3], dst: [4] },
      ]),
      srcBook,
      dstV2,
    );
    expect(res.ok).toBe(true);
    const g2 = res.index!.groups[1];
    expect(g2.dstPresent).toEqual([2]);
    expect(g2.dstMissing).toEqual([3]);
    expect(res.notes.some((n) => n.includes('译文段 3'))).toBe(true);
    expect(groupIndexOf(res.index!, 'src', 2)).toBe(1);
  });

  it('声明类别版本不同给出 note（按段落号重定位，不阻断）', () => {
    const res = resolveAlignment(
      { ...doc([{ id: 'g1', src: [1], dst: [1] }]), srcEdition: 'v0' },
      srcBook,
      dstBook,
    );
    expect(res.ok).toBe(true);
    expect(res.notes.some((n) => n.includes('对齐声明版本'))).toBe(true);
  });
});
