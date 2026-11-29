import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultPortfolioSetup } from './setup';
const sync = vi.hoisted(() => ({ begin: vi.fn(), execute: vi.fn() }));
vi.mock('./sync', () => ({
  beginPortfolioSync: sync.begin,
  executePortfolioSync: sync.execute,
}));
import { processCollectionScheduleTick } from './schedule-worker';

function database(claimed = true, linkError = false, resultError = false) {
  const setup = defaultPortfolioSetup();
  setup.schedule.enabled = true;
  setup.queries.open.id = 144;
  setup.queries.reconciliation.id = 145;
  const operations: {
    table: string;
    patch: Record<string, unknown>;
    filters: [string, unknown][];
  }[] = [];
  const db = {
    rpc: vi.fn().mockResolvedValue({
      data: claimed
        ? [
            {
              account_id: 'account',
              updated_by: 'admin',
              updated_at: '2026-11-27T11:00:00Z',
              schedule_lease: 'lease',
              setup,
            },
          ]
        : [],
      error: null,
    }),
    from: (table: string) => ({
      update: (patch: Record<string, unknown>) => {
        const operation = { table, patch, filters: [] as [string, unknown][] };
        operations.push(operation);
        const query = {
          eq: (key: string, value: unknown) => {
            operation.filters.push([key, value]);
            return query;
          },
          then: (resolve: (value: unknown) => unknown) =>
            Promise.resolve({
              error:
                table === 'collection_schedule_executions' &&
                ((linkError && Object.keys(patch).length === 1) ||
                  (resultError && !!patch.finished_at))
                  ? { message: 'unavailable' }
                  : null,
            }).then(resolve),
        };
        return query;
      },
    }),
  };
  return { db, operations };
}
const job = { run: { id: 'job', lease_token: 'run-lease' } };
beforeEach(() => {
  vi.clearAllMocks();
  sync.begin.mockResolvedValue(job);
  sync.execute.mockResolvedValue(3);
});

describe('collection schedule worker', () => {
  it('does not repeat a successful import if saving its final log fails', async () => {
    const { db, operations } = database(true, false, true);
    await expect(
      processCollectionScheduleTick(db as unknown as SupabaseClient)
    ).rejects.toThrow('salvar o resultado');
    expect(sync.execute).toHaveBeenCalledTimes(1);
    expect(
      operations.find(
        (op) =>
          op.table === 'collection_portfolio_settings' &&
          op.patch.schedule_next_at
      )
    ).toBeDefined();
    expect(operations.at(-1)?.patch).toEqual({
      schedule_lease: null,
      schedule_lease_until: null,
    });
  });
  it('does no work when nothing is due', async () => {
    const { db, operations } = database(false);
    expect(
      await processCollectionScheduleTick(db as unknown as SupabaseClient)
    ).toBe(false);
    expect(sync.begin).not.toHaveBeenCalled();
    expect(operations).toEqual([]);
  });
  it('links and completes the durable attempt and protects schedule updates with its revision and lease', async () => {
    const { db, operations } = database();
    expect(
      await processCollectionScheduleTick(db as unknown as SupabaseClient)
    ).toBe(true);
    expect(sync.begin).toHaveBeenCalledWith(
      'account',
      'admin',
      '2026-11-27T11:00:00Z'
    );
    expect(sync.execute).toHaveBeenCalledWith(job);
    const history = operations.filter(
      (op) => op.table === 'collection_schedule_executions'
    );
    expect(history[0].patch).toEqual({ sync_run_id: 'job' });
    expect(history[1].patch).toMatchObject({
      state: 'succeeded',
      total_contracts: 3,
      error: null,
    });
    expect(
      history.every((op) =>
        op.filters.some(
          ([key, value]) => key === 'account_id' && value === 'account'
        )
      )
    ).toBe(true);
    const scheduling = operations.find((op) => op.patch.schedule_next_at);
    expect(scheduling?.filters).toContainEqual([
      'updated_at',
      '2026-11-27T11:00:00Z',
    ]);
    expect(scheduling?.filters).toContainEqual(['schedule_lease', 'lease']);
    expect(
      Date.parse(String(scheduling?.patch.schedule_next_at))
    ).toBeGreaterThan(Date.now());
    expect(operations.at(-1)?.patch).toEqual({
      schedule_lease: null,
      schedule_lease_until: null,
    });
  });
  it('keeps a preflight failure even though no import was started', async () => {
    sync.begin.mockRejectedValueOnce(Error('Conexão indisponível'));
    const { db, operations } = database();
    await expect(
      processCollectionScheduleTick(db as unknown as SupabaseClient)
    ).rejects.toThrow('Conexão indisponível');
    expect(sync.execute).not.toHaveBeenCalled();
    expect(operations[0]).toMatchObject({
      table: 'collection_schedule_executions',
      patch: { state: 'failed', error: 'Conexão indisponível' },
    });
    const schedule = operations.find((op) => op.patch.schedule_error);
    expect(
      Date.parse(String(schedule?.patch.schedule_next_at)) - Date.now()
    ).toBeGreaterThan(290000);
    expect(operations.at(-1)?.patch).toEqual({
      schedule_lease: null,
      schedule_lease_until: null,
    });
  });
  it('records import failures with the linked run', async () => {
    sync.execute.mockRejectedValueOnce(Error('Consulta incompleta'));
    const { db, operations } = database();
    await expect(
      processCollectionScheduleTick(db as unknown as SupabaseClient)
    ).rejects.toThrow('Consulta incompleta');
    expect(
      operations.find((op) => op.patch.state === 'failed')?.patch
    ).toMatchObject({ sync_run_id: 'job', error: 'Consulta incompleta' });
  });
  it('does not import if history cannot be linked and releases the abandoned run', async () => {
    const { db, operations } = database(true, true);
    await expect(
      processCollectionScheduleTick(db as unknown as SupabaseClient)
    ).rejects.toThrow('vincular');
    expect(sync.execute).not.toHaveBeenCalled();
    expect(
      operations.find((op) => op.table === 'collection_sync_runs')?.patch.state
    ).toBe('failed');
  });
  it('does not issue UAU queries if claiming the schedule fails', async () => {
    const { db } = database();
    db.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'unavailable' },
    });
    await expect(
      processCollectionScheduleTick(db as unknown as SupabaseClient)
    ).rejects.toThrow('migration 110');
    expect(sync.begin).not.toHaveBeenCalled();
  });
});
