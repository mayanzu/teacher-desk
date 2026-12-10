import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, readApiCache, errorMessage, isUnauthorized } from '../api';
import { useCachedResource } from '../lib/useCachedResource';
import { useRefreshRequest, useRefreshConsumer } from '../lib/useRefreshRequest';
import { useConfirm } from './ConfirmDialog';
import { Award, RefreshCw } from './Icons';
import { EmptyState, ErrorState, LoadingState } from './StateViews';
import { InternshipDetailDialog, type InternshipDetailState } from './internship/InternshipDetailDialog';
import { InternshipGradeDialog, type InternshipGradeStats } from './internship/InternshipGradeDialog';
import { InternshipTable } from './internship/InternshipTable';
import { bandFor, exportCsv, keyOf, typeLabel } from '../lib/internship';
import type {
  InternshipGradeData,
  InternshipGradeItem,
  InternshipLogItem,
  InternshipLogsData,
  InternshipLogType,
} from '../types';

interface InternshipLogsProps {
  term: string;
  onUnauthorized: () => void;
}

/**
 * 实习周志：读取原版教务的周总结/月总结/实习日志，一键批阅后写回原版评阅与分数。
 * 列表数据走 useCachedResource；写回成功的记录用本地补丁叠加，避免再拉一次整表。
 */
