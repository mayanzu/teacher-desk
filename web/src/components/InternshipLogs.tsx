import { useEffect, useMemo, useState } from 'react';
import { api, errorMessage, isUnauthorized, readApiCache } from '../api';
import { useRefreshConsumer, useRefreshRequest } from '../lib/useRefreshRequest';
import { Award, RefreshCw, XIcon } from './Icons';
import { EmptyState, ErrorState, LoadingState } from './StateViews';
import type {
  InternshipGradeData,
  InternshipGradeItem,
  InternshipLogItem,
  InternshipLogsData,
  InternshipLogType,
} from '../types';

const TYPES: Record<InternshipLogType, { label: string }> = {
  weekly: { label: '周总结' },
  monthly: { label: '月总结' },
  daily: { label: '实习日志' },
};

interface InternshipLogsProps {
  term: string;
  onUnauthorized: () => void;
}

interface DetailState {
  item: InternshipLogItem;
  loading: boolean;
  error: string;
  content: string;
  note: string;
}

function typeLabel(type: InternshipLogType): string {
  return TYPES[type]?.label || type;
}

function keyOf(item: Pick<InternshipLogItem, 'type' | 'id'>): string {
  return `${item.type}:${item.id}`;
}

function bandFor(score: number | null): string {
  if (score === null) return '未评分';
  if (score >= 90) return '优秀';
  if (score >= 80) return '良好';
  if (score >= 70) return '中等';
  return '及格';
}

function dateText(item: InternshipLogItem): string {
  if (item.period) return item.period;
  return item.submittedAt || '—';
}

function reviewTimeText(value: string | null): string {
  if (!value) return '';
  if (!value.includes('T')) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).replaceAll('/', '-');
}

