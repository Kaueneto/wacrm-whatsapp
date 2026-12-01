import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UauError } from '@/lib/uau/client';
const h = vi.hoisted(() => ({
  role: vi.fn(),
  queue: vi.fn(),
  rate: vi.fn(),
  begin: vi.fn(),
  execute: vi.fn(),
}));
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
  loadPortfolioSetup: vi.fn(),
  readPortfolioCards: vi.fn(),
  projectInScope: vi.fn(),
}));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: h.rate,
  rateLimitResponse: () =>
    Response.json({ error: 'rate limited' }, { status: 429 }),
}));
import { POST } from './route';
beforeEach(() => {
  vi.clearAllMocks();
  h.role.mockResolvedValue({ accountId: 'account', userId: 'admin' });
  h.rate.mockReturnValue({ success: true });
  h.queue.mockResolvedValue({ id: 'run', state: 'queued' });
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
