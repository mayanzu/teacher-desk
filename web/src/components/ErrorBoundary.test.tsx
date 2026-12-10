import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

function Boom({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error('课表渲染失败');
  return <p>正常内容</p>;
}

describe('ErrorBoundary', () => {
  it('子组件正常时不渲染降级块', () => {
    render(
      <ErrorBoundary scope="周课表">
        <Boom shouldThrow={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByText('正常内容')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('子组件抛错时渲染带 scope 的降级块，并保留错误信息', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary scope="周课表">
        <Boom shouldThrow />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('周课表出错了')).toBeTruthy();
    expect(screen.getByText('课表渲染失败')).toBeTruthy();
    spy.mockRestore();
  });

  it('点「重试」会重新尝试渲染；若子组件仍在抛错则继续降级而不是白屏', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    render(
      <ErrorBoundary scope="成绩录入">
        <Boom shouldThrow />
      </ErrorBoundary>,
    );
    expect(screen.getByText('成绩录入出错了')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '重试' }));
    expect(screen.getByText('成绩录入出错了')).toBeTruthy();
    expect(screen.getByText('课表渲染失败')).toBeTruthy();
    spy.mockRestore();
  });

  it('resetKey 变化时自动清掉错误状态', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <ErrorBoundary scope="周课表" resetKey="schedule:2025">
        <Boom shouldThrow />
      </ErrorBoundary>,
    );
    expect(screen.getByText('周课表出错了')).toBeTruthy();

    rerender(
      <ErrorBoundary scope="周课表" resetKey="schedule:2026">
        <Boom shouldThrow={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByText('正常内容')).toBeTruthy();
    spy.mockRestore();
  });
});
