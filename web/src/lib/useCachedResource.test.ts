import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api';
import { useCachedResource } from './useCachedResource';

interface Payload {
  items: string[];
}

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useCachedResource', () => {
  it('有缓存快照时首帧直接给数据，不进入加载态', () => {
    const load = vi.fn(async () => ({ items: ['cached'] }));
    const { result } = renderHook(() =>
      useCachedResource<Payload>({
        key: 'k1',
        readCache: () => ({ items: ['cached'] }),
        load,
        onUnauthorized: () => {},
      }),
    );
    expect(result.current.data).toEqual({ items: ['cached'] });
    expect(result.current.loading).toBe(false);
  });

  it('没有缓存时进入加载态，请求成功后给出数据', async () => {
    const load = vi.fn(async () => ({ items: ['fresh'] }));
    const { result } = renderHook(() =>
      useCachedResource<Payload>({ key: 'k1', readCache: () => undefined, load, onUnauthorized: () => {} }),
    );
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual({ items: ['fresh'] });
    expect(result.current.error).toBe('');
  });

  it('刷新失败时保留旧数据，只给非阻塞提示（R06）', async () => {
    const load = vi.fn(async () => ({ items: ['fresh'] }));
    const { result, rerender } = renderHook(
      ({ key }) =>
        useCachedResource<Payload>({
          key,
          readCache: () => undefined,
          load,
          force: () => true,
          onUnauthorized: () => {},
        }),
      { initialProps: { key: 'k1' } },
    );
    await waitFor(() => expect(result.current.data).toEqual({ items: ['fresh'] }));

    load.mockRejectedValueOnce(new ApiError('offline', 503));
    rerender({ key: 'k2' });

    await waitFor(() => expect(result.current.warning).toContain('刷新失败'));
    expect(result.current.data).toEqual({ items: ['fresh'] });
    expect(result.current.error).toBe('');
  });

  it('force 传函数时在每次拉取前求值', async () => {
    const force = vi.fn(() => true);
    const load = vi.fn(async () => ({ items: [] }));
    const { rerender } = renderHook(
      ({ key }) =>
        useCachedResource<Payload>({ key, readCache: () => undefined, load, force, onUnauthorized: () => {} }),
      { initialProps: { key: 'k1' } },
    );
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(load).toHaveBeenLastCalledWith(true);

    rerender({ key: 'k2' });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(force).toHaveBeenCalledTimes(2);
  });

  it('完全没有数据时失败才给整块错误', async () => {
    const load = vi.fn(async () => {
      throw new ApiError('offline', 503);
    });
    const { result } = renderHook(() =>
      useCachedResource<Payload>({ key: 'k1', readCache: () => undefined, load, onUnauthorized: () => {} }),
    );
    await waitFor(() => expect(result.current.error).toBe('offline'));
    expect(result.current.data).toBeNull();
    expect(result.current.warning).toBe('');
  });

  it('401 时走 onUnauthorized，不写错误态', async () => {
    const onUnauthorized = vi.fn();
    const load = vi.fn(async () => {
      throw new ApiError('登录过期', 401);
    });
    const { result } = renderHook(() =>
      useCachedResource<Payload>({ key: 'k1', readCache: () => undefined, load, onUnauthorized }),
    );
    await waitFor(() => expect(onUnauthorized).toHaveBeenCalledTimes(1));
    expect(result.current.error).toBe('');
  });

  it('501 时标记为开发中而不是错误', async () => {
    const load = vi.fn(async () => {
      throw new ApiError('该模块解析开发中', 501);
    });
    const { result } = renderHook(() =>
      useCachedResource<Payload>({ key: 'k1', readCache: () => undefined, load, onUnauthorized: () => {} }),
    );
    await waitFor(() => expect(result.current.pending).toBe('该模块解析开发中'));
    expect(result.current.error).toBe('');
    expect(result.current.loading).toBe(false);
  });

  it('key 变化会重新拉取，且旧请求的结果不会覆盖新查询', async () => {
    const first = deferred<Payload>();
    const second = deferred<Payload>();
    const load = vi.fn((_force: boolean) => (load.mock.calls.length === 1 ? first.promise : second.promise));
    const { result, rerender } = renderHook(
      ({ key }) =>
        useCachedResource<Payload>({ key, readCache: () => undefined, load, onUnauthorized: () => {} }),
      { initialProps: { key: 'term-a' } },
    );

    rerender({ key: 'term-b' });
    await act(async () => {
      second.resolve({ items: ['B'] });
    });
    await waitFor(() => expect(result.current.data).toEqual({ items: ['B'] }));

    await act(async () => {
      first.resolve({ items: ['A'] });
    });
    expect(result.current.data).toEqual({ items: ['B'] });
  });

  it('enabled 为 false 时不发请求', () => {
    const load = vi.fn(async () => ({ items: [] }));
    renderHook(() =>
      useCachedResource<Payload>({
        key: 'k1',
        readCache: () => undefined,
        load,
        enabled: false,
        onUnauthorized: () => {},
      }),
    );
    expect(load).not.toHaveBeenCalled();
  });
});
