import { useBilingual } from '../../hooks/useBilingual';
import { bilingualStore } from '../../state/bilingualStore';
import { RowsView } from './RowsView';
import { ColumnsView } from './ColumnsView';

/**
 * 双语阅读主视图：模式切换、组级导航、组情况说明。
 * 顶部始终标明“组级对应，组内进度仅定位辅助、非句级”。
 */
export function BilingualView() {
  const s = useBilingual();

  if (s.status === 'loading') return <div className="boot">正在载入双语图书…</div>;
  if (s.status === 'error') return <div className="boot error">双语加载失败：{s.error}</div>;
  if (!s.index || !s.align) return <div className="boot">尚无可用对齐</div>;

  const total = s.index.groups.length;
  const cur = s.currentGroupIndex;
  return (
    <div className="bilingual-root">
      <div className="b-bar">
        <div className="b-bar-left">
          <button onClick={() => bilingualStore.prevGroup()} disabled={cur <= 0}>
            ◀ 上一组
          </button>
          <span className="b-group-count">
            第 {cur + 1} / {total} 组
          </span>
          <button onClick={() => bilingualStore.nextGroup()} disabled={cur >= total - 1}>
            下一组 ▶
          </button>
          <span className="b-level-tag" title="本视图只提供组级对应">
            组级对应
          </span>
        </div>
        <div className="b-bar-mid">{bilingualStore.groupProgressLabel()}</div>
        <div className="b-bar-right">
          <div className="b-mode">
            <button
              className={s.mode === 'rows' ? 'active' : ''}
              onClick={() => bilingualStore.setMode('rows')}
            >
              等高行
            </button>
            <button
              className={s.mode === 'columns' ? 'active' : ''}
              onClick={() => bilingualStore.setMode('columns')}
            >
              两栏联动
            </button>
          </div>
        </div>
      </div>
      {s.relocating && <div className="b-relocating">正在按新对齐重定位…</div>}
      {s.mode === 'rows' ? <RowsView /> : <ColumnsView />}
      <div className="b-foot">
        对齐版本 {s.align.version} · 原文 {s.srcBook?.edition} · 译文 {s.dstBook?.edition} ·
        组内进度仅定位辅助，不表示句级对应
      </div>
    </div>
  );
}
