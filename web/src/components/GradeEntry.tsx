import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { api, readApiCache, errorMessage, isUnauthorized, ApiError } from '../api';
import { useConfirm } from './ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from './StateViews';
import type {
  GradeEntryClassesData,
  GradeEntryColumn,
  GradeEntryColumns,
  GradeEntryCourse,
  GradeEntryGridData,
  GradeEntryStudent,
} from '../types';

interface GradeEntryProps {
  term: string;
  onUnauthorized: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const FIVE = [
  { label: '优秀', score: '95.02', min: 90 },
  { label: '良好', score: '85.02', min: 80 },
  { label: '中等', score: '75.02', min: 70 },
  { label: '及格', score: '65.02', min: 60 },
  { label: '不及格', score: '45.02', min: 40 },
  { label: '不及格L', score: '25.02', min: 0 },
];

const REMARKS = [
  { value: '', label: '正常' },
  { value: '01,0,0,,0', label: '舞弊' },
  { value: '02,0,0,,0', label: '缺考' },
  { value: '03,,0,,0', label: '缓考' },
];

const SCORE_KEYS = ['pscj', 'zkcj', 'mkcj', 'jncj'] as const;

type ScoreKey = (typeof SCORE_KEYS)[number];
type BulkTarget = ScoreKey | 'zhcj';
type BulkMode = 'match' | 'order';

interface BulkMatch {
  studentId: string;
  value: string;
}

interface BulkIssue {
  line: number;
  text: string;
  reason: string;
}

interface BulkPreview {
  matches: BulkMatch[];
  issues: BulkIssue[];
  locked: number;
  overwrite: number;
}

interface BulkTargetOption {
  key: BulkTarget;
  label: string;
  column: GradeEntryColumn;
}

const BULK_HEADER = /^(序号|学号|姓名|学生|学生姓名|成绩|分数|平时成绩|期中成绩|期末成绩|技能成绩|综合成绩)$/;

function normalizeStudentId(value: string) {
  return value.trim().replace(/^['"]|['"]$/g, '').replace(/\.0+$/, '');
}

function cleanBulkCell(value: string) {
  return value.trim().replace(/^["']|["']$/g, '').trim();
}

function splitBulkLine(line: string) {
  const text = line.trim();
  if (!text) return [];
  let cells: string[] = [];
  if (text.includes('\t')) cells = text.split('\t');
  else if (text.includes('，')) cells = text.split('，');
  else if (text.includes(',')) cells = text.split(',');
  else {
    const wide = text.split(/\s{2,}/).map(cleanBulkCell).filter(Boolean);
    if (wide.length >= 2) cells = wide;
    else {
      const parts = text.split(/\s+/).map(cleanBulkCell).filter(Boolean);
      if (parts.length >= 2) cells = [parts.slice(0, -1).join(' '), parts[parts.length - 1]];
      else cells = parts;
    }
  }
  const cleaned = cells.map(cleanBulkCell);
  while (cleaned.length && !cleaned[cleaned.length - 1]) cleaned.pop();
  return cleaned;
}

function parseBulkScore(raw: string, format: string): { value: string } | { error: string } {
  const text = cleanBulkCell(raw);
  if (!text) return { error: '成绩为空' };
  if (format === '02') {
    const level = FIVE.find((item) => item.label === text);
    if (level) return { value: level.score };
    const numeric = Number(text);
    if (Number.isFinite(numeric) && numeric >= 0 && numeric <= 100) {
      return { value: representativeOf(labelOf(numeric)) };
    }
    return { error: '五级制只接受优秀/良好/中等/及格/不及格，或 0–100 的数字' };
  }
  const numeric = Number(text);
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > 100) {
    return { error: `「${text}」不是 0–100 的数字` };
  }
  return { value: String(numeric) };
}

function sameScoreValue(left: string, right: string, format: string) {
  if (String(left).trim() === String(right).trim()) return true;
  if (format === '02') {
    const a = scoreOf(left);
    const b = scoreOf(right);
    return a !== null && b !== null && a === b;
  }
  const a = Number(left);
  const b = Number(right);
  return Number.isFinite(a) && Number.isFinite(b) && a === b;
}

function bulkTargetsFor(grid: GradeEntryGridData): BulkTargetOption[] {
  const options: BulkTargetOption[] = [];
  for (const key of SCORE_KEYS) {
    const column = grid.columns[key];
    if (!column?.visible) continue;
    options.push({ key, label: column.label, column });
  }
  if (grid.columns.zhcj.only) {
    options.push({ key: 'zhcj', label: '综合成绩', column: grid.columns.zhcj });
  }
  return options;
}

function targetValue(row: GradeEntryStudent, target: BulkTarget) {
  return String(row[target] ?? '');
}

function parseBulkPaste(
  text: string,
  target: BulkTarget,
  mode: BulkMode,
  rows: GradeEntryStudent[],
  column: GradeEntryColumn,
): BulkPreview {
  const idMap = new Map<string, GradeEntryStudent>();
  const nameMap = new Map<string, GradeEntryStudent[]>();
  for (const row of rows) {
    idMap.set(normalizeStudentId(row.studentId), row);
    const name = row.name.trim();
    const list = nameMap.get(name) || [];
    list.push(row);
    nameMap.set(name, list);
  }

  const matches = new Map<string, BulkMatch>();
  const issues: BulkIssue[] = [];
  let locked = 0;
  let overwrite = 0;
  let orderIndex = 0;
  let firstLine = true;

  const lineList = text.split(/\r?\n/);
  let first = 0;
  let last = lineList.length;
  while (first < last && !lineList[first].trim()) first += 1;
  while (last > first && !lineList[last - 1].trim()) last -= 1;

  for (let lineIndex = first; lineIndex < last; lineIndex += 1) {
    const line = lineList[lineIndex];
    if (!line.trim()) {
      if (mode === 'order') {
        const row = rows[orderIndex];
        orderIndex += 1;
        issues.push({
          line: lineIndex + 1,
          text: '(空行)',
          reason: row ? `空行对应 ${row.name}，未填入成绩` : '空行超出表格人数',
        });
      }
      continue;
    }
    const cells = splitBulkLine(line);
    if (!cells.length) continue;
    if (firstLine && cells.some((cell) => BULK_HEADER.test(cell))) {
      firstLine = false;
      continue;
    }
    firstLine = false;

    const scoreRaw = cells[cells.length - 1] || '';
    if (mode === 'order') {
      const row = rows[orderIndex];
      orderIndex += 1;
      if (!row) {
        issues.push({ line: lineIndex + 1, text: line.trim(), reason: `超出当前表格 ${rows.length} 人` });
        continue;
      }
      const parsed = parseBulkScore(scoreRaw, column.format);
      if ('error' in parsed) {
        issues.push({ line: lineIndex + 1, text: line.trim(), reason: parsed.error });
        continue;
      }
      if (remarkLabel(row.bz)) {
        locked += 1;
        continue;
      }
      const old = targetValue(row, target);
      if (old.trim() && !sameScoreValue(old, parsed.value, column.format)) overwrite += 1;
      matches.set(row.studentId, { studentId: row.studentId, value: parsed.value });
      continue;
    }

    if (cells.length < 2) {
      issues.push({ line: lineIndex + 1, text: line.trim(), reason: '缺少学号/姓名或成绩' });
      continue;
    }

    let identifier = '';
    for (let index = 0; index < cells.length - 1; index += 1) {
      const candidate = cells[index].trim();
      if (!candidate) continue;
      const byId = idMap.has(normalizeStudentId(candidate));
      const byName = (nameMap.get(candidate) || []).length === 1;
      if (byId || byName) {
        identifier = candidate;
        break;
      }
    }
    if (!identifier) identifier = cells[0].trim();

    const byId = idMap.get(normalizeStudentId(identifier));
    const byName = nameMap.get(identifier) || [];
    const row = byId || (byName.length === 1 ? byName[0] : undefined);
    if (!row) {
      const reason = byName.length > 1
        ? `姓名「${identifier}」对应多名学生，请改用学号`
        : `未找到「${identifier}」对应的学生`;
      issues.push({ line: lineIndex + 1, text: line.trim(), reason });
      continue;
    }
    if (matches.has(row.studentId)) {
      issues.push({ line: lineIndex + 1, text: line.trim(), reason: `学号 ${row.studentId} 重复` });
      continue;
    }
    if (remarkLabel(row.bz)) {
      locked += 1;
      continue;
    }
    const parsed = parseBulkScore(scoreRaw, column.format);
    if ('error' in parsed) {
      issues.push({ line: lineIndex + 1, text: line.trim(), reason: parsed.error });
      continue;
    }
    const old = targetValue(row, target);
    if (old.trim() && !sameScoreValue(old, parsed.value, column.format)) overwrite += 1;
    matches.set(row.studentId, { studentId: row.studentId, value: parsed.value });
  }

  return { matches: [...matches.values()], issues, locked, overwrite };
}

function focusBulkCell(element: HTMLElement) {
  element.focus();
  if (element instanceof HTMLInputElement) element.select();
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function scoreOf(value: string): number | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const numeric = Number(text);
  if (Number.isFinite(numeric)) return numeric;
  const level = FIVE.find((item) => item.label === text);
  return level ? Number(level.score) : null;
}

function labelOf(score: number) {
  return FIVE.find((item) => score >= item.min)?.label || '不及格L';
}

function representativeOf(label: string) {
  return FIVE.find((item) => item.label === label)?.score || '';
}

function valueLabel(value: string) {
  if (!value) return '';
  const numeric = Number(value);
  return Number.isFinite(numeric) ? labelOf(numeric) : value;
}

function remarkLabel(value: unknown) {
  const code = String(value ?? '').split(',')[0].trim();
  return code === '01' ? '舞弊' : code === '02' ? '缺考' : code === '03' ? '缓考' : '';
}

function computeTotal(row: GradeEntryStudent, columns: GradeEntryColumns) {
  const bzCode = String(row.bz || '').split(',')[0].trim();
  if (bzCode === '01' || bzCode === '02') return '0';
  if (bzCode === '03') return '';
  if (columns.zhcj.only) return row.zhcj;
  let sum = 0;
  let hasAny = false;
  for (const key of SCORE_KEYS) {
    const meta = columns[key];
    if (!meta?.visible || !meta.percent) continue;
    const value = scoreOf(row[key]);
    if (value === null) return '';
    hasAny = true;
    sum += value * (meta.percent / 100);
  }
  if (!hasAny) return '';
  return columns.zhcj.format === '02' ? labelOf(round1(sum)) : String(round1(sum));
}

function rowComplete(row: GradeEntryStudent, columns: GradeEntryColumns) {
  const bzCode = String(row.bz || '').split(',')[0].trim();
  if (bzCode === '01' || bzCode === '02' || bzCode === '03') return true;
  if (columns.zhcj.only) return scoreOf(row.zhcj) !== null;
  for (const key of SCORE_KEYS) {
    const meta = columns[key];
    if (!meta?.visible || !meta.percent) continue;
    if (scoreOf(row[key]) === null) return false;
  }
  return true;
}

function isInvalidScore(value: string) {
  if (!String(value || '').trim()) return false;
  const numeric = Number(value);
  return !Number.isFinite(numeric) || numeric < 0 || numeric > 100;
}

export function GradeEntry({ term, onUnauthorized, onDirtyChange }: GradeEntryProps) {
  const cached = readApiCache<GradeEntryClassesData>('grade-entry/classes', term);
  const [courses, setCourses] = useState<GradeEntryCourse[]>(cached?.items ?? []);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [listEpoch, setListEpoch] = useState(0);
  const [selected, setSelected] = useState<GradeEntryCourse | null>(null);
  const [grid, setGrid] = useState<GradeEntryGridData | null>(null);
  const [rows, setRows] = useState<GradeEntryStudent[]>([]);
  const [gridLoading, setGridLoading] = useState(false);
  const [gridError, setGridError] = useState('');
  const [gridEpoch, setGridEpoch] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState<'' | 'save' | 'submit'>('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [listStale, setListStale] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkTarget, setBulkTarget] = useState<BulkTarget>('pscj');
  const [bulkMode, setBulkMode] = useState<BulkMode>('match');
  const dirtyChangeRef = useRef(onDirtyChange);
  const bulkRef = useRef<HTMLElement | null>(null);
  const confirm = useConfirm();

  useEffect(() => {
    dirtyChangeRef.current = onDirtyChange;
  }, [onDirtyChange]);

  useEffect(() => {
    dirtyChangeRef.current?.(dirty);
  }, [dirty]);

  useEffect(() => () => { dirtyChangeRef.current?.(false); }, []);

  useEffect(() => {
    setQuery('');
    setOnlyMissing(false);
    setBulkOpen(false);
    setBulkText('');
    setBulkMode('match');
    if (selected) setListStale(false);
  }, [selected]);

  useEffect(() => {
    let cancelled = false;
    const snapshot = readApiCache<GradeEntryClassesData>('grade-entry/classes', term);
    setLoading(!snapshot);
    setError('');
    setWarning('');
    setSelected(null);
    setGrid(null);
    setRows([]);
    setNotice('');
    if (snapshot) setCourses(snapshot.items ?? []);
    api.gradeEntryClasses(term, { refresh: listEpoch > 0 })
      .then((data) => {
        if (!cancelled) setCourses(data.items ?? []);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isUnauthorized(err)) {
          onUnauthorized();
          return;
        }
        if (snapshot || courses.length) setWarning(`刷新失败（${errorMessage(err)}），正在显示上一次加载的列表。`);
        else setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
    // courses 只用于判断是否保留旧列表，故意不放进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, listEpoch, onUnauthorized]);

  useEffect(() => {
    if (!grid) return;
    const options = bulkTargetsFor(grid);
    setBulkTarget((current) => (
      options.some((item) => item.key === current) ? current : options[0]?.key ?? 'pscj'
    ));
  }, [grid]);

  useEffect(() => {
    if (bulkMode === 'order' && (query.trim() || onlyMissing)) setBulkMode('match');
  }, [bulkMode, query, onlyMissing]);

  useEffect(() => {
    if (!bulkOpen) return;
    const timer = window.setTimeout(() => {
      bulkRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [bulkOpen]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setGridLoading(true);
    setGridError('');
    api.gradeEntryGrid(term, selected.kcdm, selected.skbjdm, { refresh: gridEpoch > 0 })
      .then((data) => {
        if (cancelled) return;
        setGrid(data);
        setRows(data.items ?? []);
        setDirty(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isUnauthorized(err)) {
          onUnauthorized();
          return;
        }
        if (err instanceof ApiError && err.status === 409) {
          setGrid(null);
          setSelected(null);
          setNotice(errorMessage(err));
          setListEpoch((value) => value + 1);
          return;
        }
        setGridError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setGridLoading(false);
      });
    return () => { cancelled = true; };
  }, [term, selected, gridEpoch, onUnauthorized]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const filled = useMemo(() => rows.filter((row) => (
    row.zhcj || row.bz || SCORE_KEYS.some((key) => String(row[key] || '').trim())
  )).length, [rows]);

  const missing = useMemo(() => {
    if (!grid) return 0;
    return rows.filter((row) => !rowComplete(row, grid.columns)).length;
  }, [rows, grid]);

  const invalid = useMemo(() => rows.filter((row) => (
    SCORE_KEYS.some((key) => isInvalidScore(row[key]))
    || Boolean(grid?.columns.zhcj.only && grid.columns.zhcj.format !== '02' && isInvalidScore(row.zhcj))
  )).length, [rows, grid]);

  const filteredRows = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (keyword) {
        const haystack = `${row.name} ${row.studentId} ${row.className}`.toLowerCase();
        if (!haystack.includes(keyword)) return false;
      }
      if (onlyMissing && grid) return !rowComplete(row, grid.columns);
      return true;
    });
  }, [rows, query, onlyMissing, grid]);

  const bulkTargets = useMemo(() => (grid ? bulkTargetsFor(grid) : []), [grid]);
  const bulkTargetMeta = bulkTargets.find((item) => item.key === bulkTarget)?.column ?? null;
  const canOrderPaste = !query.trim() && !onlyMissing;
  const bulkPreview = useMemo(() => {
    if (!grid || !bulkOpen || !bulkTargetMeta) return null;
    return parseBulkPaste(bulkText, bulkTarget, bulkMode, rows, bulkTargetMeta);
  }, [grid, bulkOpen, bulkTargetMeta, bulkText, bulkTarget, bulkMode, rows]);

  function updateRow(studentId: string, patch: Partial<GradeEntryStudent>, recompute = true) {
    if (!grid || saving) return;
    setDirty(true);
    setNotice('');
    setError('');
    setRows((current) => current.map((row) => {
      if (row.studentId !== studentId) return row;
      const next = { ...row, ...patch };
      if (recompute) next.zhcj = computeTotal(next, grid.columns);
      return next;
    }));
  }

  function updateScore(studentId: string, key: typeof SCORE_KEYS[number], value: string) {
    updateRow(studentId, { [key]: value } as Partial<GradeEntryStudent>);
  }

  async function updateRemark(studentId: string, value: string): Promise<boolean> {
    if (saving) return false;
    const code = value.split(',')[0];
    const row = rows.find((item) => item.studentId === studentId);
    const hasScore = row ? SCORE_KEYS.some((key) => String(row[key] || '').trim()) : false;
    if (code && hasScore) {
      const ok = await confirm({
        title: '设置备注',
        message: `选择缺考、舞弊或缓考会清空「${row?.name ?? '该学生'}」已录入的成绩。`,
        confirmText: '清空并设置',
        tone: 'danger',
      });
      if (!ok) return false;
    }
    const patch: Partial<GradeEntryStudent> = { bz: value };
    if (code === '01' || code === '02') {
      for (const key of SCORE_KEYS) patch[key] = '';
      patch.zhcj = '0';
      updateRow(studentId, patch, false);
    } else if (code === '03') {
      for (const key of SCORE_KEYS) patch[key] = '';
      patch.zhcj = '';
      updateRow(studentId, patch, false);
    } else {
      updateRow(studentId, patch);
    }
    return true;
  }

  function toggleBulk() {
    if (saving) return;
    if (bulkOpen) {
      setBulkOpen(false);
      setBulkText('');
      return;
    }
    setBulkText('');
    setBulkMode('match');
    setBulkOpen(true);
  }

  function closeBulk() {
    setBulkOpen(false);
    setBulkText('');
    setBulkMode('match');
  }

  function handleCellPaste(event: ClipboardEvent<HTMLElement>) {
    if (!grid) return;
    const target = event.currentTarget.dataset.scoreKey as BulkTarget | undefined;
    if (!target || !bulkTargets.some((item) => item.key === target)) return;
    const text = event.clipboardData.getData('text/plain');
    if (!text || !/[\r\n\t]/.test(text)) return;
    event.preventDefault();
    setBulkTarget(target);
    setBulkMode('match');
    setBulkText(text);
    setBulkOpen(true);
  }

  function handleScoreKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.currentTarget.dataset.scoreKey as BulkTarget | undefined;
    if (!target) return;
    event.preventDefault();
    const cells = [...document.querySelectorAll<HTMLElement>(`[data-score-key="${target}"]`)]
      .filter((cell) => !cell.hasAttribute('disabled'));
    const index = cells.indexOf(event.currentTarget);
    if (index < 0) return;
    if (index < cells.length - 1) {
      focusBulkCell(cells[index + 1]);
      return;
    }
    const targetKeys = bulkTargets.map((item) => item.key);
    const targetIndex = targetKeys.indexOf(target);
    const nextKey = targetKeys[targetIndex + 1];
    if (nextKey) {
      const first = document.querySelector<HTMLElement>(`[data-score-key="${nextKey}"]:not([disabled])`);
      if (first) focusBulkCell(first);
    }
  }

  async function applyBulkPaste() {
    if (!grid || !bulkPreview || !bulkTargetMeta || saving) return;
    const matches = bulkPreview.matches;
    if (!matches.length) return;
    const valueById = new Map(matches.map((item) => [item.studentId, item.value]));
    const changedRows = rows.filter((row) => {
      const value = valueById.get(row.studentId);
      if (value === undefined || remarkLabel(row.bz)) return false;
      return !sameScoreValue(targetValue(row, bulkTarget), value, bulkTargetMeta.format);
    });
    if (!changedRows.length) {
      setBulkOpen(false);
      setBulkText('');
      setNotice('粘贴的成绩与当前表格一致，没有需要修改的内容。');
      return;
    }
    if (bulkMode === 'order' || bulkPreview.overwrite > 0) {
      const parts: string[] = [];
      if (bulkMode === 'order') {
        parts.push(`将按当前表格顺序填入 ${matches.length} 名学生的${bulkTargetMeta.label}，请确认 Excel 行序一致`);
      }
      if (bulkPreview.overwrite > 0) {
        parts.push(`有 ${bulkPreview.overwrite} 名学生的${bulkTargetMeta.label}已有成绩，会被覆盖`);
      }
      const ok = await confirm({
        title: '批量填入成绩',
        message: `${parts.join('；')}。`,
        confirmText: '填入',
        tone: bulkPreview.overwrite > 0 ? 'danger' : 'default',
      });
      if (!ok) return;
    }

    setRows((current) => current.map((row) => {
      const value = valueById.get(row.studentId);
      if (value === undefined || remarkLabel(row.bz)) return row;
      const next = { ...row };
      if (bulkTarget === 'zhcj') next.zhcj = value;
      else {
        next[bulkTarget] = value;
        next.zhcj = computeTotal(next, grid.columns);
      }
      return next;
    }));
    setDirty(true);
    setError('');
    setNotice(
      `已批量填入 ${changedRows.length} 名学生的${bulkTargetMeta.label}，请核对后暂存。`
      + (bulkPreview.locked ? `（跳过 ${bulkPreview.locked} 名已有备注的学生）` : ''),
    );
    setBulkOpen(false);
    setBulkText('');
  }

  async function leaveGrid() {
    if (dirty) {
      const ok = await confirm({
        title: '返回课程列表',
        message: '有未保存的成绩修改，返回列表后这些修改会丢失。',
        confirmText: '仍然返回',
        tone: 'danger',
      });
      if (!ok) return;
    }
    if (listStale) {
      setListStale(false);
      setListEpoch((value) => value + 1);
    }
    setSelected(null);
    setGrid(null);
    setRows([]);
    setDirty(false);
  }

  async function submit(mode: 'save' | 'submit') {
    if (!grid || saving) return;
    if (invalid) {
      setError(`有 ${invalid} 名学生的成绩不是 0–100 的数字，请先修正。`);
      return;
    }
    if (mode === 'submit' && missing) {
      setError(`还有 ${missing} 名学生未填成绩或备注，不能提交。`);
      return;
    }
    const tip = mode === 'submit'
      ? `提交后 ${rows.length} 名学生的成绩将进入教务正式成绩，之后可能无法自行修改。`
      : '暂存只保存为教务草稿，不会提交给学生。';
    const ok = await confirm({
      title: mode === 'submit' ? '提交成绩' : '暂存成绩',
      message: tip,
      confirmText: mode === 'submit' ? '提交' : '暂存',
      tone: mode === 'submit' ? 'danger' : 'default',
    });
    // 确认框打开期间列表/表格可能已经切换或开始保存，别把旧数据提交上去。
    if (!ok || !grid || saving) return;
    setSaving(mode);
    setError('');
    setNotice('');
    try {
      const result = await api.gradeEntrySave({
        term,
        kcdm: grid.kcdm,
        skbjdm: grid.skbjdm,
        mode,
        rows: rows.map((row) => ({
          studentId: row.studentId,
          pscj: row.pscj,
          zkcj: row.zkcj,
          mkcj: row.mkcj,
          jncj: row.jncj,
          zhcj: row.zhcj,
          bz: row.bz,
          bz1: row.bz1,
        })),
        confirm: true,
      });
      const status = result?.data ? String(result.data.status ?? '') : '';
      if (status && status !== '200') {
        setError(result.data?.message || result.message || '保存失败，请稍后重试');
        return;
      }
      setDirty(false);
      if (mode === 'submit') {
        setListStale(false);
        setSelected(null);
        setGrid(null);
        setRows([]);
        setNotice('成绩已提交。');
        setListEpoch((value) => value + 1);
        return;
      }
      setListStale(true);
      setNotice('成绩已暂存。');
      setGridEpoch((value) => value + 1);
    } catch (err: unknown) {
      if (isUnauthorized(err)) {
        onUnauthorized();
        return;
      }
      if (err instanceof ApiError && err.status === 409) {
        setGrid(null);
        setSelected(null);
        setNotice(errorMessage(err));
        setListEpoch((value) => value + 1);
        return;
      }
      setError(errorMessage(err));
    } finally {
      setSaving('');
    }
  }

  if (selected) {
    return (
      <div className="panel-card ge-panel">
        <div className="ge-head">
          <button className="kbtn ghost" type="button" disabled={Boolean(saving)} onClick={() => { void leaveGrid(); }}>← 返回列表</button>
          <div className="ge-title">
            <h3>{selected.courseName}</h3>
            <p>
              {selected.className || selected.adminClass}
              {selected.credit ? ` · 学分 ${selected.credit}` : ''}
              {selected.exam ? ` · ${selected.exam}` : ''}
              {selected.scoreMode ? ` · ${selected.scoreMode}` : ''}
            </p>
            {grid?.course.composition && <p className="ge-composition">{grid.course.composition}</p>}
          </div>
          <div className="ge-counts">
            <span><b>{filled}</b>/{rows.length} 已填</span>
            {missing > 0 && <span className="ge-missing">{missing} 人未完成</span>}
          </div>
        </div>

        {notice && <p className="entry-notice is-success" role="status">{notice}</p>}
        {error && <p className="entry-notice is-error" role="alert">{error}</p>}

        {gridLoading && <LoadingState message="正在拉取学生成绩…" />}
        {!gridLoading && gridError && (
          <ErrorState
            title="成绩表加载失败"
            message={gridError}
            onRetry={() => setGridEpoch((value) => value + 1)}
          />
        )}
        {!gridLoading && !gridError && grid && (
          <>
            <div className="ge-toolbar">
              <label className="ge-search">
                <span>查找学生</span>
                <input
                  className="ge-input"
                  type="search"
                  placeholder="姓名 / 学号 / 班级"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <label className="ge-check">
                <input type="checkbox" checked={onlyMissing} onChange={(event) => setOnlyMissing(event.target.checked)} />
                只看未完成
              </label>
              <div className="ge-toolbar-actions">
                <span className="ge-toolbar-count">显示 {filteredRows.length}/{rows.length}</span>
                <button
                  className={'kbtn ghost ge-bulk-toggle' + (bulkOpen ? ' is-active' : '')}
                  type="button"
                  disabled={Boolean(saving) || bulkTargets.length === 0}
                  aria-expanded={bulkOpen}
                  aria-controls="grade-bulk-panel"
                  onClick={toggleBulk}
                  title="从 Excel 粘贴学号/姓名和成绩，或按表格顺序粘贴整列"
                >
                  批量粘贴
                </button>
              </div>
            </div>
            <p className="ge-fast-hint">
              Excel 复制整列 → 点第一个成绩格按 Ctrl+V；纯分数列在弹出面板选“按表格顺序”。录入时按回车跳到下一行。
            </p>

            {bulkOpen && (
              <section ref={bulkRef} id="grade-bulk-panel" className="ge-bulk" aria-label="批量粘贴成绩">
                <div className="ge-bulk-head">
                  <div>
                    <strong>批量粘贴成绩</strong>
                    <span className="ge-bulk-sub">一次填一列，可反复粘贴</span>
                  </div>
                  <button className="ge-bulk-close" type="button" aria-label="关闭批量粘贴" onClick={closeBulk}>×</button>
                </div>
                <p className="ge-bulk-hint">
                  从 Excel 复制「学号/姓名 + 成绩」两列粘贴；只有一列纯分数时选“按表格顺序”。已设置缺考、舞弊或缓考备注的学生会自动跳过。
                </p>
                <div className="ge-bulk-controls">
                  <label className="ge-bulk-target">
                    <span>录入列</span>
                    <select
                      className="ge-input"
                      value={bulkTarget}
                      onChange={(event) => setBulkTarget(event.target.value as BulkTarget)}
                    >
                      {bulkTargets.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                    </select>
                  </label>
                  <div className="ge-bulk-modes" role="group" aria-label="粘贴匹配方式">
                    <label>
                      <input
                        type="radio"
                        name="grade-bulk-mode"
                        checked={bulkMode === 'match'}
                        onChange={() => setBulkMode('match')}
                      />
                      按学号/姓名匹配
                    </label>
                    <label className={canOrderPaste ? '' : 'is-disabled'}>
                      <input
                        type="radio"
                        name="grade-bulk-mode"
                        checked={bulkMode === 'order'}
                        disabled={!canOrderPaste}
                        onChange={() => setBulkMode('order')}
                      />
                      按表格顺序
                    </label>
                  </div>
                </div>
                {bulkMode === 'order' && (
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
                  value={bulkText}
                  placeholder={'2501011232\t80\n2501011233\t90'}
                  aria-label="批量粘贴内容"
                  onChange={(event) => setBulkText(event.target.value)}
                />
                {bulkPreview && (
                  <div className="ge-bulk-preview">
                    <div className="ge-bulk-stats">
                      <span className={bulkPreview.matches.length ? 'is-ok' : ''}>匹配 {bulkPreview.matches.length} 人</span>
                      {bulkPreview.overwrite > 0 && <span className="is-warn">覆盖已有 {bulkPreview.overwrite} 人</span>}
                      {bulkPreview.locked > 0 && <span>跳过备注 {bulkPreview.locked} 人</span>}
                      {bulkPreview.issues.length > 0 && <span className="is-error">异常 {bulkPreview.issues.length} 行</span>}
                    </div>
                    {bulkPreview.issues.length > 0 && (
                      <ul className="ge-bulk-issues">
                        {bulkPreview.issues.slice(0, 4).map((issue) => (
                          <li key={`${issue.line}-${issue.text}`}>
                            第 {issue.line} 行：{issue.reason}
                          </li>
                        ))}
                        {bulkPreview.issues.length > 4 && (
                          <li>还有 {bulkPreview.issues.length - 4} 行未显示…</li>
                        )}
                      </ul>
                    )}
                  </div>
                )}
                <div className="ge-bulk-actions">
                  <button className="kbtn ghost" type="button" disabled={Boolean(saving)} onClick={closeBulk}>取消</button>
                  <button
                    className="kbtn primary"
                    type="button"
                    disabled={Boolean(saving) || !bulkPreview?.matches.length}
                    onClick={() => { void applyBulkPaste(); }}
                  >
                    {bulkPreview?.matches.length ? `填入 ${bulkPreview.matches.length} 人` : '填入表格'}
                  </button>
                </div>
              </section>
            )}
            <div className="grade-table-wrap ge-table-wrap" role="region" aria-label="成绩录入表，可滚动查看" tabIndex={0}>
              <table className="data-table grade-table ge-table">
                <thead>
                  <tr>
                    <th scope="col">序号</th>
                    <th scope="col">姓名</th>
                    <th scope="col">学号</th>
                    <th scope="col">行政班级</th>
                    {SCORE_KEYS.filter((key) => grid.columns[key]?.visible).map((key) => (
                      <th key={key} scope="col">
                        {grid.columns[key].label}
                        {grid.columns[key].percent > 0 && <small>{grid.columns[key].percent}%</small>}
                      </th>
                    ))}
                    <th scope="col">综合成绩</th>
                    <th scope="col">备注</th>
                    <th scope="col">说明</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.length === 0 && (
                    <tr className="is-placeholder">
                      <td colSpan={4 + SCORE_KEYS.filter((key) => grid.columns[key]?.visible).length + 3}>
                        {onlyMissing ? '没有未完成的学生' : '没有匹配的学生'}
                      </td>
                    </tr>
                  )}
                  {filteredRows.map((row) => {
                    const locked = Boolean(String(row.bz || '').split(',')[0]);
                    return (
                      <tr key={row.studentId}>
                        <td>{row.index}</td>
                        <td className="ge-name">{row.name}</td>
                        <td className="ge-id">{row.studentId}</td>
                        <td className="ge-class" title={row.className}>{row.className}</td>
                        {SCORE_KEYS.filter((key) => grid.columns[key]?.visible).map((key) => {
                          const meta = grid.columns[key];
                          const invalidCell = isInvalidScore(row[key]);
                          if (meta.format === '02') {
                            return (
                              <td key={key}>
                                <select
                                  className="ge-input"
                                  aria-label={`${row.name} ${meta.label}`}
                                  data-score-key={key}
                                  value={valueLabel(row[key])}
                                  disabled={locked || Boolean(saving)}
                                  onKeyDown={handleScoreKeyDown}
                                  onPaste={handleCellPaste}
                                  onChange={(event) => updateScore(row.studentId, key, representativeOf(event.target.value))}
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
                                disabled={locked || Boolean(saving)}
                                onFocus={(event) => event.currentTarget.select()}
                                onKeyDown={handleScoreKeyDown}
                                onPaste={handleCellPaste}
                                onChange={(event) => updateScore(row.studentId, key, event.target.value)}
                              />
                            </td>
                          );
                        })}
                        <td className="ge-total">
                          {remarkLabel(row.bz) ? (
                            <strong>{remarkLabel(row.bz)}</strong>
                          ) : grid.columns.zhcj.only ? (
                            grid.columns.zhcj.format === '02' ? (
                              <select
                                className="ge-input"
                                aria-label={`${row.name} 综合成绩`}
                                data-score-key="zhcj"
                                value={valueLabel(row.zhcj)}
                                disabled={locked || Boolean(saving)}
                                onKeyDown={handleScoreKeyDown}
                                onPaste={handleCellPaste}
                                onChange={(event) => updateRow(row.studentId, { zhcj: representativeOf(event.target.value) }, false)}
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
                                disabled={locked || Boolean(saving)}
                                onFocus={(event) => event.currentTarget.select()}
                                onKeyDown={handleScoreKeyDown}
                                onPaste={handleCellPaste}
                                onChange={(event) => updateRow(row.studentId, { zhcj: event.target.value }, false)}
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
                            disabled={Boolean(saving)}
                            onChange={(event) => {
                              const select = event.currentTarget;
                              const next = select.value;
                              void updateRemark(row.studentId, next).then((ok) => {
                                // 用户取消时 state 没变，React 不会重绘这个下拉，手动选回原值。
                                if (!ok) select.value = row.bz;
                              });
                            }}
                          >
                            {REMARKS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                          </select>
                        </td>
                        <td>
                          <input
                            className="ge-input ge-note"
                            aria-label={`${row.name} 说明`}
                            value={row.bz1}
                            disabled={Boolean(saving)}
                            onChange={(event) => updateRow(row.studentId, { bz1: event.target.value }, false)}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="ge-savebar">
              <span>
                共 {rows.length} 人 · 已填 {filled} 人
                {dirty && <b className="ge-unsaved"> · 未保存</b>}
                {invalid > 0 && <b className="ge-missing"> · {invalid} 个成绩格式有误</b>}
                {missing > 0 && <b className="ge-missing"> · {missing} 人未完成</b>}
              </span>
              <div className="ge-save-actions">
                <button className="kbtn ghost" type="button" disabled={Boolean(saving) || !dirty} title={dirty ? undefined : '没有修改需要暂存'} onClick={() => { void submit('save'); }}>
                  {saving === 'save' ? '正在暂存…' : '暂存'}
                </button>
                <button className="kbtn primary" type="button" disabled={Boolean(saving) || Boolean(missing) || Boolean(invalid)} onClick={() => { void submit('submit'); }}>
                  {saving === 'submit' ? '正在提交…' : '提交成绩'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="panel-card">
        <LoadingState message="正在拉取成绩录入课程…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="panel-card">
        <ErrorState title="成绩录入列表加载失败" message={error} onRetry={() => setListEpoch((value) => value + 1)} />
      </div>
    );
  }

  return (
    <div className="panel-card">
      {warning && (
        <p className="notice-bar is-warn" role="status">
          <b>注意</b>
          {warning}
          <button className="kbtn ghost" type="button" onClick={() => setListEpoch((value) => value + 1)}>重试</button>
        </p>
      )}
      {notice && <p className="entry-notice is-success" role="status">{notice}</p>}
      {courses.length === 0 ? (
        <EmptyState
          title="本学期没有可录入的成绩"
          message="教务未开放本学期成绩录入，或本学期没有你任课的班级。可在上方切换学期查看。"
        />
      ) : (
        <ul className="ge-course-list">
          {courses.map((course) => {
            const final = course.submittedCount > 0;
            const status = final
              ? `已提交 ${course.submittedCount} 人`
              : course.tempCount > 0 ? `已暂存 ${course.tempCount} 人` : '未录入';
            return (
              <li className="ge-course" key={`${course.kcdm}|${course.skbjdm}`}>
                <div className="ge-course-main">
                  <strong>{course.kcdm ? `[${course.kcdm}] ` : ''}{course.courseName}</strong>
                  <span>
                    {course.className || course.adminClass}
                    {course.teacher ? ` · ${course.teacher}` : ''}
                    {course.students ? ` · ${course.students} 人` : ''}
                    {course.scoreMode ? ` · ${course.scoreMode}` : ''}
                  </span>
                </div>
                <span className={'ge-status' + (final ? ' is-done' : course.tempCount ? ' is-temp' : '')}>{status}</span>
                <button
                  className="kbtn primary"
                  type="button"
                  disabled={final || !course.editable}
                  onClick={() => { setNotice(''); setSelected(course); }}
                >
                  {final ? '已提交' : course.editable ? (course.tempCount ? '继续录入' : '录入成绩') : '已提交'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
