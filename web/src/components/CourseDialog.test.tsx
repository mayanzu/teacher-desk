import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CourseDialog } from './CourseDialog';
import type { Course } from '../types';

const course: Course = {
  name: '数据结构',
  day: 1,
  slot: 3,
  room: 'A201',
  clazz: '计科2501',
  count: 42,
  weeks: '1-16',
} as unknown as Course;

describe('CourseDialog', () => {
  it('没有选中课程时不打开', () => {
    render(<CourseDialog courses={null} times={null} onClose={() => {}} />);
    const dialog = document.querySelector('dialog.course-sheet') as HTMLDialogElement;
    expect(dialog.open).toBe(false);
  });

  it('选中课程后以模态方式打开并显示详情', () => {
    render(<CourseDialog courses={[course]} times={null} onClose={() => {}} />);
    const dialog = document.querySelector('dialog.course-sheet') as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(screen.getByRole('heading', { name: '数据结构' })).toBeTruthy();
    expect(screen.getByText('A201')).toBeTruthy();
  });

  it('点「知道了」触发关闭回调', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<CourseDialog courses={[course]} times={null} onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: '知道了' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('同一个格子里的多门课会全部列出', () => {
    const second = { ...course, name: '算法设计', room: 'B102' } as Course;
    render(<CourseDialog courses={[course, second]} times={null} onClose={() => {}} />);
    // 课程名既出现在标题里，也出现在下方每一行里
    expect(screen.getAllByText('数据结构').length).toBeGreaterThan(0);
    expect(screen.getAllByText('算法设计').length).toBeGreaterThan(0);
    expect(screen.getByText('B102')).toBeTruthy();
  });
});
