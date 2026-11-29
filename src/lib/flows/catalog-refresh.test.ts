import { afterEach, describe, expect, it, vi } from 'vitest';
import { subscribeRoutingRefresh } from './catalog-refresh';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('routing catalog refresh across tabs', () => {
  it('refreshes on return and reconnect, skips hidden tabs and cleans up on exit', () => {
    vi.useFakeTimers();
    const browser = Object.assign(new EventTarget(), { setInterval, clearInterval });
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('window', browser);
    vi.stubGlobal('document', page);
    const refresh = vi.fn();
    const stop = subscribeRoutingRefresh(refresh);
    browser.dispatchEvent(new Event('focus'));
    browser.dispatchEvent(new Event('online'));
    vi.advanceTimersByTime(30_000);
    expect(refresh).toHaveBeenCalledTimes(3);
    page.visibilityState = 'hidden';
    page.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(60_000);
    expect(refresh).toHaveBeenCalledTimes(3);
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(refresh).toHaveBeenCalledTimes(4);
    stop();
    browser.dispatchEvent(new Event('focus'));
    browser.dispatchEvent(new Event('online'));
    page.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(60_000);
    expect(refresh).toHaveBeenCalledTimes(4);
  });
});