function csvCell(value: unknown): string {
  let text = String(value ?? '').replace(/\r?\n/g, ' ');
  if (!/^-?\d+(?:\.\d+)?$/.test(text) && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function exportCsv(items: Array<InternshipLogItem | InternshipGradeItem>, filename: string): void {
  const header = ['类型', '学号', '姓名', '标题', '实习基地', '岗位', '日期', '提交时间', '评阅状态', '分数', '评价时间', '评语'];
  const body = items.map((item) => [
    typeLabel(item.type),
    item.studentId,
    item.name,
    item.title,
    item.company,
    item.position,
    item.period || '',
    item.submittedAt || '',
    item.reviewed ? '已评阅' : '未评阅',
    item.score ?? '',
    item.reviewedAt || '',
    item.comment || '',
  ]);
  const csv = '\uFEFF' + [header.map(csvCell).join(','), ...body.map((row) => row.map(csvCell).join(','))].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function InternshipLogs({ term, onUnauthorized }: InternshipLogsProps) {
  const cached = readApiCache<InternshipLogsData>('internship/logs', term);
  const [data, setData] = useState<InternshipLogsData | undefined>(cached);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | InternshipLogType>('all');
  const [query, setQuery] = useState('');
  const [onlyUnreviewed, setOnlyUnreviewed] = useState(false);
  const [detail, setDetail] = useState<DetailState | null>(null);
  const [grade, setGrade] = useState<InternshipGradeData | null>(null);
  const [gradeOpen, setGradeOpen] = useState(false);
  const [grading, setGrading] = useState(false);
  const [gradeError, setGradeError] = useState('');
  const { token, requestRefresh } = useRefreshRequest(`internship:${term}`);
  const { forceFor } = useRefreshConsumer();

  useEffect(() => {
    let cancelled = false;
    const force = forceFor(token);
    const snapshot = readApiCache<InternshipLogsData>('internship/logs', term);
    setLoading(force || !snapshot);
    setError('');
    if (snapshot) setData(snapshot);
    api.internshipLogs(term, { refresh: force })
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoading(false);
        if (isUnauthorized(err)) {
          onUnauthorized();
          return;
        }
        setError(errorMessage(err));
      });
    return () => { cancelled = true; };
  }, [term, token, forceFor, onUnauthorized]);

  useEffect(() => {
    setGrade(null);
    setGradeOpen(false);
  }, [term]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (detail) setDetail(null);
      if (gradeOpen) setGradeOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detail, gradeOpen]);

  const items = data?.items ?? [];
  const counts = data?.counts ?? { weekly: 0, monthly: 0, daily: 0 };
  const unreviewed = items.filter((item) => !item.reviewed).length;
  const allReviewed = items.length > 0 && unreviewed === 0;
  const gradeMap = useMemo(
    () => new Map((grade?.items ?? []).map((item) => [keyOf(item), item])),
    [grade],
  );
  const gradeStats = useMemo(() => {
    const graded = (grade?.items ?? []).filter((item) => item.score !== null && Number.isFinite(item.score));
    const distribution: Record<string, number> = { 优秀: 0, 良好: 0, 中等: 0, 及格: 0, 未评分: 0 };
    let sum = 0;
    for (const item of grade?.items ?? []) {
      distribution[bandFor(item.score)] = (distribution[bandFor(item.score)] || 0) + 1;
      if (item.score !== null && Number.isFinite(item.score)) sum += item.score;
    }
    return {
      count: graded.length,
      average: graded.length ? Math.round((sum / graded.length) * 10) / 10 : null,
      distribution,
    };
  }, [grade]);

  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    return items.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (onlyUnreviewed && item.reviewed) return false;
      if (!text) return true;
      return [item.studentId, item.name, item.title, item.company, item.position, item.comment].some((value) =>
        String(value || '').toLowerCase().includes(text),
      );
    });
  }, [items, onlyUnreviewed, query, typeFilter]);

  const openDetail = async (item: InternshipLogItem) => {
    setDetail({ item, loading: true, error: '', content: '', note: '' });
    try {
      const result = await api.internshipLogDetail(term, item.type, item.id, item.title);
      setDetail((current) => (current?.item.id === item.id ? {
        ...current,
        loading: false,
        content: result.content || '',
        note: result.note || '',
      } : current));
    } catch (err) {
      if (isUnauthorized(err)) {
        onUnauthorized();
        setDetail(null);
        return;
      }
      setDetail((current) => (current?.item.id === item.id ? { ...current, loading: false, error: errorMessage(err) } : current));
    }
  };

  const applySubmittedToData = (result: InternshipGradeData) => {
    const submitted = new Map(
      result.items
        .filter((item) => item.writeBack?.status === 'submitted')
        .map((item) => [keyOf(item), item]),
    );
    if (!submitted.size) return;
    setData((current) => {
      if (!current) return current;
      return {
        ...current,
        items: current.items.map((item) => {
          const next = submitted.get(keyOf(item));
          if (!next) return item;
          return {
            ...item,
            reviewed: true,
            score: next.score ?? item.score,
            comment: next.comment || item.comment,
            reviewedAt: next.writeBack?.submittedAt || item.reviewedAt,
          };
        }),
      };
    });
  };

  const runGrade = async () => {
    setGrading(true);
    setGradeError('');
    try {
      const result = await api.internshipGrade(term, false, true);
      applySubmittedToData(result);
      setGrade(result);
      setGradeOpen(true);
    } catch (err) {
      if (isUnauthorized(err)) {
        onUnauthorized();
        return;
      }
      setGradeError(errorMessage(err));
    } finally {
      setGrading(false);
    }
  };

  const updateGrade = (key: string, patch: Partial<Pick<InternshipGradeItem, 'score' | 'comment'>>) => {
    setGrade((current) => {
      if (!current) return current;
      return {
        ...current,
        items: current.items.map((item) => {
          if (keyOf(item) !== key) return item;
          const next = { ...item, ...patch };
          return { ...next, distribution: bandFor(next.score) };
        }),
      };
    });
  };

  const changeType = (next: 'all' | InternshipLogType) => {
    setTypeFilter(next);
  };

  return (
    <section className="section internship-logs" aria-labelledby="internship-title">
      <div className="section-head internship-head">
        <div>
          <p className="section-kicker">实习指导 · 原版教务</p>
          <h1 id="internship-title" className="section-title">实习周志</h1>
          <p className="section-sub">从原版教务系统读取“实习过程”里的周总结、月总结和实习日志，一键批阅后直接写回原版评阅和分数。</p>
        </div>
        <div className="internship-head-actions">
          <span className={'status-pill' + (error ? ' is-warn' : ' is-ok')}>
            {loading ? '正在读取' : grading ? '正在批阅' : error ? (data ? '同步失败，显示上次数据' : '读取失败') : data ? `已同步 ${data.total} 条` : '等待同步'}
          </span>
          {grade && (
            <span className={'status-pill ' + (grade.submitFailed ? 'is-warn' : 'is-ok')}>
              已写回 {grade.submitted ?? 0} 条{grade.submitFailed ? ` · 失败 ${grade.submitFailed}` : ''}
            </span>
          )}
          <button
            className="kbtn internship-grade-btn"
            type="button"
            onClick={runGrade}
            disabled={grading || loading || !data || allReviewed}
            title="会直接提交到原版教务评阅，已评阅记录不会被覆盖"
          >
            <Award aria-hidden="true" />
            {grading ? '批阅并写回中…' : allReviewed ? '全部已批阅' : grade ? '重新批阅并写回' : '一键批阅并写回'}
          </button>
          {grade && (
            <button className="kbtn" type="button" onClick={() => setGradeOpen(true)}>
              查看批阅结果
            </button>
          )}
          <button className="kbtn" type="button" onClick={requestRefresh} disabled={loading || grading}>
            <RefreshCw aria-hidden="true" />
            同步原版
          </button>
        </div>
      </div>

      {gradeError && (
        <p className="notice-bar internship-note" role="alert">
          <b>批阅失败</b>{gradeError} 如果中途已提交部分记录，以原版教务为准；可稍后重试。
        </p>
      )}

      {error && !data && <ErrorState title="实习日志读取失败" message={error} onRetry={requestRefresh} />}
      {loading && !data && !error && <LoadingState message="正在从原版教务系统读取实习周志…" />}
      {data && (
        <div className="internship-workspace">
          {error && (
            <p className="notice-bar internship-note" role="status">
              <b>同步失败</b>{error} 当前显示的是上次同步的数据。
            </p>
          )}
          <div className="internship-stats" aria-label="实习日志统计">
            <div className="internship-stat"><span>全部</span><b>{data.total}</b></div>
            <div className="internship-stat"><span>周总结</span><b>{counts.weekly}</b></div>
            <div className="internship-stat"><span>月总结</span><b>{counts.monthly}</b></div>
            <div className="internship-stat"><span>实习日志</span><b>{counts.daily}</b></div>
            <div className={'internship-stat' + (unreviewed ? ' is-alert' : '')}><span>待评阅</span><b>{unreviewed}</b></div>
          </div>

          {data.note && <p className="notice-bar internship-note" role="status"><b>部分数据</b>{data.note}</p>}

          <div className="internship-toolbar">
            <div className="internship-tabs" role="tablist" aria-label="日志类型">
              {(['all', 'weekly', 'monthly', 'daily'] as const).map((type) => (
                <button
                  key={type}
                  className={'internship-tab' + (typeFilter === type ? ' is-active' : '')}
                  type="button"
                  role="tab"
                  aria-selected={typeFilter === type}
                  onClick={() => changeType(type)}
                >
                  {type === 'all' ? '全部' : typeLabel(type)}
                  <span>{type === 'all' ? data.total : counts[type]}</span>
                </button>
              ))}
            </div>
            <div className="internship-actions">
              <label className="internship-search">
                <span className="visually-hidden">搜索实习日志</span>
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="搜索学号 / 姓名 / 标题 / 基地"
                />
              </label>
              <label className="internship-check">
                <input type="checkbox" checked={onlyUnreviewed} onChange={(event) => setOnlyUnreviewed(event.target.checked)} />
                只看未评阅
              </label>
              <button className="kbtn" type="button" onClick={() => exportCsv(filtered, `实习周志-${new Date().toISOString().slice(0, 10)}.csv`)} disabled={!filtered.length}>
                导出 CSV
              </button>
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title={items.length ? '没有匹配的实习日志' : '当前学期没有实习日志'}
              message={items.length ? '试试清空搜索或切换类型。' : '原版教务系统当前学期没有可读取的实习记录。'}
              hint={data.total === 0 ? '可在顶部切换学期，或确认原版教务已录入实习周总结/月总结。' : undefined}
              action={<button className="kbtn" type="button" onClick={requestRefresh}>重新同步</button>}
            />
          ) : (
            <div className="internship-table-wrap">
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
                  {filtered.map((item) => {
                    const suggestion = gradeMap.get(keyOf(item));
                    return (
                      <tr key={`${item.type}:${item.id}`}>
                        <td><span className={`internship-type is-${item.type}`}>{typeLabel(item.type)}</span></td>
                        <td className="internship-mono">{item.studentId}</td>
                        <td>{item.name}</td>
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
                                onClick={() => setGradeOpen(true)}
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
                          <button className="internship-detail-btn" type="button" onClick={() => openDetail(item)}>
                            查看正文
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="internship-footnote">数据来源：原版教务系统「实习指导 → 实习过程」。一键批阅会把分数和评语直接写回原版评阅；已评阅记录不会覆盖。</p>
            </div>
          )}
        </div>
      )}

      {detail && (
        <div className="internship-modal" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setDetail(null);
        }}>
          <div className="internship-modal-card" role="dialog" aria-modal="true" aria-labelledby="internship-detail-title">
            <div className="internship-modal-head">
              <div>
                <span className={`internship-type is-${detail.item.type}`}>{typeLabel(detail.item.type)}</span>
                <h2 id="internship-detail-title">{detail.item.title || '实习日志'}</h2>
              </div>
              <button className="icon-button" type="button" aria-label="关闭" onClick={() => setDetail(null)}>
                <XIcon aria-hidden="true" />
              </button>
            </div>
            <div className="internship-detail-meta">
              <span>{detail.item.name} · {detail.item.studentId}</span>
              <span>{dateText(detail.item)}</span>
              {detail.item.reviewed && <span>已评阅{detail.item.score !== null ? ` · ${detail.item.score} 分` : ''}</span>}
              {detail.item.reviewedAt && <span>{reviewTimeText(detail.item.reviewedAt)}</span>}
            </div>
            {detail.item.comment && (
              <div className="internship-detail-comment">
                <b>原版评语</b>
                <p>{detail.item.comment}</p>
              </div>
            )}
            {(() => {
              const suggestion = gradeMap.get(keyOf(detail.item));
              if (!suggestion) return null;
              return (
                <div className="internship-detail-comment is-suggestion">
                  <b>{suggestion.writeBack?.status === 'submitted' ? '已写回原版' : '自动批阅结果'} · {suggestion.score ?? '—'} 分</b>
                  <p>{suggestion.comment}</p>
                </div>
              );
            })()}
            <div className="internship-detail-body">
              {detail.loading && <LoadingState message="正在读取正文…" />}
              {!detail.loading && detail.error && <ErrorState title="正文读取失败" message={detail.error} onRetry={() => openDetail(detail.item)} />}
              {!detail.loading && !detail.error && (
                detail.content ? <pre>{detail.content}</pre> : <p className="internship-empty-body">{detail.note || '这条记录没有可读取的正文。'}</p>
              )}
            </div>
            <div className="internship-modal-foot">
              <span>正文来自原版教务系统</span>
              <button className="kbtn" type="button" onClick={() => setDetail(null)}>关闭</button>
            </div>
          </div>
        </div>
      )}

      {gradeOpen && grade && (
        <div className="internship-modal internship-grade-modal" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setGradeOpen(false);
        }}>
          <div className="internship-modal-card internship-grade-card" role="dialog" aria-modal="true" aria-labelledby="internship-grade-title">
            <div className="internship-modal-head">
              <div>
                <p className="section-kicker">自动批阅 · 直接写回原版</p>
                <h2 id="internship-grade-title">批阅结果</h2>
              </div>
              <button className="icon-button" type="button" aria-label="关闭" onClick={() => setGradeOpen(false)}>
                <XIcon aria-hidden="true" />
              </button>
            </div>

            <div className="internship-grade-summary">
              <div><span>已写回</span><b>{grade.submitted ?? 0}</b></div>
              <div><span>平均分</span><b>{gradeStats.average ?? '—'}</b></div>
              <div><span>优秀</span><b>{gradeStats.distribution['优秀'] || 0}</b></div>
              <div><span>良好</span><b>{gradeStats.distribution['良好'] || 0}</b></div>
              <div><span>中等 / 及格</span><b>{(gradeStats.distribution['中等'] || 0) + (gradeStats.distribution['及格'] || 0)}</b></div>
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
                const locked = item.writeBack?.status === 'submitted';
                return (
                <article
                  className={`internship-grade-row${locked ? ' is-submitted' : ''}${item.writeBack?.status === 'failed' ? ' is-writeback-failed' : ''}`}
                  key={keyOf(item)}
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
                            updateGrade(keyOf(item), { score: null });
                            return;
                          }
                          const score = Number(raw);
                          if (Number.isFinite(score)) updateGrade(keyOf(item), { score });
                        }}
                        onBlur={() => {
                          if (item.score !== null && !locked) {
                            updateGrade(keyOf(item), { score: Math.max(80, Math.min(100, item.score)) });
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
                    onChange={(event) => updateGrade(keyOf(item), { comment: event.target.value })}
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
                <button
                  className="kbtn"
                  type="button"
                  onClick={() => exportCsv(grade.items, `实习周志-批阅-${new Date().toISOString().slice(0, 10)}.csv`)}
                  disabled={!grade.items.length}
                >
                  导出 CSV
                </button>
                <button className="kbtn is-primary" type="button" onClick={() => setGradeOpen(false)}>完成</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
