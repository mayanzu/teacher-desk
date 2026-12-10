import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// 没有开启 vitest globals，Testing Library 不会自动注册清理钩子，这里手动补上，
// 否则上一个用例渲染的 DOM 会留给下一个用例，getByRole 会撞到多个元素。
afterEach(() => {
  cleanup();
});

// jsdom 不实现 <dialog> 的模态行为，这里补一个够用的替身：
// showModal/close 维护 open 状态并派发 close 事件，测试里的弹窗断言依赖它。
if (typeof HTMLDialogElement !== 'undefined') {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & {
    showModal?: () => void;
    show?: () => void;
  };
  if (!proto.showModal) {
    proto.show = function show(this: HTMLDialogElement) {
      this.open = true;
    };
    proto.showModal = function showModal(this: HTMLDialogElement) {
      this.open = true;
      this.setAttribute('open', '');
    };
    proto.close = function close(this: HTMLDialogElement, returnValue?: string) {
      if (!this.open) return;
      this.open = false;
      this.removeAttribute('open');
      if (returnValue !== undefined) this.returnValue = returnValue;
      this.dispatchEvent(new Event('close'));
    };
  }
}

if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}
