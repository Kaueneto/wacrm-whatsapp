import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UauError } from '@/lib/uau/client';
import { defaultPortfolioSetup } from './setup';
const h = vi.hoisted(() => ({
  admin: vi.fn(),
  settings: vi.fn(),
  revision: vi.fn(),
  plan: vi.fn(),
  execute: vi.fn(),
}));
vi.mock('@/lib/ai/admin-client', () => ({ supabaseAdmin: h.admin }));
vi.mock('@/lib/uau/connection-store', () => ({
  getUauConnectionRevision: h.revision,
}));
vi.mock('./query-plan', () => ({ createPortfolioPlan: h.plan }));
vi.mock('./sync', () => ({
  loadPortfolioSetup: h.settings,
  executePortfolioSync: h.execute,
}));
import { enqueuePortfolioSync, processQueuedPortfolioSync } from './sync-queue';
const run = {
  id: 'run',
  account_id: 'account',
  source_revision: 'revision',
  settings_updated_at: '2026-11-30T00:00:00Z',
  lease_token: 'private-lease',
  state: 'running',
};
let rpc: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  const setup = defaultPortfolioSetup();
  setup.queries.open.id = 1;
  setup.queries.reconciliation.id = 2;
  h.settings.mockResolvedValue({ setup, updatedAt: run.settings_updated_at });
  h.revision.mockResolvedValue('revision');
  h.plan.mockResolvedValue({ revision: 'revision', execute: vi.fn() });
  h.execute.mockResolvedValue(815);
  rpc = vi
    .fn()
    .mockResolvedValue({ data: [{ ...run, state: 'queued' }], error: null });
  h.admin.mockReturnValue({ rpc });
});
describe('manual import queue service', () => {
  it('queues without querying the ERP and returns no lease to the route', async () => {
    expect(await enqueuePortfolioSync('account', 'admin')).toEqual({
      id: 'run',
      state: 'queued',
    });
    expect(h.plan).not.toHaveBeenCalled();
    expect(h.execute).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith(
      'queue_collection_sync',
      expect.objectContaining({ p_account: 'account', p_user: 'admin' })
    );
  });
  it('returns an existing running request without starting another import', async () => {
    rpc.mockResolvedValueOnce({ data: [run], error: null });
    expect(await enqueuePortfolioSync('account', 'admin')).toEqual({
      id: 'run',
      state: 'running',
    });
  });
  it('refuses missing setup or connection without creating a queue entry', async () => {
    h.revision.mockResolvedValue(null);
    await expect(enqueuePortfolioSync('account', 'admin')).rejects.toThrow(
      'conexão'
    );
    expect(rpc).not.toHaveBeenCalled();
  });
  it('does no work when no request is eligible', async () => {
    rpc.mockResolvedValueOnce({ data: [], error: null });
    expect(
      await processQueuedPortfolioSync({ rpc } as unknown as SupabaseClient)
    ).toBe(false);
    expect(h.settings).not.toHaveBeenCalled();
  });
  it('checks the saved revision before any ERP request and records the terminal failure', async () => {
    rpc.mockResolvedValueOnce({ data: [run], error: null });
    h.settings.mockResolvedValueOnce({
      setup: defaultPortfolioSetup(),
      updatedAt: 'changed',
    });
    expect(
      await processQueuedPortfolioSync({ rpc } as unknown as SupabaseClient)
    ).toBe(true);
    expect(h.plan).not.toHaveBeenCalled();
    expect(h.execute).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith(
      'fail_collection_sync',
      expect.objectContaining({
        p_run: 'run',
        p_retryable: false,
        p_error: expect.stringContaining('configuração mudou'),
      })
    );
  });
  it('records a retryable ERP preflight failure against the already persisted request', async () => {
    rpc.mockResolvedValueOnce({ data: [run], error: null });
    h.plan.mockRejectedValueOnce(new UauError('UAU indisponível', 503));
    await processQueuedPortfolioSync({ rpc } as unknown as SupabaseClient);
    expect(rpc).toHaveBeenCalledWith(
      'fail_collection_sync',
      expect.objectContaining({
        p_error: 'UAU indisponível',
        p_retryable: true,
      })
    );
  });
  it('executes claimed work only after validating both settings and connection', async () => {
    rpc.mockResolvedValueOnce({ data: [run], error: null });
    await processQueuedPortfolioSync({ rpc } as unknown as SupabaseClient);
    expect(h.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        run,
        plan: expect.objectContaining({ revision: 'revision' }),
      })
    );
  });
});
