import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({
  role: vi.fn(),
  from: vi.fn(),
  error: null as { code: string } | null,
  rows: [] as unknown[],
  filters: [] as unknown[],
  range: [] as number[],
}));
vi.mock('@/lib/auth/account', () => ({
  requireRole: h.role,
  toErrorResponse: () => Response.json({ error: 'denied' }, { status: 403 }),
}));
import { GET } from './route';
beforeEach(() => {
  h.error = null;
  h.rows = [];
  h.filters = [];
  h.range = [];
  h.from.mockImplementation((table: string) => {
    const q = {
      select: vi.fn(() => q),
      eq: vi.fn((...args: unknown[]) => {
        h.filters.push(args);
        return q;
      }),
      order: vi.fn(() => q),
      range: vi.fn((...args: number[]) => {
        h.range = args;
        return q;
      }),
      maybeSingle: vi.fn(() => q),
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve(
          table === 'collection_sync_execution_history'
            ? { data: h.rows, error: h.error }
            : {
                data: {
                  setup: { schedule: { enabled: true } },
                  schedule_next_at: '2026-11-29T11:00:00Z',
                  schedule_error: null,
                },
                error: null,
              }
        ).then(resolve),
    };
    return q;
  });
  h.role.mockResolvedValue({
    supabase: { from: h.from },
    accountId: 'account-a',
  });
});
describe('synchronization execution history', () => {
  it('requires an administrator and scopes both reads to their account', async () => {
    const response = await GET(
      new Request('http://localhost/api/integrations/uau/portfolio/history')
    );
    expect(response.status).toBe(200);
    expect(h.role).toHaveBeenCalledWith('admin');
    expect(h.filters).toEqual([
      ['account_id', 'account-a'],
      ['account_id', 'account-a'],
    ]);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
  it('paginates using one extra row and reports the actual saved next execution', async () => {
    h.rows = Array.from({ length: 21 }, (_, id) => ({
      id: String(id),
      state: 'succeeded',
    }));
    const response = await GET(
      new Request(
        'http://localhost/api/integrations/uau/portfolio/history?page=2'
      )
    );
    const body = await response.json();
    expect(h.range).toEqual([40, 60]);
    expect(body.executions).toHaveLength(20);
    expect(body.hasMore).toBe(true);
    expect(body.nextAt).toBe('2026-11-29T11:00:00Z');
  });
  it('rejects invalid pages before reading data', async () => {
    expect(
      (await GET(new Request('http://localhost/history?page=-1'))).status
    ).toBe(400);
    expect(h.from).not.toHaveBeenCalled();
  });
  it('explains a missing migration without exposing database details', async () => {
    h.error = { code: '42P01' };
    const response = await GET(new Request('http://localhost/history'));
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain('116');
  });
  it('denies unauthorized access', async () => {
    h.role.mockRejectedValueOnce(Error('denied'));
    expect((await GET(new Request('http://localhost/history'))).status).toBe(
      403
    );
    expect(h.from).not.toHaveBeenCalled();
  });
});
