import { query, clearQueryCache, peekQuery, peekQueryEntry, cacheGeneration, invalidateQueries } from './lib/queryCache';
import type {
  CourseGradeClassesData,
  CourseGradesData,
  GradeEntryClassesData,
  GradeEntryGridData,
  GradeEntrySaveResult,
  InternshipGradeData,
  InternshipLogDetail,
  InternshipLogsData,
  InternshipLogType,
  LoginStart,
  LoginState,
  ModuleKey,
  ProgressClassesData,
  ProgressCopyData,
  ProgressCopyOptionsData,
  ProgressEntryData,
  ProgressSaveResult,
  ProgressSummaryData,
  RosterClassListData,
  RosterData,
  ScheduleData,
  SessionData,
  TermsData,
} from './types';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function networkRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(120000),
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...((init.headers as Record<string, string> | undefined) ?? {}) },
    });
  } catch (error) {
    if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new ApiError('请求超时或已取消，请检查网络后重试', 408);
    }
    throw new ApiError('无法连接后端服务，请确认服务已启动', 0);
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const serverMessage = (payload as { error?: unknown } | null)?.error;
    const message = typeof serverMessage === 'string' && serverMessage ? serverMessage : `请求失败（HTTP ${response.status}）`;
    throw new ApiError(message, response.status);
  }

  if (payload === null) throw new ApiError('服务器返回了无效数据，请稍后重试', 502);
  return payload as T;
}

export const clearApiCache = clearQueryCache;
export function readApiCache<T>(endpoint: string, term: string, params: Record<string, string> = {}): T | undefined {
  return peekQuery<T>(`/api/${endpoint}?${new URLSearchParams({ term, ...params })}`);
}

/** 读取缓存值及其写入时间，供「过期但可显示 + 显示更新时间」使用（review R06）。 */
export function readApiCacheEntry<T>(endpoint: string, term: string, params: Record<string, string> = {}): { value: T; at: number } | undefined {
  return peekQueryEntry<T>(`/api/${endpoint}?${new URLSearchParams({ term, ...params })}`);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const cacheable = (!init.method || init.method === 'GET') &&
    !/^\/api\/(health|session|login)(?:[/?]|$)/.test(path);
  return cacheable ? query(path, () => networkRequest<T>(path, init)) : networkRequest<T>(path, init);
}

/**
 * 「刷新」按钮传 refresh=true：请求带 `?refresh=1`，让服务端跳过缓存直接回源。
 *
 * 服务端查询缓存按数据变化频率分层（学期列表 12 小时、课表/教学任务/成绩 30 分钟、
 * 点名册 10 分钟、教学进度 5 分钟，见 server/cacheTtl.mjs），不带这个参数时
 * 手动刷新可能拿到 TTL 内的旧数据。
 */
export type CacheOptions = { refresh?: boolean };

function withRefresh(path: string, options: CacheOptions = {}): string {
  if (!options.refresh) return path;
  return `${path}${path.includes('?') ? '&' : '?'}refresh=1`;
}

