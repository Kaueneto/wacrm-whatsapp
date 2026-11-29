import { beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ role: vi.fn(), load: vi.fn(), save: vi.fn() }));
vi.mock('@/lib/auth/account', () => ({
  requireRole: h.role,
  toErrorResponse: () => Response.json({ error: 'Forbidden' }, { status: 403 }),
}));
vi.mock('@/lib/email/settings', () => ({
  loadBrevoSettings: h.load,
  saveBrevoSettings: h.save,
}));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: () => ({ success: true }),
  rateLimitResponse: vi.fn(),
}));
import { GET, PUT } from './route';
beforeEach(() => {
  h.role.mockReset().mockResolvedValue({ accountId: 'account' });
  h.load.mockReset();
  h.save.mockReset().mockResolvedValue(undefined);
});
it('never returns the stored key and requires an administrator', async () => {
  h.load.mockResolvedValue({
    sender_email: 'robot@example.com',
    sender_name: 'Castel',
    api_key_encrypted: 'private',
  });
  const response = await GET();
  expect(await response.json()).toEqual({
    connection: { senderEmail: 'robot@example.com', senderName: 'Castel' },
  });
  expect(h.role).toHaveBeenCalledWith('admin');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
});
it('rejects unauthorized configuration without calling Brevo', async () => {
  h.role.mockRejectedValue(new Error('forbidden'));
  expect(
    (await PUT(new Request('http://localhost', { method: 'PUT', body: '{}' })))
      .status
  ).toBe(403);
  expect(h.save).not.toHaveBeenCalled();
});
it('saves credentials for the authenticated account only', async () => {
  const body = {
    apiKey: 'key',
    senderEmail: 'robot@example.com',
    senderName: 'Castel',
    accountId: 'other',
  };
  expect(
    (
      await PUT(
        new Request('http://localhost', {
          method: 'PUT',
          body: JSON.stringify(body),
        })
      )
    ).status
  ).toBe(200);
  expect(h.save).toHaveBeenCalledWith('account', body);
});
