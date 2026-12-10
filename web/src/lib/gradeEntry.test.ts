import { describe, expect, it } from 'vitest';
import type { GradeEntryColumns, GradeEntryStudent } from '../types';
import {
  FIVE,
  SCORE_KEYS,
  computeTotal,
  isInvalidScore,
  labelOf,
  parseBulkPaste,
  parseBulkScore,
  remarkLabel,
  representativeOf,
  rowComplete,
  sameScoreValue,
  splitBulkLine,
  summarizeRows,
  valueLabel,
} from './gradeEntry';

const column = (overrides: Partial<GradeEntryColumns['pscj']> = {}) => ({
  key: 'pscj' as const,
  label: '平时成绩',
  percent: 0,
  format: '01',
  visible: false,
  ...overrides,
});

function makeColumns(overrides: Partial<GradeEntryColumns> = {}): GradeEntryColumns {
  return {
    pscj: column({ key: 'pscj', label: '平时成绩', percent: 40, visible: true }),
    zkcj: column({ key: 'zkcj', label: '期中成绩', percent: 20, visible: true }),
    mkcj: column({ key: 'mkcj', label: '期末成绩', percent: 40, visible: true }),
    jncj: column({ key: 'jncj', label: '技能成绩' }),
    zhcj: column({ key: 'zhcj', label: '综合成绩', format: '01', percent: 100, visible: true }),
    ...overrides,
  };
}

function makeRow(overrides: Partial<GradeEntryStudent> = {}): GradeEntryStudent {
  return {
    index: 1,
    studentId: '2501011232',
    name: '张三',
    className: '计科2501',
    gender: '男',
    studyType: '普通',
    pscj: '',
    zkcj: '',
    mkcj: '',
    jncj: '',
    zhcj: '',
    bz: '',
    bz1: '',
    ...overrides,
  };
}

describe('splitBulkLine', () => {
  it('制表符优先', () => {
    expect(splitBulkLine('2501011232\t80')).toEqual(['2501011232', '80']);
  });

  it('中英文逗号都能切', () => {
    expect(splitBulkLine('2501011232,80')).toEqual(['2501011232', '80']);
    expect(splitBulkLine('2501011232，80')).toEqual(['2501011232', '80']);
  });

  it('宽空白切两列，窄空白把最后一列当成绩', () => {
    expect(splitBulkLine('张三  90')).toEqual(['张三', '90']);
    expect(splitBulkLine('张三 李四 90')).toEqual(['张三 李四', '90']);
  });

  it('去掉尾部空单元格与引号', () => {
    expect(splitBulkLine('2501011232\t80\t')).toEqual(['2501011232', '80']);
    expect(splitBulkLine('"2501011232"\t"80"')).toEqual(['2501011232', '80']);
  });
});

describe('parseBulkScore', () => {
  it('百分制只接受 0–100', () => {
    expect(parseBulkScore('80', '01')).toEqual({ value: '80' });
    expect(parseBulkScore('101', '01')).toHaveProperty('error');
    expect(parseBulkScore('abc', '01')).toHaveProperty('error');
    expect(parseBulkScore('', '01')).toEqual({ error: '成绩为空' });
  });

  it('五级制接受等级词和数字，数字按等级换算成代表分', () => {
    expect(parseBulkScore('优秀', '02')).toEqual({ value: '95.02' });
    expect(parseBulkScore('92', '02')).toEqual({ value: representativeOf(labelOf(92)) });
    expect(parseBulkScore('不及格', '02')).toEqual({ value: '45.02' });
  });
});

describe('sameScoreValue', () => {
  it('五级制按代表分比较，百分制按数值比较', () => {
    expect(sameScoreValue('95.02', '优秀', '02')).toBe(true);
    expect(sameScoreValue('80', '80.0', '01')).toBe(true);
    expect(sameScoreValue('80', '81', '01')).toBe(false);
  });
});

