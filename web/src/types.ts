export type WeekParity = 'odd' | 'even' | null;

export interface Course {
  name: string;
  day: number;
  slot: string;
  weeks: string;
  parity: WeekParity;
  room: string;
  bld?: string;
  clazz: string;
  count?: number | null;
}

export interface ScheduleData {
  calendarEstimated?: boolean;
  timesEstimated?: boolean;
  xn: number;
  xq: number;
  term?: string;
  teacher: string;
  courses: Course[];
  maxWeek: number;
  totalWeeks: number;
  semesterStart?: string;
  times?: Record<string, [string, string]>;
  // 分段加载元数据（review R02）：区分「未加载」和「没有课」
  loadedWeeks?: number[];
  pendingWeeks?: number[];
  failedWeeks?: { week: number; message: string }[];
  complete?: boolean;
}

export interface CourseInstance {
  course: Course;
  week: number;
  start: Date;
  end: Date;
}

export interface Term {
  value: string;
  label: string;
}

export interface TermsData {
  terms: Term[];
  current: string;
}

export interface SessionData {
  loggedIn: boolean;
  username: string;
}

export interface LoginStart {
  qrDataUrl: string;
  expiresIn: number;
}

export type LoginPhase = 'idle' | 'waiting' | 'success' | 'error';

export interface LoginState {
  status: LoginPhase;
  message: string;
  username: string;
}

export type PageKey = 'schedule' | 'tasks' | 'progress' | 'grades' | 'internship';

export type ModuleKey = Exclude<PageKey, 'schedule'>;

export interface ProgressClassParams {
  kcdm: string;
  bjdm: string;
  skbjdm?: string;
  kcmc: string;
  bjmc: string;
  pklb: string;
  jsdm: string;
  jsxm: string;
  lsjs: string;
}

export interface ProgressClass {
  courseRaw: string;
  className: string;
  classCode: string;
  credit: string;
  hours: string;
  audit: string;
  teacher: string;
  entryTime: string;
  params: ProgressClassParams;
}

export interface ProgressClassesData {
  items: ProgressClass[];
  xn: number;
  xq: number;
}

export interface ProgressEntryRow {
  subId: string;
  index: string;
  week: string;
  parity: string;
  weekList: string;
  weekday: string;
  date: string;
  hours: string;
  periodOfDay: string;
  periodCode: string;
  periodList: string;
  period: string;
  lectureHours: string;
  practiceHours: string;
  labHours: string;
  otherHours: string;
  classCode: string;
  content: string;
  contentZ: string;
  contentJ: string;
  requirement: string;
  homework: string;
  remark: string;
  mode: string;
  modeCode: string;
}

export interface ProgressTotals {
  lecture: number;
  lab: number;
  practice: number;
  labor: number;
  other: number;
}

export interface ProgressEntryData {
  meta: Record<string, string>;
  formFields?: Record<string, string>;
  rows: ProgressEntryRow[];
  gridTable: string;
  xqskzs?: string;
  totals?: ProgressTotals;
  xn: number;
  xq: number;
}

export interface ProgressSaveResult {
  preview?: boolean;
  payload?: unknown;
  note?: string;
  status?: number;
  text?: string;
  data?: { status?: string; message?: string } | null;
}

export interface ProgressSummaryRow {
  week: string;
  date: string;
  period: string;
  content: string;
  room: string;
}

export interface ProgressSummaryGroup {
  kcdm: string;
  skbjdm: string;
  bjdm?: string;
  bjmc?: string;
  kcmc?: string;
  teacher?: string;
  className: string;
  courseName: string;
  courses?: string[];
  count: number;
  minWeek: number;
  maxWeek: number;
  startDate?: string;
  endDate?: string;
  rows: ProgressSummaryRow[];
}

export interface ProgressSummaryFailure {
  className: string;
  message: string;
}

export interface ProgressSummaryData {
  items: ProgressSummaryGroup[];
  failures?: ProgressSummaryFailure[];
}

export interface RosterClass {
  kcdm: string;
  skbjdm: string;
  courseName: string;
  className: string;
}

export interface RosterClassListData {
  items: RosterClass[];
}

export interface RosterItem {
  index: string;
  className: string;
  studentId: string;
  name: string;
  gender: string;
  college: string;
  major: string;
  type: string;
  remark: string;
}

export interface RosterData {
  items: RosterItem[];
}

export interface ProgressCopyOption {
  code: string;
  name: string;
}

export interface ProgressCopyOptionsData {
  items: ProgressCopyOption[];
}

export interface ProgressCopyItem {
  content: string;
  mode: string;
  lectureHours: string;
  labHours: string;
  practiceHours: string;
  otherHours: string;
  requirement: string;
  homework: string;
  remark: string;
}

export interface ProgressCopyData {
  items: ProgressCopyItem[];
}

export interface CourseGradeClass {
  kcdm: string;
  bjdm: string;
  courseCode: string;
  courseName: string;
  credit: string;
  hours: string;
  className: string;
  students: string;
  category: string;
  mode: string;
  exam: string;
}

