import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmProvider } from './ConfirmDialog';
import { InternshipLogs } from './InternshipLogs';
import type { InternshipLogItem, InternshipLogsData } from '../types';

const mocks = vi.hoisted(() => ({
  internshipLogs: vi.fn((_term: string, _options?: { refresh?: boolean }) => Promise.resolve<unknown>(undefined)),
  internshipGrade: vi.fn((_term: string, _includeReviewed?: boolean, _writeBack?: boolean) => Promise.resolve<unknown>(undefined)),
  readApiCache: vi.fn((_key: string, _term: string) => undefined),
}));

vi.mock('../api', () => ({
  api: {
    internshipLogs: mocks.internshipLogs,
    internshipGrade: mocks.internshipGrade,
    internshipLogDetail: vi.fn(),
  },
  readApiCache: mocks.readApiCache,
  errorMessage: (err: unknown) => String((err as Error)?.message || err),
  isUnauthorized: () => false,
}));

function logItem(overrides: Partial<InternshipLogItem> = {}): InternshipLogItem {
  return {
    type: 'weekly',
    id: 'w1',
    studentId: '2301010558',
    name: '姚顺轩',
    title: '交换机变更初次体验',
    company: '上海南天电脑系统有限公司',
    position: '网络工程师',
    period: '2026-09-07 至 2026-09-13',
    submittedAt: '2026-11-17',
    reviewed: true,
    reviewedAt: '2026-11-18',
    score: 82,
    comment: '内容具体。',
    logCount: null,
    ...overrides,
  };
}

function payload(items: InternshipLogItem[]): InternshipLogsData {
  return {
    term: '2026,0',
    items,
    counts: {
      weekly: items.filter((item) => item.type === 'weekly').length,
      monthly: items.filter((item) => item.type === 'monthly').length,
      daily: items.filter((item) => item.type === 'daily').length,
    },
    total: items.length,
    note: '',
  };
}

function renderPage() {
  const user = userEvent.setup();
  render(
    <ConfirmProvider>
      <InternshipLogs term="2026,0" onUnauthorized={vi.fn()} />
    </ConfirmProvider>,
  );
  return { user };
}

describe('InternshipLogs 写回入口', () => {
  it('本学期没有记录时，写回按钮不可点', async () => {
    mocks.internshipLogs.mockResolvedValue(payload([]));
    renderPage();

    await waitFor(() => expect(screen.getByText('当前学期没有实习日志')).toBeTruthy());
    const button = screen.getByRole('button', { name: /暂无可批阅记录/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it('全部已评阅时写回按钮不可点，不再显示成可用的黄色按钮', async () => {
    mocks.internshipLogs.mockResolvedValue(payload([logItem()]));
    renderPage();

    await waitFor(() => expect(screen.getByRole('button', { name: /全部已批阅/ })).toBeTruthy());
    const button = screen.getByRole('button', { name: /全部已批阅/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it('有待评阅记录时按钮可用，且点击后先弹确认框而不是直接写回', async () => {
    mocks.internshipLogs.mockResolvedValue(payload([logItem({ reviewed: false, score: null, comment: null })]));
    mocks.internshipGrade.mockResolvedValue({ items: [], submitted: 0, submitFailed: 0, submitSkipped: 0 });
    const { user } = renderPage();

    const button = await screen.findByRole('button', { name: /一键批阅并写回/ });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    await user.click(button);

    // 确认框出现，并且写清了范围与条数
    await waitFor(() => expect(screen.getByRole('heading', { name: '确认写回原版评阅' })).toBeTruthy());
    expect(screen.getByText(/本学期全部 1 条待评阅记录/)).toBeTruthy();
    expect(mocks.internshipGrade).not.toHaveBeenCalled();

    // 取消后不应发起写回
    await user.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(mocks.internshipGrade).not.toHaveBeenCalled());
  });

  it('确认后才发起写回', async () => {
    mocks.internshipLogs.mockResolvedValue(payload([logItem({ reviewed: false, score: null, comment: null })]));
    mocks.internshipGrade.mockResolvedValue({ items: [], submitted: 0, submitFailed: 0, submitSkipped: 0 });
    const { user } = renderPage();

    await user.click(await screen.findByRole('button', { name: /一键批阅并写回/ }));
    await user.click(await screen.findByRole('button', { name: '确认写回' }));

    await waitFor(() => expect(mocks.internshipGrade).toHaveBeenCalledWith('2026,0', false, true));
  });
});
