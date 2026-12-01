import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({
  role: vi.fn(),
  revision: vi.fn(),
  session: vi.fn(),
  admin: vi.fn(),
  settings: vi.fn(),
  cards: vi.fn(),
  scope: vi.fn(),
  rpc: vi.fn(),
  query: vi.fn(),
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
  projectInScope: h.scope,
}));
import { GET } from './route';
const chain = (value: unknown) => {
  const query: Record<string, unknown> = {};
  for (const key of ['select', 'eq'])
    query[key] = vi.fn((...args: unknown[]) => {
      h.query(...args);
      return query;
    });
  query.maybeSingle = vi.fn().mockResolvedValue(value);
  query.limit = vi.fn().mockResolvedValue(value);
  return query;
};
const request = (extra = '') =>
  new Request(
    'http://localhost/api/integrations/uau/portfolio/timeline?contract=1_A_1' +
      extra
  );
beforeEach(() => {
  vi.clearAllMocks();
  h.revision.mockResolvedValue('revision');
  h.settings.mockResolvedValue({ setup: {} });
  h.scope.mockReturnValue(true);
  h.cards.mockResolvedValue([
    { customerId: 7, key: '1_A_1' },
    { customerId: 7, key: '1_A_2' },
    { customerId: 9, key: '1_A_3' },
  ]);
  h.role.mockResolvedValue({
    accountId: 'account',
    supabase: {
      from: () =>
        chain({
          data: { customerId: 7, company: '1', work: 'A' },
          error: null,
        }),
    },
  });
  h.admin.mockReturnValue({
    rpc: h.rpc,
    from: (table: string) =>
      chain(
        table === 'contact_uau_links'
          ? { data: [{ contact_id: 'contact' }], error: null }
          : {
              data: { updated_at: '2026-11-30T10:00:00Z', failed: false },
              error: null,
            }
      ),
  });
  h.rpc.mockResolvedValue({ data: [], error: null });
});
describe('authorized cached customer timeline', () => {
  it('derives client identity from the authorized contract and restricts sibling contracts to that client and scope', async () => {
    const response = await GET(request('&personId=999'));
    expect(response.status).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith(
      'collection_customer_timeline',
      expect.objectContaining({
        p_account: 'account',
        p_revision: 'revision',
        p_person: 7,
        p_contracts: ['1_A_1', '1_A_2'],
      })
    );
    expect(h.query).toHaveBeenCalledWith('account_id', 'account');
    expect(h.query).toHaveBeenCalledWith('source_revision', 'revision');
    expect(h.cards).toHaveBeenCalledWith(
      expect.anything(),
      'account',
      'revision',
      {},
      7
    );
    expect(h.session).not.toHaveBeenCalled();
  });
  it('enforces authorization and contract scope before privileged reads', async () => {
    h.role.mockRejectedValueOnce(Error('Forbidden'));
    expect((await GET(request())).status).toBe(403);
    h.scope.mockReturnValueOnce(false);
    expect((await GET(request())).status).toBe(404);
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it.each([
    '&source=invalid',
    '&before=not-a-date&beforeId=event',
    '&before=2026-11-30',
    '&beforeId=event',
  ])('rejects malformed filters %s', async (suffix) => {
    expect((await GET(request(suffix))).status).toBe(400);
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it('paginates saved events without falling back to an ERP call', async () => {
    h.rpc.mockResolvedValueOnce({
      data: Array.from({ length: 51 }, (_, i) => ({
        id: 'event:' + i,
        created_at: '2026-11-30T10:00:00Z',
      })),
      error: null,
    });
    const body = await (await GET(request())).json();
    expect(body.items).toHaveLength(50);
    expect(body.next).toEqual({
      before: '2026-11-30T10:00:00Z',
      beforeId: 'event:49',
    });
    expect(h.session).not.toHaveBeenCalled();
  });
  it('passes source and stable cursor to the database', async () => {
    expect(
      (
        await GET(
          request(
            '&source=uau&before=2026-11-30T10:00:00Z&beforeId=uau:7:created'
          )
        )
      ).status
    ).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith(
      'collection_customer_timeline',
      expect.objectContaining({
        p_source: 'uau',
        p_before: '2026-11-30T10:00:00Z',
        p_before_id: 'uau:7:created',
      })
    );
  });
  it('rejects results if the connection changes during the read', async () => {
    h.revision
      .mockResolvedValueOnce('revision')
      .mockResolvedValueOnce('new-revision');
    expect((await GET(request())).status).toBe(409);
  });
  it('reports missing schema without issuing client history lookups', async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { code: '42883' } });
    expect((await GET(request())).status).toBe(503);
    expect(h.session).not.toHaveBeenCalled();
  });
});