describe('computeTotal', () => {
  it('按可见列的百分比加权', () => {
    const columns = makeColumns();
    const row = makeRow({ pscj: '80', zkcj: '90', mkcj: '70' });
    // 80×40% + 90×20% + 70×40% = 78
    expect(computeTotal(row, columns)).toBe('78');
  });

  it('缺任何一列就留空', () => {
    const columns = makeColumns();
    expect(computeTotal(makeRow({ pscj: '80', zkcj: '90' }), columns)).toBe('');
  });

  it('舞弊/缺考固定 0，缓考留空', () => {
    const columns = makeColumns();
    expect(computeTotal(makeRow({ bz: '01,0,0,,0', pscj: '90' }), columns)).toBe('0');
    expect(computeTotal(makeRow({ bz: '02,0,0,,0' }), columns)).toBe('0');
    expect(computeTotal(makeRow({ bz: '03,,0,,0', pscj: '90' }), columns)).toBe('');
  });

  it('只有综合成绩列时直接回填原值', () => {
    const columns = makeColumns({ zhcj: column({ key: 'zhcj', label: '综合成绩', format: '01', percent: 100, visible: true, only: true }) });
    expect(computeTotal(makeRow({ zhcj: '88' }), columns)).toBe('88');
  });

  it('五级制输出等级词而不是数字', () => {
    const columns = makeColumns({ zhcj: column({ key: 'zhcj', label: '综合成绩', format: '02', percent: 100, visible: true }) });
    expect(computeTotal(makeRow({ pscj: '80', zkcj: '90', mkcj: '70' }), columns)).toBe('中等');
  });
});

describe('rowComplete / isInvalidScore', () => {
  it('有备注也算完成', () => {
    const columns = makeColumns();
    expect(rowComplete(makeRow({ bz: '03,,0,,0' }), columns)).toBe(true);
    expect(rowComplete(makeRow({ pscj: '80' }), columns)).toBe(false);
  });

  it('越界与非数字都算格式有误，空值不算', () => {
    expect(isInvalidScore('101')).toBe(true);
    expect(isInvalidScore('abc')).toBe(true);
    expect(isInvalidScore('')).toBe(false);
    expect(isInvalidScore('60')).toBe(false);
  });
});

describe('summarizeRows', () => {
  it('一次遍历给出已填/未完成/有误三项统计', () => {
    const columns = makeColumns();
    const rows = [
      makeRow({ studentId: 'a', pscj: '80', zkcj: '90', mkcj: '70', zhcj: '79' }),
      makeRow({ studentId: 'b', pscj: '101' }),
      makeRow({ studentId: 'c' }),
    ];
    expect(summarizeRows(rows, columns)).toEqual({ filled: 2, missing: 2, invalid: 1, completed: 1 });
  });

  it('completed 与 missing 互为补数，界面才能用一组互补数字说话', () => {
    const columns = makeColumns();
    const rows = [
      makeRow({ studentId: 'a', pscj: '80', zkcj: '90', mkcj: '70', zhcj: '79' }),
      // 只填了期末成绩：动过笔（filled），但必填项没齐（missing）
      makeRow({ studentId: 'b', zhcj: '79' }),
      makeRow({ studentId: 'c', bz: '03,,0,,0' }),
    ];
    const summary = summarizeRows(rows, columns);
    // filled 是「动过笔」的人数：3 行都填过东西，但其中 1 行必填项没齐，
    // 所以 completed 只有 2。两者会重叠，界面必须用 completed/missing 这一对互补数字。
    expect(summary.filled).toBe(3);
    expect(summary.missing).toBe(1);
    expect(summary.completed).toBe(rows.length - summary.missing);
    expect(summary.completed + summary.missing).toBe(rows.length);
  });

  it('没有列信息时不做完成度判断', () => {
    const rows = [makeRow({ studentId: 'a' }), makeRow({ studentId: 'b', pscj: '80' })];
    expect(summarizeRows(rows, null)).toEqual({ filled: 1, missing: 0, invalid: 0, completed: 2 });
  });
});

