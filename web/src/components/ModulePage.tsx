import { Suspense, lazy, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api, readApiCache, errorMessage } from '../api';
import { downloadFile, type DownloadPhase } from '../lib/download';
import { useCachedResource } from '../lib/useCachedResource';
import { useRefreshRequest, useRefreshConsumer } from '../lib/useRefreshRequest';
import { useConfirm } from './ConfirmDialog';
import { ExportButton } from './ExportButton';
import { Award, ClipboardList, TrendingUp } from './Icons';
import { EmptyState, ErrorState, LoadingState, PendingState } from './StateViews';
import type { ModuleKey, RosterClass } from '../types';

// 这几个模块只在切到对应页签时才用到，拆成独立 chunk，首屏只下载课表所需代码。
const ProgressEntry = lazy(() => import('./ProgressEntry').then((m) => ({ default: m.ProgressEntry })));
const ProgressView = lazy(() => import('./ProgressView').then((m) => ({ default: m.ProgressView })));
const CourseGrades = lazy(() => import('./CourseGrades').then((m) => ({ default: m.CourseGrades })));
const GradeEntry = lazy(() => import('./GradeEntry').then((m) => ({ default: m.GradeEntry })));
const InternshipLogs = lazy(() => import('./InternshipLogs').then((m) => ({ default: m.InternshipLogs })));

interface ModuleColumn {
  label: string;
  key: string;
  /** num 列右对齐，便于竖向比对数字；默认左对齐。 */
  align?: 'num';
}

interface ModuleConfig {
  title: string;
  sub: string;
  icon: ReactNode;
  columns: ModuleColumn[];
  placeholder: string;
}

const MODULES: Record<Exclude<ModuleKey, 'internship'>, ModuleConfig> = {
  tasks: {
    title: '教学任务',
    sub: '本学期下达的教学任务、教学班与合班信息',
    icon: <ClipboardList aria-hidden="true" />,
    columns: [
      { label: '课程名称', key: 'courseName' },
      { label: '课程号', key: 'courseCode' },
      { label: '上课班级', key: 'classNames' },
      { label: '周次', key: 'weeks' },
      { label: '学时', key: 'hours', align: 'num' },
      { label: '人数', key: 'students', align: 'num' },
      { label: '考核', key: 'exam' },
    ],
    placeholder: '任务清单将在后端解析完成后自动呈现',
  },
  progress: {
    title: '教学进度',
    sub: '按周填写的教学内容与学时安排',
    icon: <TrendingUp aria-hidden="true" />,
    columns: [
      { label: '周次', key: 'week' },
      { label: '日期', key: 'date' },
      { label: '节次', key: 'period' },
      { label: '上课班级', key: 'classNames' },
      { label: '地点', key: 'room' },
      { label: '授课内容', key: 'content' },
    ],
    placeholder: '进度表将在后端解析完成后自动呈现',
  },
  grades: {
    title: '成绩',
    sub: '成绩登记册：环节成绩 / 毕业设计（论文）成绩 / 补考成绩',
    icon: <Award aria-hidden="true" />,
    columns: [
      { label: '成绩册', key: 'type' },
      { label: '名称', key: 'name' },
      { label: '环节类别/轮次', key: 'category' },
      { label: '学分', key: 'credit', align: 'num' },
      { label: '周数/学时', key: 'weeks', align: 'num' },
      { label: '行政班级', key: 'className' },
      { label: '组次', key: 'group' },
      { label: '人数', key: 'students', align: 'num' },
    ],
    placeholder: '成绩数据将在后端解析完成后自动呈现',
  },
};

interface FeaturePayload {
  items?: unknown[];
  note?: string;
}

/** 单元格文本：空值统一显示为破折号，数字原样输出不做千分位。 */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return '—';
  const text = String(value);
  return text || '—';
}

/** 行主键：优先用后端给的稳定 id，避免刷新后整表重挂载。 */
function rowKey(row: Record<string, unknown>, index: number): string {
  for (const key of ['id', 'kcdm', 'courseCode', 'skbjdm', 'week']) {
    const value = row[key];
    if (typeof value === 'string' && value) return `${key}:${value}`;
    if (typeof value === 'number') return `${key}:${value}`;
  }
  return `row:${index}`;
}

interface GenericProps {
  module: 'tasks' | 'grades';
  term: string;
  onUnauthorized: () => void;
}

