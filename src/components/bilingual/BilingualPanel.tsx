import { useRef } from 'react';
import { useBilingual } from '../../hooks/useBilingual';
import { bilingualStore } from '../../state/bilingualStore';

/**
 * 双语设置 / 对齐管理：
 *  - 单独调两侧字号（只影响该侧，当前组不变、不串组）
 *  - 两栏宽度比例、互换栏宽
 *  - 替换译文（v2 删段版）、载入冲突对齐样本
 *  - 显示对齐校验结论（冲突会在此如实列出，且不擅自应用）
 */
export function BilingualPanel() {
  const s = useBilingual();
  const fileRef = useRef<HTMLInputElement>(null);

  const onAlignFile = async (f: File) => {
    try {
      await bilingualStore.applyAlignment(JSON.parse(await f.text()));
    } catch (e) {
      bilingualStore.notify(`读取对齐文件失败：${e instanceof Error ? e.message : String(e)}`, 'warn');
    }
  };
  const onDstFile = async (f: File) => {
    try {
      await bilingualStore.applyDstBook(JSON.parse(await f.text()));
    } catch (e) {
      bilingualStore.notify(`读取译文文件失败：${e instanceof Error ? e.message : String(e)}`, 'warn');
    }
  };

  const v = s.validation;

  return (
    <div className="panel">
      <h2>双语并排</h2>
      {s.srcBook && s.dstBook && (
        <p className="current-book">
          原文：《{s.srcBook.title}》{s.srcBook.edition} · 译文：《{s.dstBook.title}》{s.dstBook.edition}
          {s.align && ` · 对齐 ${s.align.version}`}
        </p>
      )}

      <fieldset className="b-field-group">
        <legend>字号（单侧）</legend>
        <label className="field">
          <span>
            原文：<b>{s.srcFontSize}px</b>
          </span>
          <input
            type="range" min={12} max={34} step={1}
            value={s.srcFontSize}
            onChange={(e) => bilingualStore.setFontSize('src', Number(e.target.value))}
          />
        </label>
        <label className="field">
          <span>
            译文：<b>{s.dstFontSize}px</b>
          </span>
          <input
            type="range" min={12} max={34} step={1}
            value={s.dstFontSize}
            onChange={(e) => bilingualStore.setFontSize('dst', Number(e.target.value))}
          />
        </label>
        <label className="field">
          <span>
            行距：<b>{s.lineHeight.toFixed(2)}×</b>
          </span>
          <input
            type="range" min={1.2} max={2.4} step={0.05}
            value={s.lineHeight}
            onChange={(e) => bilingualStore.setLineHeight(Number(e.target.value))}
          />
        </label>
      </fieldset>

      <fieldset className="b-field-group">
        <legend>两栏宽度（两栏联动模式）</legend>
        <label className="field">
          <span>
            原文占比：<b>{Math.round(s.srcWidthRatio * 100)}%</b>
          </span>
          <input
            type="range" min={25} max={75} step={5}
            value={Math.round(s.srcWidthRatio * 100)}
            onChange={(e) => bilingualStore.setSrcWidthRatio(Number(e.target.value) / 100)}
          />
        </label>
        <button onClick={() => bilingualStore.swapColumns()}>互换栏宽</button>
      </fieldset>

      <fieldset className="b-field-group">
        <legend>替换 / 对齐</legend>
        <div className="import-samples">
          <button onClick={() => void bilingualStore.loadDstV2()}>载入译文 v2（删译段版）</button>
          <button onClick={() => void bilingualStore.loadConflictSample()}>载入冲突对齐样本</button>
        </div>
        <label className="field">
          <span>导入对齐 JSON</span>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onAlignFile(f);
              e.target.value = '';
            }}
          />
        </label>
        <label className="field">
          <span>导入译文 JSON（替换译文）</span>
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onDstFile(f);
              e.target.value = '';
            }}
          />
        </label>
      </fieldset>

      {v && (
        <fieldset className="b-field-group">
          <legend>对齐校验</legend>
          {v.ok ? (
            <p className="hint ok">
              对齐有效：{v.index?.groups.length ?? 0} 组。
              {v.notes.length > 0 && ' 说明：'}
            </p>
          ) : (
            <p className="hint warn">
              <b>对齐冲突，未应用（不擅自选择）：</b>
            </p>
          )}
          {!v.ok && (
            <ul className="b-errors">
              {v.errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          )}
          {v.notes.length > 0 && (
            <ul className="b-notes">
              {v.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
        </fieldset>
      )}

      <p className="hint">
        规则：对齐只声明“组级”对应（每组列双方连续段，可一对多或单侧缺失）。
        同侧段不得入多组、组序两侧一致；冲突先报错、不擅选。
        组内进度仅作定位辅助，不表示句级对应。改对齐时受影响位置先标“待重定位”，
        旧回调不会把视图拉回旧组；保存两书版本、对齐版本与当前组。
      </p>
    </div>
  );
}