export interface CourseGradeClassesData {
  items: CourseGradeClass[];
  xn: number;
  xq: number;
}

export interface CourseGradeHeaderCell {
  text: string;
  rowSpan: number;
  colSpan: number;
}

export interface CourseGradesData {
  term: string;
  kcdm: string;
  bjdm: string;
  bjmc: string;
  flag: string;
  dyfs: string;
  meta: string[];
  header: CourseGradeHeaderCell[][];
  rows: string[][];
  empty: boolean;
}

export interface GradeEntryParams {
  kcdm: string;
  bxxs: string;
  thyy: string;
  zhdxcjbz: string;
  pscjbfb: string;
  qzcjbfb: string;
  qmcjbfb: string;
  jncjbfb: string;
  dyrkjs: string;
  derkjs: string;
  dsrkjs: string;
  dsirkjs: string;
  jnlb: string;
  fs1: string;
  bl1: string;
  fs2: string;
  bl2: string;
}

export interface GradeEntryCourse {
  kcdm: string;
  courseName: string;
  credit: string;
  hours: string;
  skbjdm: string;
  className: string;
  adminClass: string;
  teacher: string;
  category: string;
  mode: string;
  exam: string;
  scoreMode: string;
  students: number;
  submittedCount: number;
  tempCount: number;
  editable: boolean;
  timeKey: string;
  params?: GradeEntryParams;
}

export interface GradeEntryClassesData {
  items: GradeEntryCourse[];
  xn: number;
  xq: number;
}

export interface GradeEntryColumn {
  key: 'pscj' | 'zkcj' | 'mkcj' | 'jncj' | 'zhcj';
  label: string;
  percent: number;
  format: string;
  visible: boolean;
  only?: boolean;
}

export type GradeEntryColumns = Record<'pscj' | 'zkcj' | 'mkcj' | 'jncj' | 'zhcj', GradeEntryColumn>;

export interface GradeEntryStudent {
  index: number;
  studentId: string;
  name: string;
  className: string;
  gender: string;
  studyType: string;
  pscj: string;
  zkcj: string;
  mkcj: string;
  jncj: string;
  zhcj: string;
  bz: string;
  bz1: string;
}

export interface GradeEntryCourseInfo {
  kcdm: string;
  skbjdm: string;
  courseName: string;
  className: string;
  credit: string;
  hours: string;
  category: string;
  exam: string;
  scoreMode: string;
  students: number;
  composition: string;
}

export interface GradeEntryGridData {
  term: string;
  kcdm: string;
  skbjdm: string;
  course: GradeEntryCourseInfo;
  columns: GradeEntryColumns;
  items: GradeEntryStudent[];
  total: number;
}

export interface GradeEntrySaveResult {
  preview?: boolean;
  payload?: unknown;
  note?: string;
  data?: { status?: string; message?: string } | null;
  status?: number;
  message?: string;
  error?: string;
}

export type InternshipLogType = 'weekly' | 'monthly' | 'daily';

export interface InternshipLogItem {
  type: InternshipLogType;
  id: string;
  studentId: string;
  name: string;
  title: string;
  company: string;
  position: string;
  period: string | null;
  submittedAt: string | null;
  reviewed: boolean;
  reviewedAt: string | null;
  score: number | null;
  comment: string | null;
  logCount: number | null;
}

export interface InternshipLogsData {
  term: string;
  items: InternshipLogItem[];
  counts: Record<InternshipLogType, number>;
  total: number;
  note: string;
}

export interface InternshipLogDetail {
  type: InternshipLogType;
  id: string;
  title: string;
  content: string;
  note: string;
}

export interface InternshipGradeMetrics {
  length: number;
  structure: number;
  specificity: number;
  reflection: number;
  numbers: number;
  jobMatch: number;
  repetition: number;
}

export type InternshipGradeItem = Omit<InternshipLogItem, 'score' | 'comment'> & {
  score: number | null;
  comment: string;
  reasons: string[];
  distribution: string | null;
  metrics: InternshipGradeMetrics;
  error: string;
  writeBack?: InternshipWriteBack;
};

export interface InternshipWriteBack {
  status: 'submitted' | 'failed' | 'skipped';
  score?: number;
  comment?: string;
  submittedAt?: string;
  error?: string;
  reason?: string;
}

export interface InternshipGradeSkipped {
  type: InternshipLogType;
  id: string;
  studentId: string;
  name: string;
  title: string;
  score: number | null;
  reviewedAt: string | null;
}

export interface InternshipGradeData {
  term: string;
  generatedAt: string;
  includeReviewed: boolean;
  total: number;
  graded: number;
  failed: number;
  skipped: number;
  average: number;
  distribution: Record<string, number>;
  items: InternshipGradeItem[];
  skippedItems: InternshipGradeSkipped[];
  note: string;
  writeBack?: boolean;
  submitted?: number;
  submitFailed?: number;
  submitSkipped?: number;
}

