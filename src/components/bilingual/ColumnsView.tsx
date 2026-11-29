import { useEffect, useRef } from 'react';
import { useBilingual } from '../../hooks/useBilingual';
import { bilingualStore, type BilingualSide } from '../../state/bilingualStore';
import { GroupSide } from './GroupSide';

/**
 * 两栏独排、按当前组联动：两栏各自滚动。
 *  - 主动滚动某一栏 ⇒ 该栏成为主控，另一栏按当前组定位（组级）；
 *  - 由联动发起的程序滚动不反触联动（不来回拉扯）。
 *
 * 紧凑，但需要“组内定位 + 回授控制”：这里用 token + programmatic 标记实现。
 */
function Column({
  side,
  widthPct,
}: {
  side: BilingualSide;
  widthPct: number;
}) {
  const s = useBilingual();
  const scrollRef = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const programmatic = useRef(false);
  const progTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastGroupSeen = useRef(-1);
  const index = s.index;
  const groups = index?.groups ?? [];
  const book = side === 'src' ? s.srcBook : s.dstBook;
  const fontSize = side === 'src' ? s.srcFontSize : s.dstFontSize;

  /** 把该栏滚到某组/某段；标记为程序滚动，完成后回执 token。 */
  const doScroll = (req: NonNullable<typeof s.pendingScroll.src>) => {
    const box = scrollRef.current;
    if (!box) return;
    const row = box.querySelector<HTMLElement>(`[data-group-block="${req.groupIndex}"]`);
    if (!row) {
      bilingualStore.ackScroll(side, req.token);
      return;
    }
    let targetTop = row.offsetTop - 6;
    if (req.target.kind === 'para') {
      const paraEl = row.querySelector<HTMLElement>(`[data-para="${req.target.para}"]`);
      if (paraEl) targetTop = row.offsetTop + paraEl.offsetTop - 6;
    }
    if (Math.abs(box.scrollTop - targetTop) < 2) {
      bilingualStore.ackScroll(side, req.token);
      return;
    }
    programmatic.current = true;
    if (progTimer.current) clearTimeout(progTimer.current);
    box.scrollTop = targetTop;
    lastGroupSeen.current = req.groupIndex;
    progTimer.current = setTimeout(() => {
      programmatic.current = false;
      bilingualStore.ackScroll(side, req.token);
    }, 80);
  };

  // 响应联动请求（含过期 token 的丢弃由 store 判定）
  useEffect(() => {
    const req = s.pendingScroll[side];
    if (req) doScroll(req);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.pendingScroll[side]?.token, s.alignGeneration, s.mode]);

  // 切模式/换字体等导致本栏尺寸变化时，保持当前组可见
  useEffect(() => {
    if (!programmatic.current && s.currentGroupIndex >= 0) {
      const box = scrollRef.current;
      if (!box) return;
      const row = box.querySelector<HTMLElement>(`[data-group-block="${s.currentGroupIndex}"]`);
      if (!row) return;
      const within = row.offsetTop - 6;
      if (Math.abs(box.scrollTop - within) > row.offsetHeight) box.scrollTop = within;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontSize, s.lineHeight, widthPct]);

  const onScroll = () => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const box = scrollRef.current;
      if (!box) return;
      if (programmatic.current) return; // 程序滚动不反触联动
      const top = box.scrollTop + 8;
      const blocks = box.querySelectorAll<HTMLElement>('[data-group-block]');
      let hit = -1;
      for (const el of blocks) {
        if (el.offsetTop + el.offsetHeight > top) {
          hit = Number(el.dataset.groupBlock);
          break;
        }
      }
      if (hit < 0 || hit === lastGroupSeen.current) return;
      lastGroupSeen.current = hit;
      bilingualStore.reportScroll(side, hit, { cause: 'user' });
    });
  };

  const sel = (gi: number) =>
    gi === s.currentGroupIndex && s.anchorSide === side ? s.anchorPara : null;

  return (
    <div className="b-col" style={{ flexBasis: `${widthPct}%` }}>
      <div className="b-col-head">
        <span>{side === 'src' ? s.srcBook?.title : s.dstBook?.title}</span>
        {s.leadSide === side && s.mode === 'columns' && <span className="b-lead-tag">主控</span>}
        <span className="b-col-size">{fontSize}px</span>
      </div>
      <div
        className="b-col-scroll"
        ref={scrollRef}
        onScroll={onScroll}
        style={{ fontSize, lineHeight: s.lineHeight }}
      >
        {groups.map((g) => {
          const paras = book ? bilingualStore.paragraphsOfGroup(side, g.index) : [];
          const current = g.index === s.currentGroupIndex;
          return (
            <div
              key={g.id}
              data-group-block={g.index}
              className={`b-col-group ${current ? 'current' : ''}`}
            >
              <div className="b-col-group-tag">
                组 {g.index + 1}
                {current && <span className="b-row-cur">当前</span>}
              </div>
              <GroupSide
                side={side}
                group={g}
                paragraphs={paras}
                selectedPara={sel(g.index)}
                fontSize={fontSize}
                lead={current && s.leadSide === side}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ColumnsView() {
  const s = useBilingual();
  if (!s.srcBook || !s.dstBook || !s.index) {
    return <div className="boot">正在载入双语图书…</div>;
  }
  const leftPct = Math.round(s.srcWidthRatio * 100);
  return (
    <div className="bilingual columns">
      <Column side="src" widthPct={leftPct} />
      <div className="b-col-divider" />
      <Column side="dst" widthPct={100 - leftPct} />
    </div>
  );
}