export const api = {
  health: () => request<{ ok: boolean }>('/api/health'),
  session: () => request<SessionData>('/api/session'),
  loginStart: () => { clearApiCache(); return request<LoginStart>('/api/login/start', { method: 'POST' }); },
  loginStatus: () => request<LoginState>('/api/login/status'),
  logout: () => { clearApiCache(); return request<{ ok: boolean }>('/api/logout', { method: 'POST', signal: AbortSignal.timeout(5000) }); },
  terms: (options?: CacheOptions) => request<TermsData>(withRefresh('/api/terms', options)),
  schedule: (term: string, options?: CacheOptions) =>
    request<ScheduleData>(withRefresh(`/api/schedule?term=${encodeURIComponent(term)}`, options)),
  /**
   * 分段课表（review R02）：不传 weeks 时服务端优先加载当前周 ±1；
   * weeks 用于后台补齐或重试指定周次；prefetch=1 用低优先级，不抢用户正在看的请求。
   */
  schedulePartial: (term: string, options: { weeks?: number[]; prefetch?: boolean; refresh?: boolean } = {}) => {
    const params = new URLSearchParams({ term });
    if (options.weeks?.length) params.set('weeks', options.weeks.join(','));
    if (options.prefetch) params.set('prefetch', '1');
    if (options.refresh) params.set('refresh', '1');
    return request<ScheduleData>(`/api/schedule/partial?${params.toString()}`);
  },
  feature: (feature: ModuleKey, term: string, options?: CacheOptions) =>
    request<unknown>(withRefresh(`/api/${feature}?term=${encodeURIComponent(term)}`, options)),
  progressSummary: (term: string, options?: CacheOptions) =>
    request<ProgressSummaryData>(withRefresh(`/api/progress/summary?term=${encodeURIComponent(term)}`, options)),
  progressExportUrl: (term: string, className: string, kcdm = '', skbjdm = '') =>
    `/api/progress/export?term=${encodeURIComponent(term)}&class=${encodeURIComponent(className)}&kcdm=${encodeURIComponent(kcdm)}&skbjdm=${encodeURIComponent(skbjdm)}`,
  progressPdfUrl: (term: string, params: Record<string, string>) =>
    `/api/progress/export/pdf?term=${encodeURIComponent(term)}&${new URLSearchParams(params).toString()}`,
  rosterClasses: (term: string, options?: CacheOptions) =>
    request<RosterClassListData>(withRefresh(`/api/roster/classes?term=${encodeURIComponent(term)}`, options)),
  roster: (term: string, kcdm: string, skbjdm: string, options?: CacheOptions) =>
    request<RosterData>(
      withRefresh(`/api/roster?term=${encodeURIComponent(term)}&kcdm=${encodeURIComponent(kcdm)}&skbjdm=${encodeURIComponent(skbjdm)}`, options),
    ),
  rosterExportUrl: (term: string, kcdm: string, skbjdm: string) =>
    `/api/roster/export?term=${encodeURIComponent(term)}&kcdm=${encodeURIComponent(kcdm)}&skbjdm=${encodeURIComponent(skbjdm)}`,
  rosterPdfUrl: (term: string, kcdm: string, skbjdm: string) =>
    `/api/roster/export/pdf?term=${encodeURIComponent(term)}&kcdm=${encodeURIComponent(kcdm)}&skbjdm=${encodeURIComponent(skbjdm)}`,
  progressClasses: (term: string, options?: CacheOptions) =>
    request<ProgressClassesData>(withRefresh(`/api/progress/classes?term=${encodeURIComponent(term)}`, options)),
  progressEntry: (term: string, params: Record<string, string>) =>
    request<ProgressEntryData>(`/api/progress/entry?term=${encodeURIComponent(term)}&${new URLSearchParams(params).toString()}`),
  progressSave: async (body: unknown) => {
    const epoch = cacheGeneration();
    const result = await request<ProgressSaveResult>('/api/progress/entry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    // 定向失效：只清教学进度相关查询（汇总/明细/导出），课表、任务、成绩等无关缓存保留（review R05）。
    // 教务明确返回失败时不清，避免把已显示的旧数据也弄丢。
    const status = result?.data ? String(result.data.status ?? '') : '';
    const failed = Boolean(result?.data) && Boolean(status) && status !== '200';
    if (epoch === cacheGeneration() && !failed) invalidateQueries('/api/progress');
    return result;
  },
  progressCopyTerms: (term: string, kcdm: string, skbjdm: string, options?: CacheOptions) =>
    request<ProgressCopyOptionsData>(
      withRefresh(`/api/progress/copy-terms?term=${encodeURIComponent(term)}&kcdm=${encodeURIComponent(kcdm)}&skbjdm=${encodeURIComponent(skbjdm)}`, options),
    ),
  progressCopyClasses: (term: string, kcdm: string, skbjdm: string, xnxq: string, options?: CacheOptions) =>
    request<ProgressCopyOptionsData>(
      withRefresh(`/api/progress/copy-classes?term=${encodeURIComponent(term)}&kcdm=${encodeURIComponent(kcdm)}&skbjdm=${encodeURIComponent(skbjdm)}&xnxq=${encodeURIComponent(xnxq)}`, options),
    ),
  progressCopy: (kcdm: string, xnxq: string, source: string) =>
    request<ProgressCopyData>(
      `/api/progress/copy?kcdm=${encodeURIComponent(kcdm)}&xnxq=${encodeURIComponent(xnxq)}&source=${encodeURIComponent(source)}`,
    ),
  gradeEntryClasses: (term: string, options?: CacheOptions) =>
    request<GradeEntryClassesData>(withRefresh(`/api/grade-entry/classes?term=${encodeURIComponent(term)}`, options)),
  gradeEntryGrid: (term: string, kcdm: string, skbjdm: string, options?: CacheOptions) =>
    request<GradeEntryGridData>(
      withRefresh(`/api/grade-entry/grid?term=${encodeURIComponent(term)}&kcdm=${encodeURIComponent(kcdm)}&skbjdm=${encodeURIComponent(skbjdm)}`, options),
    ),
  gradeEntrySave: async (body: unknown) => {
    const epoch = cacheGeneration();
    const result = await request<GradeEntrySaveResult>('/api/grade-entry/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const status = result?.data ? String(result.data.status ?? '') : '';
    if (epoch === cacheGeneration() && status === '200') invalidateQueries('/api/grade-entry');
    return result;
  },
  internshipLogs: (term: string, options?: CacheOptions) =>
    request<InternshipLogsData>(withRefresh(`/api/internship/logs?term=${encodeURIComponent(term)}`, options)),
  internshipLogDetail: (term: string, type: InternshipLogType, id: string, title = '') =>
    request<InternshipLogDetail>(`/api/internship/logs/detail?${new URLSearchParams({ term, type, id, title }).toString()}`),
  internshipGrade: (term: string, includeReviewed = false, writeBack = false) =>
    request<InternshipGradeData>(withRefresh('/api/internship/grade', { refresh: true }), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ term, includeReviewed, writeBack }),
    }),
  courseGradeClasses: (term: string, options?: CacheOptions) => {
    if (options?.refresh) invalidateQueries('/api/course-grades?');
    return request<CourseGradeClassesData>(withRefresh(`/api/course-grades/classes?term=${encodeURIComponent(term)}`, options));
  },
  courseGrades: (term: string, params: Record<string, string>, options?: CacheOptions) =>
    request<CourseGradesData>(
      withRefresh(`/api/course-grades?term=${encodeURIComponent(term)}&${new URLSearchParams(params).toString()}`, options),
    ),
  courseGradesPdfUrl: (term: string, params: Record<string, string>) =>
    `/api/course-grades/export/pdf?term=${encodeURIComponent(term)}&${new URLSearchParams(params).toString()}`,
  courseGradesExcelUrl: (term: string, params: Record<string, string>) =>
    `/api/course-grades/export/excel?term=${encodeURIComponent(term)}&${new URLSearchParams(params).toString()}`,
};

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || '发生未知错误';
  return '发生未知错误';
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export function isUnimplemented(error: unknown): boolean {
  return error instanceof ApiError && error.status === 501;
}

// Two background workers; visible queries share their in-flight requests.
// 课表只预取当前周 ±1（review R02/R04），其余周次由课表页可见后再低优先级补齐。
export function preloadTerm(term: string, onUnauthorized: () => void): () => void {
  let stopped = false;
  const epoch = cacheGeneration();
  const jobs = [
    () => api.schedulePartial(term),
    () => api.feature('tasks', term),
    () => api.progressClasses(term),
    () => api.courseGradeClasses(term),
    () => api.rosterClasses(term),
    () => api.progressSummary(term),
  ];
  let cursor = 0;
  const run = async () => {
    while (!stopped && epoch === cacheGeneration() && cursor < jobs.length) {
      const load = jobs[cursor++];
      try { await load(); }
      catch (error) {
        if (isUnauthorized(error) && !stopped && epoch === cacheGeneration()) { stopped = true; onUnauthorized(); }
      }
    }
  };
  void Promise.all([run(), run()]);
  return () => { stopped = true; };
}
