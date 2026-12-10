import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmProvider, useConfirm, type ConfirmOptions } from './ConfirmDialog';

function Harness({ onResult, options }: { onResult: (value: boolean) => void; options?: Partial<ConfirmOptions> }) {
  const confirm = useConfirm();
  return (
    <button
      type="button"
      onClick={async () => {
        onResult(await confirm({ title: '提交成绩', message: '提交后无法自行修改。', ...options }));
      }}
    >
      打开确认
    </button>
  );
}

function setup(options?: Partial<ConfirmOptions>) {
  const onResult = vi.fn();
  const user = userEvent.setup();
  render(
    <ConfirmProvider>
      <Harness onResult={onResult} options={options} />
    </ConfirmProvider>,
  );
  return { onResult, user };
}

describe('ConfirmDialog', () => {
  it('点「确定」返回 true 并关闭弹窗', async () => {
    const { onResult, user } = setup();
    await user.click(screen.getByRole('button', { name: '打开确认' }));

    expect(screen.getByRole('heading', { name: '提交成绩' })).toBeTruthy();
    expect(screen.getByText('提交后无法自行修改。')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '确定' }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(true));
    expect(screen.queryByRole('heading', { name: '提交成绩' })).toBeNull();
  });

  it('点「取消」返回 false', async () => {
    const { onResult, user } = setup();
    await user.click(screen.getByRole('button', { name: '打开确认' }));
    await user.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
  });

  it('点遮罩返回 false', async () => {
    const { onResult, user } = setup();
    await user.click(screen.getByRole('button', { name: '打开确认' }));
    fireEvent.mouseDown(document.querySelector('dialog.confirm-sheet') as HTMLDialogElement);
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
  });

  it('默认焦点在「取消」上，破坏性操作不会被回车直接执行', async () => {
    const { user } = setup({ tone: 'danger' });
    await user.click(screen.getByRole('button', { name: '打开确认' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: '取消' })));
  });

  it('danger 语气使用警示按钮样式，并支持自定义按钮文案', async () => {
    const { user } = setup({ tone: 'danger', confirmText: '清空并设置', cancelText: '再想想' });
    await user.click(screen.getByRole('button', { name: '打开确认' }));
    expect(screen.getByRole('button', { name: '清空并设置' }).className).toContain('danger');
    expect(screen.getByRole('button', { name: '再想想' })).toBeTruthy();
  });

  it('上一个弹窗未关闭时再开一个，前一个按取消结掉', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const user = userEvent.setup();

    function Double() {
      const confirm = useConfirm();
      return (
        <>
          <button type="button" onClick={async () => first(await confirm({ title: '第一个', message: 'a' }))}>一</button>
          <button type="button" onClick={async () => second(await confirm({ title: '第二个', message: 'b' }))}>二</button>
        </>
      );
    }

    render(
      <ConfirmProvider>
        <Double />
      </ConfirmProvider>,
    );

    await user.click(screen.getByRole('button', { name: '一' }));
    await user.click(screen.getByRole('button', { name: '二' }));

    await waitFor(() => expect(first).toHaveBeenCalledWith(false));
    expect(screen.getByRole('heading', { name: '第二个' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '确定' }));
    await waitFor(() => expect(second).toHaveBeenCalledWith(true));
  });

  it('在 Provider 之外使用会直接报错，而不是静默降级', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Harness onResult={vi.fn()} />)).toThrow(/ConfirmProvider/);
    spy.mockRestore();
  });
});
