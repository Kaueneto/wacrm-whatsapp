import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSyncProgress } from './sync-progress';
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
it('renews an idle API call without pretending that financial progress advanced', async () => {
  const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
  const progress = createSyncProgress({ rpc } as unknown as SupabaseClient, {
    id: 'run',
    lease_token: 'token',
  });
  await vi.advanceTimersByTimeAsync(40000);
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(rpc).toHaveBeenLastCalledWith('progress_collection_sync', {
    p_run: 'run',
    p_token: 'token',
  });
  await progress.stop();
  await vi.advanceTimersByTimeAsync(40000);
  expect(rpc).toHaveBeenCalledTimes(2);
});
it('stops starting ERP operations when the worker loses its reservation', async () => {
  const rpc = vi
    .fn()
    .mockResolvedValue({ data: null, error: { code: 'P0001' } });
  const progress = createSyncProgress({ rpc } as unknown as SupabaseClient, {
    id: 'run',
    lease_token: 'token',
  });
  await vi.advanceTimersByTimeAsync(20000);
  const operation = vi.fn();
  await expect(progress.measure('financialMs', operation)).rejects.toThrow(
    'reserva'
  );
  expect(operation).not.toHaveBeenCalled();
  await progress.stop();
});
