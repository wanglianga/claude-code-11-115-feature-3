// @vitest-environment jsdom
/**
 * 双语视图渲染冒烟（jsdom + React 静态渲染）。
 * 校验：缺口占位不借邻段、一对多组渲染双方全部段落、选中/缺失/缺口标注正确。
 * 浏览器不可用，故以静态渲染覆盖 DOM 结构；滚动联动逻辑已在 bilingual.test.ts 覆盖。
 */
import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GroupSide } from '../src/components/bilingual/GroupSide';
import type { BookParagraph, ResolvedGroup } from '../src/types';

const P = (n: number, text: string, heading = false): BookParagraph =>
  heading ? { n, type: 'heading', level: 1, text } : { n, type: 'body', text };

const group = (over: Partial<ResolvedGroup>): ResolvedGroup => ({
  id: 'g',
  index: 0,
  declaredSrc: [],
  declaredDst: [],
  srcPresent: [],
  dstPresent: [],
  srcMissing: [],
  dstMissing: [],
  ...over,
});

describe('GroupSide 渲染', () => {
  it('一对多：原文 1 段、译文 2 段都渲染出来', () => {
    const g = group({ declaredSrc: [4], declaredDst: [4, 5], srcPresent: [4], dstPresent: [4, 5] });
    const srcHtml = renderToStaticMarkup(
      React.createElement(GroupSide, {
        side: 'src', group: g, paragraphs: [P(4, '天未亮，船就离了岸。')],
        selectedPara: null, fontSize: 18, lead: false,
      }),
    );
    const dstHtml = renderToStaticMarkup(
      React.createElement(GroupSide, {
        side: 'dst', group: g, paragraphs: [P(4, 'Before daybreak…'), P(5, 'This first short sentence…')],
        selectedPara: null, fontSize: 17, lead: true,
      }),
    );
    expect(srcHtml).toContain('天未亮');
    expect(dstHtml).toContain('Before daybreak');
    expect(dstHtml).toContain('This first short sentence');
    expect(dstHtml).toContain('主控'); // lead=true 显示主控标记
  });

  it('单侧缺失：译文侧为空 → 显示缺口占位，不含任何借用文本', () => {
    const g = group({ declaredSrc: [13], declaredDst: [], srcPresent: [13], dstPresent: [] });
    const html = renderToStaticMarkup(
      React.createElement(GroupSide, {
        side: 'dst', group: g, paragraphs: [], selectedPara: null, fontSize: 17, lead: false,
      }),
    );
    expect(html).toContain('译文缺口');
    expect(html).toContain('单侧缺失');
    expect(html).not.toContain('Before daybreak'); // 不借上一组文本
  });

  it('选中段带 selected 类；当前版本缺失段给出说明', () => {
    const g = group({
      declaredSrc: [2, 3], declaredDst: [2],
      srcPresent: [2, 3], dstPresent: [2],
      srcMissing: [], dstMissing: [],
    });
    const html = renderToStaticMarkup(
      React.createElement(GroupSide, {
        side: 'src', group: g, paragraphs: [P(2, '甲'), P(3, '乙')],
        selectedPara: 3, fontSize: 18, lead: false,
      }),
    );
    expect(html).toMatch(/class="b-para[^"]*selected/);
    expect(html).toContain('段 3');
  });

  it('本组存在缺失段时显示缺失说明', () => {
    const g = group({
      declaredSrc: [1], declaredDst: [1, 2], srcPresent: [1], dstPresent: [1], dstMissing: [2],
    });
    const html = renderToStaticMarkup(
      React.createElement(GroupSide, {
        side: 'dst', group: g, paragraphs: [P(1, 'x')], selectedPara: null, fontSize: 17, lead: false,
      }),
    );
    expect(html).toContain('段 2');
    expect(html).toContain('缺失');
  });
});
