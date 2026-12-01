import { describe, expect, it, vi } from 'vitest';
import { createPortfolioWorkspaceCache } from './workspace-cache';

const payload = { contracts: [], revision: 'rev1', run: null };

describe('authenticated portfolio navigation cache', () => {
  it('shares an unfinished request across navigation and reopens instantly without fetching again', async () => {
    let finish!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const cache = createPortfolioWorkspaceCache({ fetcher });
    const firstPage = cache.portfolio.load();
    expect(cache.portfolio.load()).toBe(firstPage);
    finish(Response.json(payload));
    await firstPage;
    expect(cache.portfolio.read()).toEqual(payload);
    for (let i = 0; i < 10; i++) await cache.portfolio.load();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('keeps stale data immediately readable while refreshing expired data in the background', async () => {
    let now = 0;
    const fetcher = vi.fn<typeof fetch>(async () => Response.json(payload));
    const cache = createPortfolioWorkspaceCache({
      fetcher,
      now: () => now,
      ttl: 100,
    });
    await cache.portfolio.load();
    now = 101;
    fetcher.mockResolvedValueOnce(
      Response.json({ ...payload, revision: 'rev2' })
    );
    const refresh = cache.portfolio.load();
    expect(cache.portfolio.read()?.revision).toBe('rev1');
    await refresh;
    expect(cache.portfolio.read()?.revision).toBe('rev2');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('invalidates settings and contracts after a save and does not let an older in-flight request overwrite them', async () => {
    let finishOld!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>(async (url) =>
      Response.json(
        String(url).endsWith('portfolio-settings')
          ? { settings: null }
          : payload
      )
    );
    const cache = createPortfolioWorkspaceCache({ fetcher });
    await cache.settings.load();
    fetcher.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOld = resolve;
        })
    );
    const old = cache.portfolio.load();
    cache.invalidate();
    fetcher.mockResolvedValueOnce(
      Response.json({ ...payload, revision: 'new-import' })
    );
    await cache.portfolio.load();
    finishOld(Response.json(payload));
    await old;
    expect(cache.portfolio.read()?.revision).toBe('new-import');
    await cache.settings.load();
    expect(
      fetcher.mock.calls.filter(([url]) =>
        String(url).endsWith('portfolio-settings')
      )
    ).toHaveLength(2);
  });
  it('preserves the cached board on a refresh error and allows a retry', async () => {
    let now = 0;
    const fetcher = vi.fn<typeof fetch>(async () => Response.json(payload));
    const cache = createPortfolioWorkspaceCache({
      fetcher,
      now: () => now,
      ttl: 1,
    });
    await cache.portfolio.load();
    now = 2;
    fetcher.mockResolvedValueOnce(
      Response.json({ error: 'Indisponível' }, { status: 503 })
    );
    await expect(cache.portfolio.load()).rejects.toThrow('Indisponível');
    expect(cache.portfolio.read()).toEqual(payload);
    await expect(cache.portfolio.load()).resolves.toEqual(payload);
  });
  it('does not share private data or pending requests between authenticated workspace instances', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json(payload));
    const first = createPortfolioWorkspaceCache({ fetcher });
    const second = createPortfolioWorkspaceCache({ fetcher });
    await first.portfolio.load();
    expect(second.portfolio.read()).toBeUndefined();
    await second.portfolio.load();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
