'use client';
import { useEffect, useMemo, useState } from 'react';
import type { CollectionSummary } from '@/lib/collections/portfolio-types';
import type {
  AttendanceScope,
  CustomerAttendanceCategories,
  SavedCustomerAttendances,
} from '@/lib/collections/attendance-categories';

type SavedCustomer = {
  categories: SavedCustomerAttendances;
  updatedAt: string | null;
  failed: boolean;
};
export function usePortfolioAttendanceCategories(
  contracts: CollectionSummary[],
  revision: string,
  enabled: boolean,
  scope: AttendanceScope
) {
  const [reload, setReload] = useState(0);
  const [state, setState] = useState({
    source: null as object | null,
    customers: {} as Record<number, SavedCustomer>,
    loading: false,
    error: '',
  });
  const source = useMemo(
    () => ({ revision, reload, contracts }),
    [revision, reload, contracts]
  );
  useEffect(() => {
    if (!enabled || !revision) return;
    const controller = new AbortController();
    void fetch(
      '/api/integrations/uau/portfolio/attendance-categories?revision=' +
        encodeURIComponent(revision),
      {
        cache: 'no-store',
        signal: controller.signal,
      }
    )
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok)
          throw new Error(body.error || 'Falha ao ler categorias salvas.');
        if (!controller.signal.aborted)
          setState({
            source,
            customers: body.customers,
            loading: false,
            error: '',
          });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState({
            source,
            customers: {},
            loading: false,
            error:
              error instanceof Error
                ? error.message
                : 'Falha ao ler categorias salvas.',
          });
      });
    return () => controller.abort();
  }, [enabled, revision, source]);
  const current = state.source === source;
  const customers = current ? state.customers : {};
  const categories: CustomerAttendanceCategories = {};
  for (const [id, customer] of Object.entries(customers))
    categories[Number(id)] = customer.updatedAt
      ? customer.categories[scope]
      : null;
  const ids = [
    ...new Set(
      contracts
        .map((c) => c.customerId)
        .filter(
          (id): id is number => Number.isSafeInteger(id) && Number(id) > 0
        )
    ),
  ];
  const dates = Object.values(customers)
    .flatMap((c) => (c.updatedAt ? [c.updatedAt] : []))
    .sort();
  return {
    categories,
    loading: enabled && !!revision && (!current || state.loading),
    error: current ? state.error : '',
    updatedAt: dates[0] ?? null,
    stale: Object.values(customers).filter((c) => c.failed && c.updatedAt)
      .length,
    unsynced: ids.filter((id) => !customers[id]?.updatedAt).length,
    missing: contracts.filter(
      (c) => !Number.isSafeInteger(c.customerId) || Number(c.customerId) < 1
    ).length,
    refresh: () => setReload((value) => value + 1),
  };
}
