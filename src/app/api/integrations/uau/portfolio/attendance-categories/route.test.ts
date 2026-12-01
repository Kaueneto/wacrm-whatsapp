import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({
  role: vi.fn(),
  revision: vi.fn(),
  session: vi.fn(),
  admin: vi.fn(),
  settings: vi.fn(),
  cards: vi.fn(),
  rows: vi.fn(),
}));
vi.mock('@/lib/auth/account', () => ({
  requireRole: h.role,
  toErrorResponse: () => Response.json({}, { status: 403 }),
}));
vi.mock('@/lib/uau/connection-store', () => ({
  getUauConnectionRevision: h.revision,
  withUauReadSession: h.session,
}));
vi.mock('@/lib/ai/admin-client', () => ({ supabaseAdmin: h.admin }));
vi.mock('@/lib/collections/sync', () => ({
  loadPortfolioSetup: h.settings,
  readPortfolioCards: h.cards,
}));
import { GET } from './route';
let query: Record<string, ReturnType<typeof vi.fn>>;
const request = (revision = 'revision') =>
  new Request(
    'http://localhost/api/integrations/uau/portfolio/attendance-categories?revision=' +
      revision
  );
beforeEach(() => {
  vi.clearAllMocks();
  query = Object.fromEntries(
    ['select', 'eq'].map((name) => [name, vi.fn(() => query)])
  );
  query.in = h.rows;
  h.rows.mockResolvedValue({
    data: [
      {
        person_id: 7,
        categories: {
          open: [{ key: 'code:001', label: 'Negociação' }],
          closed: [],
          all: [{ key: 'code:001', label: 'Negociação' }],
        },
        updated_at: '2026-11-30T12:00:00Z',
        failed: false,
      },
    ],
    error: null,
  });
  h.role.mockResolvedValue({ accountId: 'account', supabase: {} });
  h.revision.mockResolvedValue('revision');
  h.settings.mockResolvedValue({ setup: {} });
  h.cards.mockResolvedValue([
    { customerId: 7 },
    { customerId: 7 },
    { customerId: null },
  ]);
  h.admin.mockReturnValue({ from: vi.fn(() => query) });
});
describe('persisted portfolio attendance categories', () => {
  it('reads only saved metadata scoped to the account, revision and imported clients, never the ERP', async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect((await response.json()).customers['7'].categories.open).toEqual([
      { key: 'code:001', label: 'Negociação' },
    ]);
    expect(query.eq).toHaveBeenCalledWith('account_id', 'account');
    expect(query.eq).toHaveBeenCalledWith('source_revision', 'revision');
    expect(h.rows).toHaveBeenCalledExactlyOnceWith('person_id', [7]);
    expect(h.session).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
  it('does not call the ERP when the screen is reopened repeatedly', async () => {
    for (let i = 0; i < 3; i++) expect((await GET(request())).status).toBe(200);
    expect(h.session).not.toHaveBeenCalled();
  });
  it('rejects an unauthorized role and changed connections before reading cache data', async () => {
    h.role.mockRejectedValueOnce(Error('Forbidden'));
    expect((await GET(request())).status).toBe(403);
    expect((await GET(request('old-revision'))).status).toBe(409);
    expect(h.admin).not.toHaveBeenCalled();
  });
  it('returns an empty cache without trying to fetch missing histories', async () => {
    h.rows.mockResolvedValueOnce({ data: [], error: null });
    expect(await (await GET(request())).json()).toEqual({ customers: {} });
    expect(h.session).not.toHaveBeenCalled();
  });
  it('retains a failed refresh and the timestamp of the last successful snapshot', async () => {
    h.rows.mockResolvedValueOnce({
      data: [
        {
          person_id: 7,
          categories: { open: [], closed: [], all: [] },
          updated_at: '2026-11-29T12:00:00Z',
          failed: true,
        },
      ],
      error: null,
    });
    expect((await (await GET(request())).json()).customers['7']).toMatchObject({
      updatedAt: '2026-11-29T12:00:00Z',
      failed: true,
    });
  });
  it('reports missing schema/cache errors without an expensive ERP fallback', async () => {
    h.rows.mockResolvedValueOnce({ data: null, error: { code: '42P01' } });
    expect((await GET(request())).status).toBe(503);
    expect(h.session).not.toHaveBeenCalled();
  });
  it('batches database reads above the server row limit without truncating clients', async () => {
    h.cards.mockResolvedValueOnce(
      Array.from({ length: 1201 }, (_, i) => ({ customerId: i + 1 }))
    );
    h.rows.mockResolvedValue({ data: [], error: null });
    expect((await GET(request())).status).toBe(200);
    expect(h.rows.mock.calls.map((call) => call[1].length)).toEqual([
      500, 500, 201,
    ]);
  });
});
