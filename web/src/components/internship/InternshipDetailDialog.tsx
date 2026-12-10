import { XIcon } from '../Icons';
import { ErrorState, LoadingState } from '../StateViews';
import { useDialog } from '../../lib/useDialog';
import { dateText, keyOf, reviewTimeText, typeLabel } from '../../lib/internship';
import type { InternshipGradeItem, InternshipLogItem } from '../../types';

export interface InternshipDetailState {
  item: InternshipLogItem;
  loading: boolean;
  error: string;
  content: string;
  note: string;
}

interface InternshipDetailDialogProps {
  detail: InternshipDetailState | null;
  /** 自动批阅给出的建议（若有），在正文上方展示。 */
  suggestion?: InternshipGradeItem;
  onClose: () => void;
  onRetry: (item: InternshipLogItem) => void;
}

/** 实习周志正文弹窗：用原生 <dialog> 承载，Esc 与焦点管理由浏览器负责。 */
export function InternshipDetailDialog({ detail, suggestion, onClose, onRetry }: InternshipDetailDialogProps) {
  const ref = useDialog(Boolean(detail), onClose);
  const item = detail?.item;

  return (
    <dialog ref={ref} className="internship-modal" aria-labelledby="internship-detail-title">
      <div className="internship-modal-card" role="document">
        <div className="internship-modal-head">
          <div>
            {item && <span className={`internship-type is-${item.type}`}>{typeLabel(item.type)}</span>}
            <h2 id="internship-detail-title">{item?.title || '实习日志'}</h2>
          </div>
          <button className="icon-button" type="button" aria-label="关闭" onClick={onClose}>
            <XIcon aria-hidden="true" />
          </button>
        </div>
        {item && (
          <div className="internship-detail-meta">
            <span>{item.name} · {item.studentId}</span>
            <span>{dateText(item)}</span>
            {item.reviewed && <span>已评阅{item.score !== null ? ` · ${item.score} 分` : ''}</span>}
            {item.reviewedAt && <span>{reviewTimeText(item.reviewedAt)}</span>}
          </div>
        )}
        {item?.comment && (
          <div className="internship-detail-comment">
            <b>原版评语</b>
            <p>{item.comment}</p>
          </div>
        )}
        {item && suggestion && keyOf(suggestion) === keyOf(item) && (
          <div className="internship-detail-comment is-suggestion">
            <b>{suggestion.writeBack?.status === 'submitted' ? '已写回原版' : '自动批阅结果'} · {suggestion.score ?? '—'} 分</b>
            <p>{suggestion.comment}</p>
          </div>
        )}
        <div className="internship-detail-body">
          {detail?.loading && <LoadingState message="正在读取正文…" />}
          {detail && !detail.loading && detail.error && (
            <ErrorState title="正文读取失败" message={detail.error} onRetry={() => onRetry(detail.item)} />
          )}
          {detail && !detail.loading && !detail.error && (
            detail.content
              ? <pre>{detail.content}</pre>
              : <p className="internship-empty-body">{detail.note || '这条记录没有可读取的正文。'}</p>
          )}
        </div>
        <div className="internship-modal-foot">
          <span>正文来自原版教务系统</span>
          <button className="kbtn" type="button" onClick={onClose}>关闭</button>
        </div>
      </div>
    </dialog>
  );
}
