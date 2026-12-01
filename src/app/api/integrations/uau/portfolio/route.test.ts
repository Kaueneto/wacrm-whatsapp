import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UauError } from '@/lib/uau/client';
const h = vi.hoisted(() => ({
  role: vi.fn(),
  queue: vi.fn(),
  rate: vi.fn(),
  begin: vi.fn(),
  execute: vi.fn(),
  revision: vi.fn(),
  setup: vi.fn(),
  cards: vi.fn(),
  inScope: vi.fn(),
  admin: vi.fn(),
}));
vi.mock('@/lib/uau/connection-store', () => ({
  getUauConnectionRevision: h.revision,
}));
vi.mock('@/lib/ai/admin-client', () => ({ supabaseAdmin: h.admin }));
vi.mock('@/lib/auth/account', () => ({
  requireRole: h.role,
  toErrorResponse: () => Response.json({ error: 'Forbidden' }, { status: 403 }),
}));
vi.mock('@/lib/collections/sync-queue', () => ({
  enqueuePortfolioSync: h.queue,
}));
vi.mock('@/lib/collections/sync', () => ({
  beginPortfolioSync: h.begin,
  executePortfolioSync: h.execute,
  loadPortfolioSetup: h.setup,
  readPortfolioCards: h.cards,
  projectInScope: h.inScope,
}));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: h.rate,
  rateLimitResponse: () =>
    Response.json({ error: 'rate limited' }, { status: 429 }),
}));
import { GET, POST } from './route';
beforeEach(() => {
  vi.clearAllMocks();
  h.role.mockResolvedValue({ accountId: 'account', userId: 'admin' });
  h.rate.mockReturnValue({ success: true });
  h.queue.mockResolvedValue({ id: 'run', state: 'queued' });
});

describe('portfolio reads during migration 122 rollout', () => {
  const legacyRun = {
    id: 'legacy-run',
    state: 'succeeded',
    total_contracts: 1,
  };

  function database(...results: unknown[]) {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      returns: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(),
    };
    results.forEach((result) =>
      query.maybeSingle.mockResolvedValueOnce(result)
    );
    const db = { from: vi.fn().mockReturnValue(query) };
    h.role.mockResolvedValue({ supabase: db, accountId: 'account' });
    h.revision.mockResolvedValue('revision');
    h.setup.mockResolvedValue({ setup: {} });
    h.cards.mockResolvedValue([{ key: 'contract', company: '1', work: 'A' }]);
    h.inScope.mockReturnValue(true);
    return query;
  }

  it.each([
    {
      code: '42703',
      message: 'column collection_sync_runs.origin does not exist',
    },
    {
      code: 'PGRST204',
      message: "Could not find the 'phase' column in the schema cache",
    },
  ])(
    'loads the existing portfolio when queue columns are absent ($code)',
    async (error) => {
      const query = database(
        { data: null, error },
        { data: legacyRun, error: null }
      );
      const response = await GET(
        new Request('https://crm.test/api/integrations/uau/portfolio')
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        revision: 'revision',
        contracts: [{ key: 'contract' }],
        run: legacyRun,
      });
      expect(query.select.mock.calls[1][0]).toBe(
        'id,state,started_at,finished_at,expires_at,error,total_contracts'
      );
      expect(query.eq.mock.calls).toEqual([
        ['account_id', 'account'],
        ['source_revision', 'revision'],
        ['account_id', 'account'],
        ['source_revision', 'revision'],
      ]);
    }
  );

  it('retains progress from the migrated schema without a second query', async () => {
    const run = {
      ...legacyRun,
      state: 'running',
      origin: 'manual',
      phase: 'calculating',
      prepared_contracts: 237,
    };
    const query = database({ data: run, error: null });
    const response = await GET(
      new Request('https://crm.test/api/integrations/uau/portfolio?status=1')
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ run: { ...run, prepared: 237 } });
    expect(query.select).toHaveBeenCalledTimes(1);
    expect(h.cards).not.toHaveBeenCalled();
  });

  it('still reads the prepared count for running legacy imports', async () => {
    database(
      {
        data: null,
        error: {
          code: '42703',
          message: 'column collection_sync_runs.origin does not exist',
        },
      },
      { data: { ...legacyRun, state: 'running' }, error: null }
    );
    const staged = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      then: (resolve: (value: unknown) => unknown) =>
        resolve({ count: 237, error: null }),
    };
    h.admin.mockReturnValue({ from: vi.fn().mockReturnValue(staged) });
    const response = await GET(
      new Request('https://crm.test/api/integrations/uau/portfolio?status=1')
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      run: { state: 'running', prepared: 237 },
    });
    expect(staged.eq.mock.calls).toEqual([
      ['account_id', 'account'],
      ['run_id', 'legacy-run'],
    ]);
  });

  it.each([
    { code: '42501', message: 'permission denied' },
    {
      code: '42703',
      message: 'column collection_sync_runs.total_contracts does not exist',
    },
  ])('does not hide unrelated query errors ($message)', async (error) => {
    const query = database({ data: null, error });
    const response = await GET(
      new Request('https://crm.test/api/integrations/uau/portfolio')
    );
    expect(response.status).toBe(503);
    expect(query.select).toHaveBeenCalledTimes(1);
    expect(h.cards).not.toHaveBeenCalled();
  });

  it('reports a failed legacy read instead of treating the portfolio as empty', async () => {
    database(
      {
        data: null,
        error: {
          code: '42703',
          message: 'column collection_sync_runs.origin does not exist',
        },
      },
      { data: null, error: { code: '42501', message: 'permission denied' } }
    );
    expect(
      (
        await GET(
          new Request('https://crm.test/api/integrations/uau/portfolio')
        )
      ).status
    ).toBe(503);
    expect(h.cards).not.toHaveBeenCalled();
  });
});
describe('manual portfolio import HTTP boundary', () => {
  it('responds with a durable queue identifier without running the import in the HTTP lifecycle', async () => {
    const response = await POST();
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ runId: 'run', state: 'queued' });
    expect(h.queue).toHaveBeenCalledWith('account', 'admin');
    expect(h.begin).not.toHaveBeenCalled();
    expect(h.execute).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
  it('rejects unauthorized users before creating a request', async () => {
    h.role.mockRejectedValueOnce(Error('Forbidden'));
    expect((await POST()).status).toBe(403);
    expect(h.queue).not.toHaveBeenCalled();
  });
  it('enforces the existing rate limit before queueing', async () => {
    h.rate.mockReturnValueOnce({ success: false });
    expect((await POST()).status).toBe(429);
    expect(h.queue).not.toHaveBeenCalled();
  });
  it('does not pretend to have accepted a request when queue persistence fails', async () => {
    h.queue.mockRejectedValueOnce(new UauError('Fila indisponível', 503));
    const response = await POST();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Fila indisponível' });
  });
});
