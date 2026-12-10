import { XIcon } from '../Icons';
import { useDialog } from '../../lib/useDialog';
import { bandFor, keyOf, typeLabel } from '../../lib/internship';
import type { InternshipGradeData, InternshipGradeItem } from '../../types';

export interface InternshipGradeStats {
  count: number;
  average: number | null;
  distribution: Record<string, number>;
}

interface InternshipGradeDialogProps {
  open: boolean;
  grade: InternshipGradeData | null;
  stats: InternshipGradeStats;
  onClose: () => void;
  onUpdate: (key: string, patch: Partial<Pick<InternshipGradeItem, 'score' | 'comment'>>) => void;
  onExport: () => void;
}

/** 自动批阅结果弹窗：可改建议分与评语，已写回原版的记录锁定。 */
export function InternshipGradeDialog({ open, grade, stats, onClose, onUpdate, onExport }: InternshipGradeDialogProps) {
  const ref = useDialog(open && Boolean(grade), onClose);

  return (
    <dialog ref={ref} className="internship-modal internship-grade-modal" aria-labelledby="internship-grade-title">
      {grade && (
        <div className="internship-modal-card internship-grade-card" role="document">
          <div className="internship-modal-head">
            <div>
              <p className="section-kicker">自动批阅 · 直接写回原版</p>
              <h2 id="internship-grade-title">批阅结果</h2>
            </div>
            <button className="icon-button" type="button" aria-label="关闭" onClick={onClose}>
              <XIcon aria-hidden="true" />
            </button>
          </div>

          <div className="internship-grade-summary">
            <div><span>已写回</span><b>{grade.submitted ?? 0}</b></div>
            <div><span>平均分</span><b>{stats.average ?? '—'}</b></div>
            <div><span>优秀</span><b>{stats.distribution['优秀'] || 0}</b></div>
            <div><span>良好</span><b>{stats.distribution['良好'] || 0}</b></div>
            <div><span>中等 / 及格</span><b>{(stats.distribution['中等'] || 0) + (stats.distribution['及格'] || 0)}</b></div>
            {(grade.submitFailed ?? 0) > 0 && <div className="is-danger"><span>写回失败</span><b>{grade.submitFailed}</b></div>}
            {grade.skipped > 0 && <div className="is-muted"><span>原版已评</span><b>{grade.skipped}</b></div>}
            {(grade.submitSkipped ?? 0) > 0 && <div className="is-muted"><span>未写回</span><b>{grade.submitSkipped}</b></div>}
          </div>

          {(grade.note || grade.failed > 0) && (
            <p className="notice-bar internship-note" role="status">
              <b>批阅提示</b>{grade.note || `${grade.failed} 条正文读取失败，已跳过。`}
            </p>
          )}

          <p className="internship-grade-hint">
            已按建议直接提交到原版教务；提交成功的记录已锁定，不会重复提交。分数按正文表现生成，有材料最低 80 分。
            {grade.skipped > 0 && ` 原版已评阅 ${grade.skipped} 条未覆盖。`}
            {(grade.submitFailed ?? 0) > 0 && ' 写回失败的记录仍为待评阅，再点一次“重新批阅并写回”即可重试。'}
          </p>

          <div className="internship-grade-list">
            {grade.items.length === 0 ? (
              <p className="internship-empty-body">没有需要自动批阅的记录。</p>
            ) : grade.items.map((item) => {
              const key = keyOf(item);
              const locked = item.writeBack?.status === 'submitted';
              return (
                <article
                  className={`internship-grade-row${locked ? ' is-submitted' : ''}${item.writeBack?.status === 'failed' ? ' is-writeback-failed' : ''}`}
                  key={key}
                >
                  <div className="internship-grade-row-head">
                    <span className={`internship-type is-${item.type}`}>{typeLabel(item.type)}</span>
                    <b>{item.name}</b>
                    <span className="internship-mono">{item.studentId}</span>
                    <span className="internship-grade-title" title={item.title}>{item.title || '—'}</span>
                    <label className="internship-grade-score">
                      <span>{locked ? '已写回' : '建议分'}</span>
                      <input
                        type="number"
                        min={80}
                        max={100}
                        step={1}
                        value={item.score ?? ''}
                        readOnly={locked}
                        onChange={(event) => {
                          const raw = event.target.value;
                          if (raw === '') {
                            onUpdate(key, { score: null });
                            return;
                          }
                          const score = Number(raw);
                          if (Number.isFinite(score)) onUpdate(key, { score });
                        }}
                        onBlur={() => {
                          if (item.score !== null && !locked) {
                            onUpdate(key, { score: Math.max(80, Math.min(100, item.score)) });
                          }
                        }}
                      />
                    </label>
                    <span className={'internship-band is-' + bandFor(item.score)}>{bandFor(item.score)}</span>
                  </div>
                  {item.writeBack && (
                    <p className={`internship-writeback is-${item.writeBack.status}`}>
                      {item.writeBack.status === 'submitted'
                        ? `已提交到原版评阅 · ${item.writeBack.score ?? item.score ?? '—'} 分`
                        : item.writeBack.status === 'failed'
                          ? `写回失败：${item.writeBack.error || '原版未确认'}`
                          : `未写回：${item.writeBack.reason || '不满足写回条件'}`}
                    </p>
                  )}
                  {item.error && <p className="internship-grade-error">{item.error}</p>}
                  <textarea
                    className={`internship-grade-comment${locked ? ' is-locked' : ''}`}
                    rows={3}
                    readOnly={locked}
                    value={item.comment}
                    onChange={(event) => onUpdate(key, { comment: event.target.value })}
                    aria-label={`${item.name}的评语`}
                  />
                  <div className="internship-grade-meta">
                    {'metrics' in item && item.metrics ? (
                      <>
                        <span>正文 {item.metrics.length} 字</span>
                        <span>具体性 {item.metrics.specificity}/6</span>
                        <span>反思 {item.metrics.reflection}/5</span>
                        {item.metrics.repetition > 0 && <span>重复度 {Math.round(item.metrics.repetition * 100)}%</span>}
                      </>
                    ) : null}
                    {item.reasons?.map((reason) => <span key={reason}>{reason}</span>)}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="internship-modal-foot">
            <span>提交成功的分数和评语已写入原版；失败记录可再次点击“重新批阅并写回”重试。</span>
            <div className="internship-grade-actions">
              <button className="kbtn" type="button" onClick={onExport} disabled={!grade.items.length}>
                导出 CSV
              </button>
              <button className="kbtn is-primary" type="button" onClick={onClose}>完成</button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
