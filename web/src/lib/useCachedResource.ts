import { useEffect, useRef, useState } from 'react';
import { errorMessage, isUnauthorized, isUnimplemented } from '../api';

export interface CachedResource<T> {
  /** 当前可显示的数据；刷新失败时保留上一次的内容（review R06）。 */
  data: T | null;
  /** 只有「既没有缓存也没有旧数据」时才会为 true。 */
  loading: boolean;
  /** 首次加载失败（没有任何可显示数据）时的错误文案。 */
  error: string;
  /** 刷新失败但仍有旧数据时的非阻塞提示。 */
  warning: string;
  /** 接口返回 501（解析功能开发中）时的服务端说明。 */
  pending: string;
}

interface Options<T> {
  /**
   * 本次查询的唯一标识：所有会影响请求的输入（学期、刷新令牌、筛选参数）都要拼进来。
   * 变化即触发重新拉取。
   */
  key: string;
  /** 读取浏览器内存缓存；返回 undefined 表示没有可显示的快照。 */
  readCache: () => T | undefined;
  /** 实际请求；force 为 true 时绕过服务端缓存。 */
  load: (force: boolean) => Promise<T>;
  /**
   * 是否强制回源（一般来自「刷新」按钮）。传函数时在每次拉取前求值——
   * useRefreshConsumer 的 forceFor 是一次性消费语义，必须在拉取时调用，不能在渲染期调用。
   */
  force?: boolean | (() => boolean);
  /** 为 false 时不发起请求（例如还没有选中的班级）。 */
  enabled?: boolean;
  onUnauthorized: () => void;
  /** 刷新失败但仍有旧数据时，提示里「正在显示…」后面的那句说明。 */
  staleHint?: string;
}

/**
 * 统一的「读缓存 → 拉数据 → 失败保留旧内容」流程。
 *
 * 页面上的表现约定（review R06）：
 * - 有缓存快照时首帧直接渲染数据，不闪加载态；
 * - 刷新失败不清空已显示的内容，只给一条非阻塞提示；
 * - 只有完全没有数据时才显示整块错误态。
 */
export function useCachedResource<T>({
  key,
  readCache,
  load,
  force = false,
  enabled = true,
  onUnauthorized,
  staleHint = '正在显示上一次加载的数据。',
}: Options<T>): CachedResource<T> {
  // 回调放 ref：调用方不必用 useCallback 包裹，查询 key 已经决定了何时重新拉取。
  const readCacheRef = useRef(readCache);
  const loadRef = useRef(load);
  const onUnauthorizedRef = useRef(onUnauthorized);
  useEffect(() => {
    readCacheRef.current = readCache;
    loadRef.current = load;
    onUnauthorizedRef.current = onUnauthorized;
  });

  const [state, setState] = useState<CachedResource<T>>(() => {
    const snapshot = enabled ? readCache() : undefined;
    return { data: snapshot ?? null, loading: enabled && !snapshot, error: '', warning: '', pending: '' };
  });

  useEffect(() => {
    if (!enabled) {
      setState({ data: null, loading: false, error: '', warning: '', pending: '' });
      return;
    }
    let cancelled = false;
    const snapshot = readCacheRef.current();
    setState((previous) => ({
      // 只有拿到缓存快照才覆盖当前内容，普通刷新失败不能先清空再失败。
      data: snapshot ?? previous.data,
      loading: !snapshot,
      error: '',
      warning: '',
      pending: '',
    }));

    const shouldForce = typeof force === 'function' ? force() : force;
    loadRef
      .current(shouldForce)
      .then((payload) => {
        if (cancelled) return;
        setState({ data: payload, loading: false, error: '', warning: '', pending: '' });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isUnauthorized(err)) {
          onUnauthorizedRef.current();
          return;
        }
        if (isUnimplemented(err)) {
          setState({ data: null, loading: false, error: '', warning: '', pending: errorMessage(err) });
          return;
        }
        const message = errorMessage(err);
        setState((previous) =>
          previous.data
            ? { ...previous, loading: false, warning: `刷新失败（${message}），${staleHint}` }
            : { data: null, loading: false, error: message, warning: '', pending: '' },
        );
      });

    return () => {
      cancelled = true;
    };
    // force 若是函数，身份每次渲染都会变；查询是否重跑由 key 决定，所以故意不放进依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, staleHint]);

  return state;
}
