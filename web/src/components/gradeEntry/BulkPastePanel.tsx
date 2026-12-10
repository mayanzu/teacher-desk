import type { RefObject } from 'react';
import type { BulkMode, BulkPreview, BulkTarget, BulkTargetOption } from '../../lib/gradeEntry';

interface BulkPastePanelProps {
  panelRef: RefObject<HTMLElement | null>;
  targets: BulkTargetOption[];
  target: BulkTarget;
  mode: BulkMode;
  text: string;
  preview: BulkPreview | null;
  canOrderPaste: boolean;
  saving: boolean;
  onTargetChange: (target: BulkTarget) => void;
  onModeChange: (mode: BulkMode) => void;
  onTextChange: (text: string) => void;
  onClose: () => void;
  onApply: () => void;
}

/** 从 Excel 批量粘贴一列成绩的面板：选列 → 选匹配方式 → 粘贴 → 预览 → 填入。 */
export function BulkPastePanel({
  panelRef,
  targets,
  target,
  mode,
  text,
  preview,
  canOrderPaste,
  saving,
  onTargetChange,
  onModeChange,
  onTextChange,
  onClose,
  onApply,
}: BulkPastePanelProps) {
  return (
    <section ref={panelRef} id="grade-bulk-panel" className="ge-bulk" aria-label="批量粘贴成绩">
      <div className="ge-bulk-head">
        <div>
          <strong>批量粘贴成绩</strong>
          <span className="ge-bulk-sub">一次填一列，可反复粘贴</span>
        </div>
        <button className="ge-bulk-close" type="button" aria-label="关闭批量粘贴" onClick={onClose}>×</button>
      </div>
      <p className="ge-bulk-hint">
        从 Excel 复制「学号/姓名 + 成绩」两列粘贴；只有一列纯分数时选“按表格顺序”。已设置缺考、舞弊或缓考备注的学生会自动跳过。
      </p>
      <div className="ge-bulk-controls">
        <label className="ge-bulk-target">
          <span>录入列</span>
          <select
            className="ge-input"
            value={target}
            onChange={(event) => onTargetChange(event.target.value as BulkTarget)}
          >
            {targets.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
        </label>
        <div className="ge-bulk-modes" role="group" aria-label="粘贴匹配方式">
          <label>
            <input
              type="radio"
              name="grade-bulk-mode"
              checked={mode === 'match'}
              onChange={() => onModeChange('match')}
            />
            按学号/姓名匹配
          </label>
          <label className={canOrderPaste ? '' : 'is-disabled'}>
            <input
              type="radio"
              name="grade-bulk-mode"
              checked={mode === 'order'}
              disabled={!canOrderPaste}
              onChange={() => onModeChange('order')}
            />
            按表格顺序
          </label>
        </div>
      </div>
      {mode === 'order' && (
        <p className="ge-bulk-note">
          {canOrderPaste
            ? '按当前表格从上到下的顺序对应粘贴行，请确认 Excel 行序与表格一致。'
            : '有查找或“只看未完成”筛选时不能按顺序填入，请先清除筛选。'}
        </p>
      )}
      <textarea
        className="ge-input ge-bulk-text"
        rows={5}
        spellCheck={false}
        value={text}
        placeholder={'2501011232\t80\n2501011233\t90'}
        aria-label="批量粘贴内容"
        onChange={(event) => onTextChange(event.target.value)}
      />
      {preview && (
        <div className="ge-bulk-preview">
          <div className="ge-bulk-stats">
            <span className={preview.matches.length ? 'is-ok' : ''}>匹配 {preview.matches.length} 人</span>
            {preview.overwrite > 0 && <span className="is-warn">覆盖已有 {preview.overwrite} 人</span>}
            {preview.locked > 0 && <span>跳过备注 {preview.locked} 人</span>}
            {preview.issues.length > 0 && <span className="is-error">异常 {preview.issues.length} 行</span>}
          </div>
          {preview.issues.length > 0 && (
            <ul className="ge-bulk-issues">
              {preview.issues.slice(0, 4).map((issue) => (
                <li key={`${issue.line}-${issue.text}`}>
                  第 {issue.line} 行：{issue.reason}
                </li>
              ))}
              {preview.issues.length > 4 && (
                <li>还有 {preview.issues.length - 4} 行未显示…</li>
              )}
            </ul>
          )}
        </div>
      )}
      <div className="ge-bulk-actions">
        <button className="kbtn ghost" type="button" disabled={saving} onClick={onClose}>取消</button>
        <button
          className="kbtn primary"
          type="button"
          disabled={saving || !preview?.matches.length}
          onClick={onApply}
        >
          {preview?.matches.length ? `填入 ${preview.matches.length} 人` : '填入表格'}
        </button>
      </div>
    </section>
  );
}
