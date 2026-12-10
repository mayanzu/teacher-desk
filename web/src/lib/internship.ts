import type { InternshipGradeItem, InternshipLogItem, InternshipLogType } from '../types';

export const INTERNSHIP_TYPES: Record<InternshipLogType, { label: string }> = {
  weekly: { label: '周总结' },
  monthly: { label: '月总结' },
  daily: { label: '实习日志' },
};

export function typeLabel(type: InternshipLogType): string {
  return INTERNSHIP_TYPES[type]?.label || type;
}

/** 周志与批阅结果共用的稳定主键：类型 + 原版记录号。 */
export function keyOf(item: Pick<InternshipLogItem, 'type' | 'id'>): string {
  return `${item.type}:${item.id}`;
}

export function bandFor(score: number | null): string {
  if (score === null) return '未评分';
  if (score >= 90) return '优秀';
  if (score >= 80) return '良好';
  if (score >= 70) return '中等';
  return '及格';
}

export function dateText(item: InternshipLogItem): string {
  if (item.period) return item.period;
  return item.submittedAt || '—';
}

export function reviewTimeText(value: string | null): string {
  if (!value) return '';
  if (!value.includes('T')) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date
    .toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    .replaceAll('/', '-');
}

/** CSV 单元格：统一加引号，转义内部引号，并对以 = + - @ 开头的文本加前缀防公式注入。 */
export function csvCell(value: unknown): string {
  let text = String(value ?? '').replace(/\r?\n/g, ' ');
  if (!/^-?\d+(?:\.\d+)?$/.test(text) && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

const CSV_HEADER = ['类型', '学号', '姓名', '标题', '实习基地', '岗位', '日期', '提交时间', '评阅状态', '分数', '评价时间', '评语'];

export function buildCsv(items: Array<InternshipLogItem | InternshipGradeItem>): string {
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
  // 开头补 UTF-8 BOM：Excel 不加它会把中文识别成乱码。
  return '﻿' + [CSV_HEADER.map(csvCell).join(','), ...body.map((row) => row.map(csvCell).join(','))].join('\r\n');
}

export function exportCsv(items: Array<InternshipLogItem | InternshipGradeItem>, filename: string): void {
  const blob = new Blob([buildCsv(items)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
