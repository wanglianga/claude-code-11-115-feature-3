// @vitest-environment jsdom
/**
 * 双语 store 集成测试：jsdom + fake-indexeddb。
 * 覆盖验收点：
 *  - 选择一侧段落 → 另一边定位对应组（组级）；
 *  - 一对多 / 单侧缺失组不借邻段；
 *  - 调单侧字号不串组；
 *  - 程序滚动不反触联动、主动滚动才转主控；过期回调不拉回旧组；
 *  - 改对齐先标待重定位；冲突先报错不擅选；
 *  - 删除译段后按段落号重定位且保留缺口；
 *  - 保存两书版本、对齐版本、当前组，重开后恢复。
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { BilingualStore } from '../src/state/bilingualStore';
import srcJson from '../public/books/bilingual-src.json';
import dstJson from '../public/books/bilingual-dst.json';
import dstV2Json from '../public/books/bilingual-dst-v2.json';
import alignJson from '../public/books/bilingual-align.json';
import conflictJson from '../public/books/bilingual-align-conflict.json';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const src = clone(srcJson);
const dst = clone(dstJson);
const dstV2 = clone(dstV2Json);
const align = clone(alignJson);
const conflict = clone(conflictJson);

beforeAll(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({
      json: async () => {
        const u = String(url);
        if (u.includes('bilingual-src')) return clone(src);
        if (u.includes('bilingual-dst-v2')) return clone(dstV2);
        if (u.includes('bilingual-dst')) return clone(dst);
        if (u.includes('bilingual-align-conflict')) return clone(conflict);
        if (u.includes('bilingual-align')) return clone(align);
        throw new Error('unknown url ' + u);
      },
    })),
  );
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('BilingualStore 集成', () => {
  const store = new BilingualStore();

  it('初始化：载入两份图书与对齐，定位首组', async () => {
    await store.init();
    expect(store.state.status).toBe('ready');
    expect(store.state.srcBook?.id).toBe('demo-bilingual-src');
    expect(store.state.dstBook?.id).toBe('demo-bilingual-dst');
    expect(store.state.index?.groups.length).toBe(18);
    expect(store.state.currentGroupIndex).toBe(0);
  });

  it('一对多组：短原文段对应两段长译', () => {
    // 组 3（下标 3）: src[4] ↔ dst[4,5]
    const g = store.state.index!.groups[3];
    expect(g.srcPresent).toEqual([4]);
    expect(g.dstPresent).toEqual([4, 5]);
    expect(store.paragraphsOfGroup('dst', 3)).toHaveLength(2);
  });

  it('选原文段 4 → 当前组为组 3，锚为原文侧', () => {
    store.selectParagraph('src', 4);
    expect(store.state.currentGroupIndex).toBe(3);
    expect(store.state.anchorSide).toBe('src');
    expect(store.state.anchorPara).toBe(4);
  });

  it('选译文段 5（组 3 的第二长译）→ 同组，锚为译文侧，标组级', () => {
    store.selectParagraph('dst', 5);
    expect(store.state.currentGroupIndex).toBe(3);
    expect(store.state.anchorSide).toBe('dst');
    expect(store.state.anchorPara).toBe(5);
    // 组内进度标注含“仅定位辅助、非句级”
    expect(store.groupProgressLabel()).toContain('仅定位辅助');
    expect(store.groupProgressLabel()).toContain('组内第 2/2 段');
  });

  it('单侧缺失组（原文 13 ↔ 译文空）：该侧为缺口，不借邻段', () => {
    store.selectParagraph('src', 13);
    const gi = store.state.currentGroupIndex;
    const g = store.state.index!.groups[gi];
    expect(g.srcPresent).toEqual([13]);
    expect(g.dstPresent).toEqual([]);
    expect(store.groupIsGap('dst', gi)).toBe(true);
    expect(store.paragraphsOfGroup('dst', gi)).toEqual([]);
  });

  it('选未入组段给出警告，不擅自挂到相邻组', () => {
    // 译文段 99 不存在于任何组
    const before = store.state.currentGroupIndex;
    store.selectParagraph('dst', 99);
    expect(store.state.currentGroupIndex).toBe(before);
    const warn = store.state.notices.find((n) => n.text.includes('未纳入任何对齐组'));
    expect(warn).toBeTruthy();
  });

  it('调单侧字号：只改该侧，当前组不变（不串组）', () => {
    store.selectParagraph('dst', 10); // 岛组
    const gi = store.state.currentGroupIndex;
    const srcSize = store.state.srcFontSize;
    store.setFontSize('dst', 26);
    expect(store.state.dstFontSize).toBe(26);
    expect(store.state.srcFontSize).toBe(srcSize);
    expect(store.state.currentGroupIndex).toBe(gi); // 不串组

    // rows 模式：pendingScroll 指向当前组
    expect(store.state.pendingScroll.src?.groupIndex).toBe(gi);
  });

  it('程序滚动不反触联动；主动滚动才更新当前组', () => {
    store.setMode('columns');
    store.selectParagraph('src', 8); // 岛
    const gi0 = store.state.currentGroupIndex;
    // 模拟程序滚动报告：不应改变当前组
    store.reportScroll('src', gi0 + 3, { cause: 'programmatic' });
    expect(store.state.currentGroupIndex).toBe(gi0);
    // 主动滚动：转主控并更新到该侧所落组
    const targetGi = gi0 + 3;
    store.reportScroll('src', targetGi, { cause: 'user' });
    expect(store.state.currentGroupIndex).toBe(targetGi);
    expect(store.state.leadSide).toBe('src');
  });

  it('过期滚动回调（token 不匹配）被丢弃，不拉回旧组', () => {
    store.setMode('columns');
    store.goToGroup(5);
    const reqDst = store.state.pendingScroll.dst;
    expect(reqDst).toBeTruthy();
    // 再切一组，产生新 token
    store.goToGroup(9);
    // 用旧 token 回执：应被忽略，pendingScroll 仍是新请求
    store.ackScroll('dst', reqDst!.token);
    const still = store.state.pendingScroll.dst;
    expect(still).toBeTruthy();
    expect(still!.groupIndex).toBe(9);
    expect(still!.token).not.toBe(reqDst!.token);
  });

  it('互换栏宽：比例翻转，当前组与主控不变', () => {
    store.goToGroup(6);
    const gi = store.state.currentGroupIndex;
    const lead = store.state.leadSide;
    store.setSrcWidthRatio(0.6);
    store.swapColumns();
    expect(store.state.srcWidthRatio).toBeCloseTo(0.4, 2);
    expect(store.state.currentGroupIndex).toBe(gi);
    expect(store.state.leadSide).toBe(lead);
  });

  it('改对齐先标待重定位；冲突先报错且不擅选（保留旧对齐、不写库）', async () => {
    const groupsBefore = store.state.index!.groups.length;
    const versionBefore = store.state.align!.version;
    const ok = await store.applyAlignment(clone(conflict));
    expect(ok).toBe(false);
    // 冲突：保留旧对齐，组数不变
    expect(store.state.index!.groups.length).toBe(groupsBefore);
    expect(store.state.align!.version).toBe(versionBefore);
    expect(store.state.validation?.ok).toBe(false);
    expect(store.state.validation?.errors.length).toBeGreaterThan(0);
    // 冲突文档不得覆盖已保存的有效对齐
    const { getAlignment } = await import('../src/db/database');
    const saved = await getAlignment('demo-bilingual');
    expect(saved!.version).not.toBe('conflict');
  });

  it('删除译段（译文 v2）→ 按段落号重定位，保留缺口/降级说明，不崩', async () => {
    store.setMode('rows');
    // 之前载入的是 ds 有效对齐；现在换译文 v2（删 dst15）
    const ok = await store.applyDstBook(clone(dstV2));
    expect(ok).toBe(true);
    expect(store.state.dstBook?.edition).toBe('v2');
    // 组「g-rubbing」(src14 ↔ dst15,16) 删除 15 后只剩 16
    const rubbing = store.state.index!.groups.find((g) => g.id === 'g-rubbing')!;
    expect(rubbing.dstPresent).toEqual([16]);
    expect(rubbing.dstMissing).toEqual([15]);
    // 仍能定位且当前组有效
    expect(store.state.currentGroupIndex).toBeGreaterThanOrEqual(0);
  });

  it('保存两书版本/对齐版本/当前组，重开后恢复', async () => {
    await sleep(400); // 等持久化
    store.goToGroup(7);
    const gi = store.state.currentGroupIndex;
    const gid = store.state.index!.groups[gi].id;
    await sleep(400);

    const store2 = new BilingualStore();
    await store2.init();
    expect(store2.state.status).toBe('ready');
    expect(store2.state.srcBook?.edition).toBe('v1');
    expect(store2.state.dstBook?.edition).toBe('v2'); // 恢复译文 v2
    expect(store2.state.index?.groups.find((g) => g.id === gid)).toBeTruthy();
    expect(store2.state.currentGroupIndex).toBe(gi);
  });

  it('持久化记录含两书版本、对齐版本与当前组，不含页码', async () => {
    const { getBilingualPosition } = await import('../src/db/database');
    const pos = await getBilingualPosition('demo-bilingual');
    expect(pos).toBeTruthy();
    expect(pos).toMatchObject({
      srcEdition: 'v1',
      dstEdition: 'v2',
    });
    expect(pos!.alignVersion).toBeTruthy();
    expect(pos!.groupId).toBeTruthy();
    expect(Object.keys(pos!)).not.toContain('page');
  });

  it('应用合法新对齐：先标待重定位、完成后清除，当前组按组 id/锚段重定位', async () => {
    const store2 = new BilingualStore();
    await store2.init();
    // 构造一个合法但组 id 不同的对齐（把前两组拆开重编），锚段应仍可定位
    const newAlign = clone(align);
    newAlign.version = 'a2';
    newAlign.groups = [
      { id: 'x-title', src: [1], dst: [1] },
      { id: 'x-intro', src: [2], dst: [2] },
      ...align.groups.slice(2).map((g: { id: string; src: number[]; dst: number[] }, i: number) => ({
        id: 'x' + i, src: g.src, dst: g.dst,
      })),
    ];
    // 先定位到一个锚段（岛，原文 8）
    store2.selectParagraph('src', 8);
    const ok = await store2.applyAlignment(newAlign);
    expect(ok).toBe(true);
    // 重定位完成，relocating 复位
    expect(store2.state.relocating).toBe(false);
    // 当前组在新对齐中能找到锚段 8 所在的组
    const cur = store2.state.currentGroupIndex;
    expect(cur).toBeGreaterThanOrEqual(0);
    const g = store2.state.index!.groups[cur];
    expect(g.srcPresent.includes(8) || g.dstPresent.includes(8)).toBe(true);
  });

  it('改对齐期间在途滚动被作废（pendingScroll 清空），旧 token 不再生效', async () => {
    const store3 = new BilingualStore();
    await store3.init();
    store3.setMode('columns');
    store3.goToGroup(5);
    const oldToken = store3.state.pendingScroll.dst?.token ?? -1;
    const newAlign = clone(align);
    newAlign.version = 'a3';
    await store3.applyAlignment(newAlign);
    // 旧 token 的回执应被丢弃
    store3.ackScroll('dst', oldToken);
    // pendingScroll 不得变成旧 token 对应内容
    const now = store3.state.pendingScroll.dst;
    expect(now?.token).not.toBe(oldToken);
  });
});
