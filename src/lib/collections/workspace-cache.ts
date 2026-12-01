import type { CollectionSummary } from './portfolio-types';
import type { PortfolioRunStatus } from './run-status';
import { createContractDetailsCache } from './client-details-cache';

export interface PortfolioPayload {
  contracts: CollectionSummary[];
  revision?: string;
  run: PortfolioRunStatus | null;
}
export interface PortfolioSettingsPayload {
  settings: { setup: unknown; updated_at: string } | null;
}

/** Owned by the authenticated dashboard, survives page navigation only.
 * Stale values remain immediately readable while a background refresh runs. */
export function createPortfolioWorkspaceCache({
  fetcher = fetch,
  now = Date.now,
  ttl = 60_000,
}: { fetcher?: typeof fetch; now?: () => number; ttl?: number } = {}) {
  function resource<T>(url: string) {
    let value: T | undefined;
    let expires = 0;
    let generation = 0;
    let pending: Promise<T> | undefined;
    return {
      read: () => value,
      invalidate() {
        generation++;
        expires = 0;
        pending = undefined;
      },
      load(): Promise<T> {
        if (pending) return pending;
        if (value !== undefined && expires > now())
          return Promise.resolve(value);
        const version = generation;
        pending = (async () => {
          const response = await fetcher(url, {
            cache: 'no-store',
            signal: AbortSignal.timeout(45_000),
          });
          const body = await response.json();
          if (!response.ok)
            throw new Error(body.error || 'Falha ao carregar a carteira.');
          if (version === generation) {
            value = body;
            expires = now() + ttl;
          }
          return body as T;
        })().finally(() => {
          if (version === generation) pending = undefined;
        });
        return pending;
      },
    };
  }
  const portfolio = resource<PortfolioPayload>(
    '/api/integrations/uau/portfolio'
  );
  const settings = resource<PortfolioSettingsPayload>(
    '/api/integrations/uau/portfolio-settings'
  );
  return {
    portfolio,
    settings,
    details: createContractDetailsCache({ fetcher, now }),
    invalidate() {
      portfolio.invalidate();
      settings.invalidate();
    },
  };
}
