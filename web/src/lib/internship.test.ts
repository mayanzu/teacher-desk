import { describe, expect, it } from 'vitest';
import type { InternshipLogItem } from '../types';
import { bandFor, buildCsv, csvCell, dateText, keyOf, reviewTimeText, typeLabel } from './internship';

const item: InternshipLogItem = {
  type: 'weekly',
  id: '42',
  studentId: '2501011232',
  name: '张三',
  title: '第 1 周总结',
  company: '某某科技',
  position: '前端',
  period: '2026-09-07 ~ 2026-09-13',
  submittedAt: '2026-09-14 10:00',
  reviewed: false,
  score: null,
  reviewedAt: null,
  comment: '',
  logCount: 3,
};

describe('typeLabel / keyOf', () => {
  it('三类日志都有中文名', () => {
    expect(typeLabel('weekly')).toBe('周总结');
    expect(typeLabel('monthly')).toBe('月总结');
    expect(typeLabel('daily')).toBe('实习日志');
  });

  it('主键由类型和记录号组成', () => {
    expect(keyOf({ type: 'weekly', id: '42' })).toBe('weekly:42');
  });
});

describe('bandFor', () => {
  it('按分数段给等级，未评分为未评分', () => {
    expect(bandFor(null)).toBe('未评分');
    expect(bandFor(95)).toBe('优秀');
    expect(bandFor(85)).toBe('良好');
    expect(bandFor(75)).toBe('中等');
    expect(bandFor(60)).toBe('及格');
  });
});

describe('dateText / reviewTimeText', () => {
  it('优先显示周期，没有周期用提交时间', () => {
    expect(dateText(item)).toBe('2026-09-07 ~ 2026-09-13');
    expect(dateText({ ...item, period: '' })).toBe('2026-09-14 10:00');
    expect(dateText({ ...item, period: '', submittedAt: '' })).toBe('—');
  });

  it('ISO 时间转成本地格式，非法值原样返回', () => {
    expect(reviewTimeText(null)).toBe('');
    expect(reviewTimeText('2026-09-14 10:00')).toBe('2026-09-14 10:00');
    expect(reviewTimeText('not-a-date')).toBe('not-a-date');
    expect(reviewTimeText('2026-09-14T02:00:00.000Z')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });
});

describe('csvCell', () => {
  it('统一加引号并转义内部引号', () => {
    expect(csvCell('a"b')).toBe('"a""b"');
  });

  it('换行压成空格，避免撑破一行', () => {
    expect(csvCell('第一行\n第二行')).toBe('"第一行 第二行"');
  });

  it('以 = + - @ 开头的文本加前缀防公式注入，纯数字不受影响', () => {
    expect(csvCell('=SUM(A1)')).toBe('"\'=SUM(A1)"');
    expect(csvCell('@import')).toBe('"\'@import"');
    expect(csvCell('-80')).toBe('"-80"');
    expect(csvCell('80')).toBe('"80"');
  });

  it('null 和 undefined 输出空单元格', () => {
    expect(csvCell(null)).toBe('""');
    expect(csvCell(undefined)).toBe('""');
  });
});

describe('buildCsv', () => {
  it('首行是表头，带 UTF-8 BOM', () => {
    const csv = buildCsv([]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv.split('\r\n')[0]).toContain('"类型","学号","姓名"');
  });

  it('每条记录一行，字段顺序与表头一致', () => {
    const csv = buildCsv([{ ...item, reviewed: true, score: 88, comment: '不错' }]);
    const rows = csv.replace('﻿', '').split('\r\n');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toContain('"周总结"');
    expect(rows[1]).toContain('"2501011232"');
    expect(rows[1]).toContain('"已评阅"');
    expect(rows[1]).toContain('"88"');
    expect(rows[1]).toContain('"不错"');
  });
});
