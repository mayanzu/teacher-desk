import { memo } from 'react';
import {
  FIVE,
  REMARKS,
  isInvalidScore,
  remarkLabel,
  representativeOf,
  valueLabel,
  type ScoreKey,
} from '../../lib/gradeEntry';
import type { GradeEntryColumns, GradeEntryStudent } from '../../types';

interface GradeRowProps {
  row: GradeEntryStudent;
  columns: GradeEntryColumns;
  visibleKeys: readonly ScoreKey[];
  saving: boolean;
  onScoreChange: (studentId: string, key: ScoreKey, value: string) => void;
  onTotalChange: (studentId: string, value: string) => void;
  onRemarkChange: (studentId: string, value: string, select: HTMLSelectElement) => void;
  onNoteChange: (studentId: string, value: string) => void;
  onScoreKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
  onCellPaste: (event: React.ClipboardEvent<HTMLElement>) => void;
}

/**
 * 行级 memo（review R14）：改一个单元格只重渲染这一行。
 * 父组件传进来的回调全部是稳定引用，行对象未变时 React 直接跳过整行。
 */
export const GradeRow = memo(function GradeRow({
  row,
  columns,
  visibleKeys,
  saving,
  onScoreChange,
  onTotalChange,
  onRemarkChange,
  onNoteChange,
  onScoreKeyDown,
  onCellPaste,
}: GradeRowProps) {
  const locked = Boolean(String(row.bz || '').split(',')[0]);
  const remark = remarkLabel(row.bz);

  return (
    <tr>
      <td>{row.index}</td>
      <td className="ge-name">{row.name}</td>
      <td className="ge-id">{row.studentId}</td>
      <td className="ge-class" title={row.className}>{row.className}</td>
      {visibleKeys.map((key) => {
        const meta = columns[key];
        const invalidCell = isInvalidScore(row[key]);
        if (meta.format === '02') {
          return (
            <td key={key}>
              <select
                className="ge-input"
                aria-label={`${row.name} ${meta.label}`}
                data-score-key={key}
                value={valueLabel(row[key])}
                disabled={locked || saving}
                onKeyDown={onScoreKeyDown}
                onPaste={onCellPaste}
                onChange={(event) => onScoreChange(row.studentId, key, representativeOf(event.target.value))}
              >
                <option value="">—</option>
                {FIVE.map((item) => <option key={item.label} value={item.label}>{item.label}</option>)}
              </select>
            </td>
          );
        }
        return (
          <td key={key}>
            <input
              className={'ge-input' + (invalidCell ? ' is-invalid' : '')}
              inputMode="decimal"
              aria-label={`${row.name} ${meta.label}`}
              aria-invalid={invalidCell || undefined}
              data-score-key={key}
              value={row[key]}
              disabled={locked || saving}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={onScoreKeyDown}
              onPaste={onCellPaste}
              onChange={(event) => onScoreChange(row.studentId, key, event.target.value)}
            />
          </td>
        );
      })}
      <td className="ge-total">
        {remark ? (
          <strong>{remark}</strong>
        ) : columns.zhcj.only ? (
          columns.zhcj.format === '02' ? (
            <select
              className="ge-input"
              aria-label={`${row.name} 综合成绩`}
              data-score-key="zhcj"
              value={valueLabel(row.zhcj)}
              disabled={locked || saving}
              onKeyDown={onScoreKeyDown}
              onPaste={onCellPaste}
              onChange={(event) => onTotalChange(row.studentId, representativeOf(event.target.value))}
            >
              <option value="">—</option>
              {FIVE.map((item) => <option key={item.label} value={item.label}>{item.label}</option>)}
            </select>
          ) : (
            <input
              className="ge-input"
              inputMode="decimal"
              aria-label={`${row.name} 综合成绩`}
              data-score-key="zhcj"
              value={row.zhcj}
              disabled={locked || saving}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={onScoreKeyDown}
              onPaste={onCellPaste}
              onChange={(event) => onTotalChange(row.studentId, event.target.value)}
            />
          )
        ) : (
          <strong>{row.zhcj || '—'}</strong>
        )}
      </td>
      <td>
        <select
          className="ge-input ge-remark"
          aria-label={`${row.name} 备注`}
          value={row.bz}
          disabled={saving}
          onChange={(event) => onRemarkChange(row.studentId, event.target.value, event.currentTarget)}
        >
          {REMARKS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </td>
      <td>
        <input
          className="ge-input ge-note"
          aria-label={`${row.name} 说明`}
          value={row.bz1}
          disabled={saving}
          onChange={(event) => onNoteChange(row.studentId, event.target.value)}
        />
      </td>
    </tr>
  );
});
