import { useEffect, useRef } from 'react';
import { useBilingual } from '../../hooks/useBilingual';
import { bilingualStore } from '../../state/bilingualStore';
import { GroupSide } from './GroupSide';

/**
 * 等高行共同滚动：每组一行，左右内容在同一条水平带上共同滚动。
 * 短侧留白、长译撑高整行——直观，但短侧会留白。
 *
 * 共同滚动模式里不存在“另一栏主动滚动”，因此不会互相回授；
 * 程序滚动（按当前组定位）不反触联动。
 */
export function RowsView() {
  const s = useBilingual();
  const scrollRef = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const programmatic = useRef(false);
  const lastScrollGroup = useRef(-1);
  const initialScrolled = useRef(false);
  const index = s.index;
  const groups = index?.groups ?? [];

  /** 把共享容器滚到某组行（程序滚动，不反触联动）。 */
  const scrollToGroup = (gi: number) => {
    const box = scrollRef.current;
    if (!box || gi < 0) return;
    const el = box.querySelector<HTMLElement>(`[data-group-row="${gi}"]`);
    if (!el) return;
    const target = el.offsetTop - 8;
    if (Math.abs(box.scrollTop - target) < 2) return;
    programmatic.current = true;
    lastScrollGroup.current = gi;
    box.scrollTop = target;
    const t = setTimeout(() => {
      programmatic.current = false;
    }, 60);
    return () => clearTimeout(t);
  };

  // 只在“显式导航”（上一组/下一组/跳组/切模式）时滚到当前组行；
  // 用户自由滚动期间不吸附，避免与滚动打架。
  useEffect(() => {
    const req = s.pendingScroll.src;
    if (req) scrollToGroup(req.groupIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.pendingScroll.src?.token, s.alignGeneration]);

  // 首次进入时定位到（恢复的）当前组
  useEffect(() => {
    if (initialScrolled.current) return;
    if (s.currentGroupIndex >= 0) {
      scrollToGroup(s.currentGroupIndex);
      initialScrolled.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.currentGroupIndex, s.alignGeneration]);

  const onScroll = () => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const box = scrollRef.current;
      if (!box) return;
      const top = box.scrollTop + 6;
      const rows = box.querySelectorAll<HTMLElement>('[data-group-row]');
      let hit = -1;
      for (const el of rows) {
        if (el.offsetTop + el.offsetHeight > top) {
          hit = Number(el.dataset.groupRow);
          break;
        }
      }
      if (hit < 0 || hit === lastScrollGroup.current) return;
      lastScrollGroup.current = hit;
      // 程序滚动引起的不反触联动；用户主动滚动只更新当前组（共同滚动不转主控）
      const cause = programmatic.current ? 'programmatic' : 'user';
      bilingualStore.reportScroll('src', hit, { cause });
    });
  };

  if (!s.srcBook || !s.dstBook || !index) {
    return <div className="boot">正在载入双语图书…</div>;
  }

  const selSrc = (gi: number) =>
    gi === s.currentGroupIndex && s.anchorSide === 'src' ? s.anchorPara : null;
  const selDst = (gi: number) =>
    gi === s.currentGroupIndex && s.anchorSide === 'dst' ? s.anchorPara : null;

  return (
    <div className="bilingual rows">
      <div className="b-head">
        <span className="b-head-src">{s.srcBook.title}</span>
        <span className="b-head-dst">{s.dstBook.title}</span>
      </div>
      <div className="b-rows-scroll" ref={scrollRef} onScroll={onScroll}>
        {groups.map((g) => {
          const current = g.index === s.currentGroupIndex;
          const srcParas = bilingualStore.paragraphsOfGroup('src', g.index);
          const dstParas = bilingualStore.paragraphsOfGroup('dst', g.index);
          return (
            <div
              key={g.id}
              data-group-row={g.index}
              className={`b-row ${current ? 'current' : ''} ${
                srcParas.length === 0 || dstParas.length === 0 ? 'has-gap' : ''
              }`}
            >
              <div className="b-row-tag">
                组 {g.index + 1}
                {current && <span className="b-row-cur">当前</span>}
                {(srcParas.length === 0 || dstParas.length === 0) && (
                  <span className="b-row-gap">单侧缺口</span>
                )}
                {g.srcPresent.length > 1 || g.dstPresent.length > 1 ? (
                  <span className="b-row-kind">{g.srcPresent.length}→{g.dstPresent.length}</span>
                ) : null}
              </div>
              <div className="b-row-cols">
                <div className="b-cell src" style={{ fontSize: s.srcFontSize, lineHeight: s.lineHeight }}>
                  <GroupSide
                    side="src"
                    group={g}
                    paragraphs={srcParas}
                    selectedPara={selSrc(g.index)}
                    fontSize={s.srcFontSize}
                    lead={false}
                  />
                </div>
                <div className="b-cell dst" style={{ fontSize: s.dstFontSize, lineHeight: s.lineHeight }}>
                  <GroupSide
                    side="dst"
                    group={g}
                    paragraphs={dstParas}
                    selectedPara={selDst(g.index)}
                    fontSize={s.dstFontSize}
                    lead={false}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