export function InternshipLogs({ term, onUnauthorized }: InternshipLogsProps) {
  const { token, requestRefresh } = useRefreshRequest(`internship:${term}`);
  const { forceFor } = useRefreshConsumer();
  const confirm = useConfirm();
  const [typeFilter, setTypeFilter] = useState<'all' | InternshipLogType>('all');
  const [query, setQuery] = useState('');
  const [onlyUnreviewed, setOnlyUnreviewed] = useState(false);
  const [detail, setDetail] = useState<InternshipDetailState | null>(null);
  const [grade, setGrade] = useState<InternshipGradeData | null>(null);
  const [gradeOpen, setGradeOpen] = useState(false);
  const [grading, setGrading] = useState(false);
  const [gradeError, setGradeError] = useState('');
  const [submitted, setSubmitted] = useState<Map<string, InternshipGradeItem>>(() => new Map());

  const { data, loading, error } = useCachedResource<InternshipLogsData>({
    key: `internship/logs:${term}:${token}`,
    readCache: () => readApiCache<InternshipLogsData>('internship/logs', term),
    load: (refresh) => api.internshipLogs(term, { refresh }),
    force: () => forceFor(token),
    onUnauthorized,
  });

  useEffect(() => {
    setGrade(null);
    setGradeOpen(false);
    setSubmitted(new Map());
  }, [term]);

  const counts = data?.counts ?? { weekly: 0, monthly: 0, daily: 0 };

  // 写回成功的记录在本地直接标记为已评阅，不必等下一次同步。
  const items = useMemo(() => {
    const list = data?.items ?? [];
    if (submitted.size === 0) return list;
    return list.map((item) => {
      const next = submitted.get(keyOf(item));
      if (!next) return item;
      return {
        ...item,
        reviewed: true,
        score: next.score ?? item.score,
        comment: next.comment || item.comment,
        reviewedAt: next.writeBack?.submittedAt || item.reviewedAt,
      };
    });
  }, [data, submitted]);

  // 写回范围始终是「本学期全部待评阅记录」，不受下方筛选影响，
  // 可用性也按全量待评阅数判断，而不是当前筛选结果。
  const unreviewed = items.filter((item) => !item.reviewed).length;
  const noRecords = items.length === 0;
  const canWriteBack = Boolean(data) && unreviewed > 0;

  const gradeMap = useMemo(
    () => new Map((grade?.items ?? []).map((item) => [keyOf(item), item])),
    [grade],
  );

  const gradeStats = useMemo<InternshipGradeStats>(() => {
    const list = grade?.items ?? [];
    const distribution: Record<string, number> = { 优秀: 0, 良好: 0, 中等: 0, 及格: 0, 未评分: 0 };
    let sum = 0;
    let count = 0;
    for (const item of list) {
      const band = bandFor(item.score);
      distribution[band] = (distribution[band] || 0) + 1;
      if (item.score !== null && Number.isFinite(item.score)) {
        sum += item.score;
        count += 1;
      }
    }
    return { count, average: count ? Math.round((sum / count) * 10) / 10 : null, distribution };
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

  const openDetail = useCallback(async (item: InternshipLogItem) => {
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
  }, [term, onUnauthorized]);

  const runGrade = async () => {
    if (grading) return;
    // 写回是写进原版教务评阅的正式动作：先把范围和条数讲清楚，再动手。
    const ok = await confirm({
      title: '确认写回原版评阅',
      message: `将本学期全部 ${unreviewed} 条待评阅记录自动评分并写回原版教务评阅（不受下方筛选影响）。写回后无法在本页撤回，已评阅的记录不会被覆盖。`,
      confirmText: '确认写回',
      tone: 'danger',
    });
    if (!ok) return;
    setGrading(true);
    setGradeError('');
    try {
      const result = await api.internshipGrade(term, false, true);
      const submittedItems = result.items.filter((item) => item.writeBack?.status === 'submitted');
      if (submittedItems.length) {
        setSubmitted((current) => {
          const next = new Map(current);
          for (const item of submittedItems) next.set(keyOf(item), item);
          return next;
        });
      }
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

  const updateGrade = useCallback((key: string, patch: Partial<Pick<InternshipGradeItem, 'score' | 'comment'>>) => {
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
  }, []);

  const openGrade = useCallback(() => setGradeOpen(true), []);
  const closeGrade = useCallback(() => setGradeOpen(false), []);
  const closeDetail = useCallback(() => setDetail(null), []);

  const detailSuggestion = detail ? gradeMap.get(keyOf(detail.item)) : undefined;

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
            className={'kbtn danger internship-grade-btn' + (grading ? ' is-busy' : '')}
            type="button"
            onClick={runGrade}
            disabled={grading || loading || !canWriteBack}
            title={canWriteBack
              ? `将本学期 ${unreviewed} 条待评阅记录写回原版教务评阅`
              : noRecords ? '本学期没有实习记录' : '本学期没有待评阅的记录'}
          >
            <Award aria-hidden="true" />
            {grading
              ? '批阅并写回中…'
              : loading
                ? '读取中…'
                : unreviewed === 0
                  ? (noRecords ? '暂无可批阅记录' : '全部已批阅')
                  : grade ? '重新批阅并写回' : '一键批阅并写回'}
          </button>
          {grade && (
            <button className="kbtn" type="button" onClick={openGrade}>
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
            {/* 这是一组筛选按钮而不是标签页：下方内容不是对应的 tabpanel，
                用 role="tab" 会让读屏承诺一个并不存在的面板，所以按筛选组处理。 */}
            <div className="internship-tabs" role="group" aria-label="按日志类型筛选">
              {(['all', 'weekly', 'monthly', 'daily'] as const).map((type) => (
                <button
                  key={type}
                  className={'internship-tab' + (typeFilter === type ? ' is-active' : '')}
                  type="button"
                  aria-pressed={typeFilter === type}
                  onClick={() => setTypeFilter(type)}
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
                  className="search-input"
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
            <InternshipTable
              items={filtered}
              gradeMap={gradeMap}
              onOpenDetail={openDetail}
              onOpenGrade={openGrade}
            />
          )}
        </div>
      )}

      <InternshipDetailDialog
        detail={detail}
        suggestion={detailSuggestion}
        onClose={closeDetail}
        onRetry={(item) => { void openDetail(item); }}
      />

      <InternshipGradeDialog
        open={gradeOpen}
        grade={grade}
        stats={gradeStats}
        onClose={closeGrade}
        onUpdate={updateGrade}
        onExport={() => grade && exportCsv(grade.items, `实习周志-批阅-${new Date().toISOString().slice(0, 10)}.csv`)}
      />
    </section>
  );
}
