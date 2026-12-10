import { memo } from 'react';
import { dateText, keyOf, typeLabel } from '../../lib/internship';
import type { InternshipGradeItem, InternshipLogItem } from '../../types';

interface InternshipRowProps {
  item: InternshipLogItem;
  suggestion?: InternshipGradeItem;
  onOpenDetail: (item: InternshipLogItem) => void;
  onOpenGrade: () => void;
}

/** 行级 memo：筛选、批阅结果变化都只会重渲染受影响的行。 */
const InternshipRow = memo(function InternshipRow({ item, suggestion, onOpenDetail, onOpenGrade }: InternshipRowProps) {
  return (
    <tr>
      <td><span className={`internship-type is-${item.type}`}>{typeLabel(item.type)}</span></td>
      <td className="internship-mono">{item.studentId}</td>
      <td className="internship-name">{item.name}</td>
      <td>
        <span className="internship-title-cell" title={item.title}>{item.title || '—'}</span>
        {item.logCount !== null && <small>已提交 {item.logCount} 篇</small>}
      </td>
      <td>
        <span className="internship-company">{item.company || '—'}</span>
        {item.position && <small>{item.position}</small>}
      </td>
      <td>{dateText(item)}</td>
      <td>
        <div className="internship-review-stack">
          {item.reviewed ? (
            <span className="internship-review is-done">已评阅{item.score !== null ? ` · ${item.score}` : ''}</span>
          ) : (
            <span className="internship-review is-pending">未评阅</span>
          )}
          {suggestion && !item.reviewed && (
            <button
              className="internship-suggestion"
              type="button"
              title={suggestion.comment}
              onClick={onOpenGrade}
            >
              {suggestion.writeBack?.status === 'failed'
                ? `写回失败 ${suggestion.score ?? '—'} 分`
                : suggestion.writeBack?.status === 'skipped'
                  ? `未写回 ${suggestion.score ?? '—'} 分`
                  : `建议 ${suggestion.score ?? '—'} 分`}
            </button>
          )}
        </div>
      </td>
      <td>
        <button className="internship-detail-btn" type="button" onClick={() => onOpenDetail(item)}>
          查看正文
        </button>
      </td>
    </tr>
  );
});

interface InternshipTableProps {
  items: InternshipLogItem[];
  gradeMap: Map<string, InternshipGradeItem>;
  onOpenDetail: (item: InternshipLogItem) => void;
  onOpenGrade: () => void;
}

export function InternshipTable({ items, gradeMap, onOpenDetail, onOpenGrade }: InternshipTableProps) {
  return (
    <div className="internship-table-frame">
      {/* 滚动外框：限高 + 吸顶表头 + 键盘可横向滚动，长表滚到底也看得见列名 */}
      <div
        className="table-skeleton internship-table-wrap"
        role="region"
        aria-label="实习周志表格，可滚动查看"
        tabIndex={0}
      >
        <table className="data-table internship-table">
          <thead>
            <tr>
              <th scope="col">类型</th>
              <th scope="col">学号</th>
              <th scope="col">姓名</th>
              <th scope="col">标题</th>
              <th scope="col">实习基地 / 岗位</th>
              <th scope="col">日期</th>
              <th scope="col">评阅</th>
              <th scope="col"><span className="visually-hidden">操作</span></th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <InternshipRow
                key={keyOf(item)}
                item={item}
                suggestion={gradeMap.get(keyOf(item))}
                onOpenDetail={onOpenDetail}
                onOpenGrade={onOpenGrade}
              />
            ))}
          </tbody>
        </table>
      </div>
      {/* 来源说明放在滚动区之外：否则横向滚动时它跟着表格一起走，读起来很怪 */}
      <p className="internship-footnote">数据来源：原版教务系统「实习指导 → 实习过程」。一键批阅会把分数和评语直接写回原版评阅；已评阅记录不会覆盖。</p>
    </div>
  );
}
