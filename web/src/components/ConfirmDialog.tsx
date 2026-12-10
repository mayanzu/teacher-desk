import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export interface ConfirmOptions {
  /** 短标题，写清「要做什么」，例如「提交成绩」。 */
  title: string;
  /** 正文，写清后果。 */
  message: string;
  confirmText?: string;
  cancelText?: string;
  /** danger 用于不可撤销的操作，按钮用警示色。 */
  tone?: 'default' | 'danger';
}

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

interface PendingConfirm {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

const ConfirmContext = createContext<ConfirmFn | null>(null);

/**
 * 统一的破坏性操作确认：替代 window.confirm，风格与页面一致，
 * 支持 Esc / 点遮罩取消，并保证「取消」也是一次完整的结果（不会悬空 Promise）。
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  // resolve 必须在事件回调里同步可取，用 ref 存一份避免闭包读到旧值。
  const pendingRef = useRef<PendingConfirm | null>(null);
  const titleId = useId();
  const messageId = useId();

  const settle = useCallback((value: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    current?.resolve(value);
  }, []);

  const confirm = useCallback<ConfirmFn>((options) => {
    return new Promise<boolean>((resolve) => {
      // 上一个弹窗还没关就又来一个：先按「取消」结掉，避免两个弹窗叠在一起。
      pendingRef.current?.resolve(false);
      pendingRef.current = { options, resolve };
      setPending({ options, resolve });
    });
  }, []);

  useEffect(() => {
    const node = dialogRef.current;
    if (!node) return;
    if (pending && !node.open) {
      node.showModal();
      // 默认焦点放在「取消」上：破坏性操作按回车不应该直接执行。
      cancelRef.current?.focus();
    }
    if (!pending && node.open) node.close();
  }, [pending]);

  // 卸载时结掉未决的 Promise，调用方不会永远 await 下去。
  useEffect(() => () => { pendingRef.current?.resolve(false); }, []);

  const value = useMemo(() => confirm, [confirm]);
  const options = pending?.options;

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <dialog
        ref={dialogRef}
        className="sheet confirm-sheet"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        onClose={() => settle(false)}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) settle(false);
        }}
      >
        {options && (
          <>
            <div className="sheet-head">
              <span className="sheet-dot" aria-hidden="true" />
              <div>
                <h2 id={titleId}>{options.title}</h2>
              </div>
            </div>
            <div className="confirm-body">
              <p id={messageId}>{options.message}</p>
            </div>
            <div className="confirm-foot">
              <button ref={cancelRef} className="kbtn ghost" type="button" onClick={() => settle(false)}>
                {options.cancelText ?? '取消'}
              </button>
              <button
                className={options.tone === 'danger' ? 'kbtn danger' : 'kbtn primary'}
                type="button"
                onClick={() => settle(true)}
              >
                {options.confirmText ?? '确定'}
              </button>
            </div>
          </>
        )}
      </dialog>
    </ConfirmContext.Provider>
  );
}

/** 取确认函数；必须在 <ConfirmProvider> 内部使用。 */
export function useConfirm(): ConfirmFn {
  const context = useContext(ConfirmContext);
  if (!context) throw new Error('useConfirm 必须在 <ConfirmProvider> 内部使用');
  return context;
}