function GenericFeatureTable({ module, term, onUnauthorized }: GenericProps) {
  const config = MODULES[module];
  const { token: refreshToken, requestRefresh } = useRefreshRequest(`${module}:${term}`);
  const { forceFor } = useRefreshConsumer();
  const { forceFor: forceForRoster } = useRefreshConsumer();
  const { data, loading, error, warning, pending } = useCachedResource<FeaturePayload>({
    key: `${module}:${term}:${refreshToken}`,
    readCache: () => readApiCache<FeaturePayload>(module, term),
    load: (refresh) => api.feature(module, term, { refresh }) as Promise<FeaturePayload>,
    force: () => forceFor(refreshToken),
    onUnauthorized,
  });
  const rows = (data?.items ?? []) as Record<string, unknown>[];
  const note = data?.note ?? '';
  const [rosterClasses, setRosterClasses] = useState<RosterClass[]>(readApiCache<{ items: RosterClass[] }>('roster/classes', term)?.items ?? []);
  const [downloadError, setDownloadError] = useState('');

  const download = async (url: string, name: string, onPhase?: (phase: DownloadPhase) => void) => {
    setDownloadError('');
    try {
      await downloadFile(url, name, { onPhase });
    } catch (err) {
      setDownloadError(errorMessage(err));
    }
  };

  useEffect(() => {
    if (module !== 'tasks') return;
    let cancelled = false;
    const force = forceForRoster(refreshToken);
    setRosterClasses(readApiCache<{ items: RosterClass[] }>('roster/classes', term)?.items ?? []);
    api
      .rosterClasses(term, { refresh: force })
      .then((data) => {
        if (!cancelled) setRosterClasses(data.items ?? []);
      })
      .catch(() => {
        /* 点名册不可用时静默忽略 */
      });
    return () => {
      cancelled = true;
    };
  }, [module, term, refreshToken, forceForRoster]);

  return (
    <section className="section" aria-labelledby={`${module}Title`}>
      <div className="section-heading">
        <div>
          <h2 id={`${module}Title`}>
            {config.icon}
            {config.title}
          </h2>
          <p className="sub">{config.sub}</p>
        </div>
        <div className="week-nav">
          <span className={'status-pill' + (pending ? ' is-warn' : ' is-ok')}>{pending ? '开发中' : loading ? '加载中' : '已连接'}</span>
          <button className="kbtn ghost" type="button" onClick={requestRefresh}>
            刷新
          </button>
        </div>
      </div>

      <div className="panel-card">
        {warning && (
          <p className="notice-bar is-warn" role="status">
            <b>注意</b>
            {warning}
            <button className="kbtn ghost" type="button" onClick={requestRefresh}>
              重试
            </button>
          </p>
        )}
        {loading && <LoadingState message={`正在拉取${config.title}数据…`} />}

        {!loading && error && (
          <ErrorState title={`${config.title}加载失败`} message={error} onRetry={requestRefresh} />
        )}

        {!loading && !error && pending && (
          <>
            <PendingState
              title="该模块解析开发中"
              message={pending || `${config.title}的解析功能还在开发中。`}
              hint="页面骨架与样式已就绪，接口接通后即可直接展示真实数据。"
            />
            <div className="table-skeleton" aria-hidden="true">
              <table className={'data-table' + (module === 'tasks' ? ' task-table' : '')}>
                <thead>
                  <tr>
                    {config.columns.map((column) => (
                      <th key={column.key} scope="col" className={column.align === 'num' ? 'is-num' : undefined}>
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[0, 1, 2].map((row) => (
                    <tr key={row} className="is-placeholder">
                      {config.columns.map((column) => (
                        <td key={column.key} className={column.align === 'num' ? 'is-num' : undefined}>
                          {row === 0 ? '待接入' : '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="grid-hint">{config.placeholder}</p>
            </div>
          </>
        )}

        {!loading && !error && !pending && rows.length === 0 && (
          <EmptyState
            title={`暂无${config.title}数据`}
            message={note || '教务系统这次没有返回任何记录，换个学期或稍后再看看。'}
          />
        )}

        {!loading && !error && !pending && rows.length > 0 && (
          <div className="table-skeleton" role="region" aria-label={`${config.title}表格，可滚动查看`} tabIndex={0}>
            <table className={'data-table' + (module === 'tasks' ? ' task-table' : '')}>
              <thead>
                <tr>
                  {config.columns.map((column) => (
                    <th key={column.key} scope="col" className={column.align === 'num' ? 'is-num' : undefined}>
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={rowKey(row, index)}>
                    {config.columns.map((column) => (
                      <td key={column.key} className={column.align === 'num' ? 'is-num' : undefined}>{cellText(row[column.key])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {module === 'tasks' && rosterClasses.length > 0 && (
          <div className="roster-block">
            <h3 className="roster-title">学生点名册</h3>
            {downloadError && (
              <p className="notice-bar is-warn" role="alert">
                {downloadError}
              </p>
            )}
            <div className="roster-grid">
              {rosterClasses.map((item) => (
                <div className="roster-item" key={item.skbjdm}>
                  <div>
                    <strong>{item.courseName}</strong>
                    <span>{item.className}</span>
                  </div>
                  <div className="roster-actions">
                    <ExportButton
                      className="kbtn primary"
                      label="导出 PDF"
                      pendingLabel="正在生成 PDF…"
                      onExport={(report) => download(api.rosterPdfUrl(term, item.kcdm, item.skbjdm), `点名册-${item.skbjdm}.pdf`, report)}
                    />
                    <ExportButton
                      className="kbtn ghost"
                      label="导出 CSV"
                      pendingLabel="正在导出 CSV…"
                      onExport={(report) => download(api.rosterExportUrl(term, item.kcdm, item.skbjdm), `点名册-${item.skbjdm}.csv`, report)}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

interface ModulePageProps {
  module: ModuleKey;
  term: string;
  onUnauthorized: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export function ModulePage({ module, term, onUnauthorized, onDirtyChange }: ModulePageProps) {
  const [progressTab, setProgressTab] = useState<'entry' | 'view'>('entry');
  const [gradeTab, setGradeTab] = useState<'export' | 'entry'>('export');
  const [progressDirty, setProgressDirty] = useState(false);
  const [gradeDirty, setGradeDirty] = useState(false);
  const confirm = useConfirm();

  const switchProgressTab = async (next: 'entry' | 'view') => {
    if (next === progressTab) return;
    if (next === 'view' && progressDirty) {
      const ok = await confirm({
        title: '查看教学进度',
        message: '录入的教学进度尚未提交，切换后这些内容会丢失。',
        confirmText: '仍然切换',
        tone: 'danger',
      });
      if (!ok) return;
    }
    if (next === 'view') {
      setProgressDirty(false);
      onDirtyChange?.(false);
    }
    setProgressTab(next);
  };

  const switchGradeTab = async (next: 'export' | 'entry') => {
    if (next === gradeTab) return;
    if (next === 'export' && gradeDirty) {
      const ok = await confirm({
        title: '成绩导出',
        message: '成绩录入有未保存的修改，切换后这些修改会丢失。',
        confirmText: '仍然切换',
        tone: 'danger',
      });
      if (!ok) return;
    }
    if (next === 'export') {
      setGradeDirty(false);
      onDirtyChange?.(false);
    }
    setGradeTab(next);
  };

  const moduleFallback = (
    <div className="panel-card">
      <LoadingState message="正在加载模块…" />
    </div>
  );

  if (module === 'internship') {
    return (
      <div className="subpage">
        <Suspense fallback={moduleFallback}>
          <InternshipLogs term={term} onUnauthorized={onUnauthorized} />
        </Suspense>
      </div>
    );
  }

  if (module === 'progress') {
    return (
      <div className="subpage">
        <div className="subtabs">
          <button
            type="button"
            className={'subtab' + (progressTab === 'entry' ? ' is-active' : '')}
            aria-pressed={progressTab === 'entry'}
            onClick={() => { void switchProgressTab('entry'); }}
          >
            录入教学进度
          </button>
          <button
            type="button"
            className={'subtab' + (progressTab === 'view' ? ' is-active' : '')}
            aria-pressed={progressTab === 'view'}
            onClick={() => { void switchProgressTab('view'); }}
          >
            查看教学进度
          </button>
        </div>
        <Suspense fallback={moduleFallback}>
          {progressTab === 'entry' ? (
            <ProgressEntry term={term} onUnauthorized={onUnauthorized} onDirtyChange={(dirty) => { setProgressDirty(dirty); onDirtyChange?.(dirty); }} />
          ) : (
            <ProgressView term={term} onUnauthorized={onUnauthorized} />
          )}
        </Suspense>
      </div>
    );
  }

  if (module === 'grades') {
    return (
      <div className="subpage">
        <div className="subtabs">
          <button
            type="button"
            className={'subtab' + (gradeTab === 'export' ? ' is-active' : '')}
            aria-pressed={gradeTab === 'export'}
            onClick={() => { void switchGradeTab('export'); }}
          >
            成绩导出
          </button>
          <button
            type="button"
            className={'subtab' + (gradeTab === 'entry' ? ' is-active' : '')}
            aria-pressed={gradeTab === 'entry'}
            onClick={() => { void switchGradeTab('entry'); }}
          >
            成绩录入
          </button>
        </div>
        <Suspense fallback={moduleFallback}>
          {gradeTab === 'export' ? (
            <CourseGrades term={term} onUnauthorized={onUnauthorized} />
          ) : (
            <GradeEntry
              term={term}
              onUnauthorized={onUnauthorized}
              onDirtyChange={(dirty) => { setGradeDirty(dirty); onDirtyChange?.(dirty); }}
            />
          )}
        </Suspense>
      </div>
    );
  }

  return <GenericFeatureTable module={module} term={term} onUnauthorized={onUnauthorized} />;
}
