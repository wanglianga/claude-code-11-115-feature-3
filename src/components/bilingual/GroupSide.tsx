import type { BookParagraph, ResolvedGroup } from '../../types';
import { bilingualStore, type BilingualSide } from '../../state/bilingualStore';

/**
 * 一组某一侧的段落渲染。缺口（本侧无段落）时显示占位，绝不借用相邻段。
 * 段落可点击：主动选中 → 另一边定位对应组（组级）。
 */
export function GroupSide({
  side,
  group,
  paragraphs,
  selectedPara,
  fontSize,
  lead,
}: {
  side: BilingualSide;
  group: ResolvedGroup;
  paragraphs: BookParagraph[];
  /** 当前组中该侧被主动选中的段落号；非当前组或非该侧为 null */
  selectedPara: number | null;
  fontSize: number;
  /** columns 模式下该侧是否为主控栏 */
  lead: boolean;
}) {
  const missing = side === 'src' ? group.srcMissing : group.dstMissing;
  const isGap = paragraphs.length === 0;

  if (isGap) {
    const declaredEmpty = side === 'src' ? group.declaredSrc.length === 0 : group.declaredDst.length === 0;
    return (
      <div className="b-gap" data-side={side}>
        <span className="b-gap-tag">{side === 'src' ? '原文' : '译文'}缺口</span>
        <span className="b-gap-text">
          {declaredEmpty ? '本组无对应段落（单侧缺失），保留缺口、不借用相邻段' : '本组段落不在当前版本'}
        </span>
      </div>
    );
  }

  return (
    <div className="b-paras" data-side={side}>
      {lead && <span className="b-lead-tag">主控</span>}
      {paragraphs.map((p) => {
        const selected = selectedPara === p.n;
        const isHeading = p.type === 'heading';
        return (
          <div
            key={p.n}
            data-para={p.n}
            data-side={side}
            className={`b-para ${isHeading ? 'heading' : ''} ${selected ? 'selected' : ''}`}
            style={isHeading ? { fontSize: Math.round(fontSize * 1.18) } : undefined}
            onClick={() => bilingualStore.selectParagraph(side, p.n)}
            title={`段 ${p.n} · 点击定位对应组（组级）`}
          >
            {p.text === '' ? ' ' : p.text}
          </div>
        );
      })}
      {missing.length > 0 && (
        <div className="b-missing-note">本组另有段 {missing.join('、')} 在当前版本缺失，显示为缺口</div>
      )}
    </div>
  );
}