describe('parseBulkPaste', () => {
  const rows = [
    makeRow({ studentId: '2501011232', name: '张三' }),
    makeRow({ studentId: '2501011233', name: '李四' }),
    makeRow({ studentId: '2501011234', name: '王五', bz: '02,0,0,,0' }),
  ];
  const target = column({ key: 'pscj', label: '平时成绩', percent: 40, visible: true });

  it('按学号匹配并跳过带备注的学生', () => {
    const preview = parseBulkPaste('2501011232\t80\n2501011234\t90', 'pscj', 'match', rows, target);
    expect(preview.matches).toEqual([{ studentId: '2501011232', value: '80' }]);
    expect(preview.locked).toBe(1);
    expect(preview.issues).toHaveLength(0);
  });

  it('首行是表头时自动跳过', () => {
    const preview = parseBulkPaste('学号\t成绩\n2501011232\t80', 'pscj', 'match', rows, target);
    expect(preview.matches).toEqual([{ studentId: '2501011232', value: '80' }]);
  });

  it('同名多人时报错并要求改用学号', () => {
    const duplicated = [makeRow({ studentId: '1', name: '张三' }), makeRow({ studentId: '2', name: '张三' })];
    const preview = parseBulkPaste('张三\t80', 'pscj', 'match', duplicated, target);
    expect(preview.matches).toHaveLength(0);
    expect(preview.issues[0].reason).toContain('多名学生');
  });

  it('同一学号重复出现只算一次并报异常', () => {
    const preview = parseBulkPaste('2501011232\t80\n2501011232\t90', 'pscj', 'match', rows, target);
    expect(preview.matches).toEqual([{ studentId: '2501011232', value: '80' }]);
    expect(preview.issues[0].reason).toContain('重复');
  });

  it('按顺序模式逐行对应，空行与超长都会提示', () => {
    const preview = parseBulkPaste('80\n\n90\n70', 'pscj', 'order', rows, target);
    // 第 1 行 → 张三，第 2 行空行 → 李四（未填），第 3 行 → 王五（备注锁定）
    expect(preview.matches.map((item) => item.studentId)).toEqual(['2501011232']);
    expect(preview.locked).toBe(1);
    expect(preview.issues.some((issue) => issue.reason.includes('空行'))).toBe(true);
    expect(preview.issues.some((issue) => issue.reason.includes('超出'))).toBe(true);
  });

  it('会覆盖已有成绩时统计覆盖人数', () => {
    const existing = [makeRow({ studentId: '2501011232', name: '张三', pscj: '60' }), ...rows.slice(1)];
    const preview = parseBulkPaste('2501011232\t80', 'pscj', 'match', existing, target);
    expect(preview.overwrite).toBe(1);
  });

  it('成绩相同时不算覆盖', () => {
    const existing = [makeRow({ studentId: '2501011232', name: '张三', pscj: '80' }), ...rows.slice(1)];
    const preview = parseBulkPaste('2501011232\t80', 'pscj', 'match', existing, target);
    expect(preview.overwrite).toBe(0);
  });
});

describe('等级与备注工具', () => {
  it('valueLabel 把代表分还原成等级词', () => {
    expect(valueLabel('95.02')).toBe('优秀');
    expect(valueLabel('')).toBe('');
  });

  it('remarkLabel 识别三种异常备注', () => {
    expect(remarkLabel('01,0,0,,0')).toBe('舞弊');
    expect(remarkLabel('02,0,0,,0')).toBe('缺考');
    expect(remarkLabel('03,,0,,0')).toBe('缓考');
    expect(remarkLabel('')).toBe('');
  });

  it('FIVE 的分界连续且覆盖 0–100', () => {
    expect(FIVE[0].min).toBe(90);
    expect(FIVE[FIVE.length - 1].min).toBe(0);
    expect(labelOf(100)).toBe('优秀');
    expect(labelOf(0)).toBe('不及格L');
  });

  it('SCORE_KEYS 覆盖四个环节成绩列', () => {
    expect(SCORE_KEYS).toEqual(['pscj', 'zkcj', 'mkcj', 'jncj']);
  });
});
