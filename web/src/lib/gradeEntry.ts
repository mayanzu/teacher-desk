import type {
  GradeEntryColumn,
  GradeEntryColumns,
  GradeEntryGridData,
  GradeEntryStudent,
} from '../types';

/** 五级制等级与代表分（教务保存时用代表分）。 */
export const FIVE = [
  { label: '优秀', score: '95.02', min: 90 },
  { label: '良好', score: '85.02', min: 80 },
  { label: '中等', score: '75.02', min: 70 },
  { label: '及格', score: '65.02', min: 60 },
  { label: '不及格', score: '45.02', min: 40 },
  { label: '不及格L', score: '25.02', min: 0 },
] as const;

/** 备注编码：第一个字段是备注类别。 */
export const REMARKS = [
  { value: '', label: '正常' },
  { value: '01,0,0,,0', label: '舞弊' },
  { value: '02,0,0,,0', label: '缺考' },
  { value: '03,,0,,0', label: '缓考' },
] as const;

export const SCORE_KEYS = ['pscj', 'zkcj', 'mkcj', 'jncj'] as const;

export type ScoreKey = (typeof SCORE_KEYS)[number];
export type BulkTarget = ScoreKey | 'zhcj';
export type BulkMode = 'match' | 'order';

export interface BulkMatch {
  studentId: string;
  value: string;
}

export interface BulkIssue {
  line: number;
  text: string;
  reason: string;
}

export interface BulkPreview {
  matches: BulkMatch[];
  issues: BulkIssue[];
  locked: number;
  overwrite: number;
}

export interface BulkTargetOption {
  key: BulkTarget;
  label: string;
  column: GradeEntryColumn;
}

const BULK_HEADER = /^(序号|学号|姓名|学生|学生姓名|成绩|分数|平时成绩|期中成绩|期末成绩|技能成绩|综合成绩)$/;

export function normalizeStudentId(value: string) {
  return value.trim().replace(/^['"]|['"]$/g, '').replace(/\.0+$/, '');
}

export function cleanBulkCell(value: string) {
  return value.trim().replace(/^["']|["']$/g, '').trim();
}

/** 把一行粘贴文本切成单元格：优先制表符，其次中英文逗号，最后按空白切。 */
export function splitBulkLine(line: string): string[] {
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

export function parseBulkScore(raw: string, format: string): { value: string } | { error: string } {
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

export function sameScoreValue(left: string, right: string, format: string) {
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

export function bulkTargetsFor(grid: GradeEntryGridData): BulkTargetOption[] {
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

export function targetValue(row: GradeEntryStudent, target: BulkTarget) {
  return String(row[target] ?? '');
}

/**
 * 解析批量粘贴内容，返回「会填入哪些人」「哪些行有问题」「会覆盖多少已有成绩」。
 * 不改动任何数据，调用方拿预览结果自己决定是否填入。
 */
export function parseBulkPaste(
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

export function round1(value: number) {
  return Math.round(value * 10) / 10;
}

export function scoreOf(value: string): number | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const numeric = Number(text);
  if (Number.isFinite(numeric)) return numeric;
  const level = FIVE.find((item) => item.label === text);
  return level ? Number(level.score) : null;
}

export function labelOf(score: number) {
  return FIVE.find((item) => score >= item.min)?.label || '不及格L';
}

export function representativeOf(label: string) {
  return FIVE.find((item) => item.label === label)?.score || '';
}

export function valueLabel(value: string) {
  if (!value) return '';
  const numeric = Number(value);
  return Number.isFinite(numeric) ? labelOf(numeric) : value;
}

export function remarkLabel(value: unknown) {
  const code = String(value ?? '').split(',')[0].trim();
  return code === '01' ? '舞弊' : code === '02' ? '缺考' : code === '03' ? '缓考' : '';
}

/** 按各列百分比算综合成绩；备注为舞弊/缺考时固定 0，缓考留空。 */
export function computeTotal(row: GradeEntryStudent, columns: GradeEntryColumns) {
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

/** 这名学生的成绩是否已经填完（有备注也算完成）。 */
export function rowComplete(row: GradeEntryStudent, columns: GradeEntryColumns) {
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

export function isInvalidScore(value: string) {
  if (!String(value || '').trim()) return false;
  const numeric = Number(value);
  return !Number.isFinite(numeric) || numeric < 0 || numeric > 100;
}

/**
 * 一次遍历统计已填/未完成/格式有误的人数，避免大表格上扫三遍。
 *
 * filled 是「动过笔」的人数（有任一成绩或备注就算），
 * missing 是「必填项没齐」的人数，两者可以重叠，
 * 所以另外给出 completed（= 总数 − missing），让界面能用一组互补数字说话。
 */
export function summarizeRows(rows: GradeEntryStudent[], columns: GradeEntryColumns | null) {
  let filled = 0;
  let missing = 0;
  let invalid = 0;
  for (const row of rows) {
    if (row.zhcj || row.bz || SCORE_KEYS.some((key) => String(row[key] || '').trim())) filled += 1;
    if (columns && !rowComplete(row, columns)) missing += 1;
    if (
      SCORE_KEYS.some((key) => isInvalidScore(row[key]))
      || Boolean(columns?.zhcj.only && columns.zhcj.format !== '02' && isInvalidScore(row.zhcj))
    ) {
      invalid += 1;
    }
  }
  const completed = Math.max(0, rows.length - missing);
  return { filled, missing, invalid, completed };
}
