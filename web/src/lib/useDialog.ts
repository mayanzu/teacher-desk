import { useEffect, useRef } from 'react';

/**
 * 用原生 <dialog> 承载模态框：焦点陷阱、Esc 关闭、背景惰化都由浏览器保证，
 * 不需要自己监听全局 keydown 或手动管理 aria-hidden。
 *
 * @param open 是否打开
 * @param onClose 用户按 Esc 或点关闭按钮时触发
 */
export function useDialog(open: boolean, onClose?: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open]);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    // 关闭分两种：受控（open 变 false 时我们主动 close）与用户操作（Esc / 关闭按钮）。
    // 两种都会派发 close 事件，这里统一回调给调用方。
    const handleClose = () => onCloseRef.current?.();
    node.addEventListener('close', handleClose);
    return () => node.removeEventListener('close', handleClose);
  }, []);

  return ref;
}
