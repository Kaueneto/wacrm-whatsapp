import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  error: null as { code: string; message: string } | null,
  patch: null as Record<string, unknown> | null,
}));
vi.mock('@/lib/auth/account', () => ({
  requireRole: async () => ({
    accountId: 'account',
    userId: 'agent',
    supabase: {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'conversation' },
                error: null,
              }),
            }),
          }),
        }),
        update: (patch: Record<string, unknown>) => {
          h.patch = patch;
          return { eq: () => ({ eq: async () => ({ error: h.error }) }) };
        },
      }),
    },
  }),
  toErrorResponse: () => Response.json({ error: 'Forbidden' }, { status: 403 }),
}));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: () => ({ success: true }),
  RATE_LIMITS: { send: {} },
  rateLimitResponse: vi.fn(),
}));
vi.mock('@/lib/i18n/translate', () => ({ getT: () => (key: string) => key }));
import { POST } from './route';

function takeover() {
  return POST(
    new Request('http://localhost/api/ai/autoreply/conversation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paused: true, assign_to_me: true }),
    }),
    { params: Promise.resolve({ conversationId: 'conversation' }) }
  );
}
beforeEach(() => {
  h.error = null;
  h.patch = null;
});
describe('taking over an AI conversation', () => {
  it('pauses the bot and assigns to the authenticated user together', async () => {
    expect((await takeover()).status).toBe(200);
    expect(h.patch).toEqual({
      ai_autoreply_disabled: true,
      assigned_agent_id: 'agent',
    });
  });
  it.each([
    [
      'O responsável precisa fazer parte da equipe de destino.',
      'ai.takeoverTeamMismatch',
    ],
    [
      'O responsável faz parte de várias equipes. Selecione a equipe de destino.',
      'ai.takeoverTeamRequired',
    ],
  ])('explains the routing restriction: %s', async (message, key) => {
    h.error = { code: '23514', message };
    const response = await takeover();
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: key });
  });
  it('reports denied permissions without exposing database details', async () => {
    h.error = { code: '42501', message: 'private database detail' };
    const response = await takeover();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'ai.takeoverForbidden' });
  });
  it('keeps unknown database constraints private', async () => {
    h.error = { code: '23514', message: 'private database detail' };
    const response = await takeover();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: 'ai.updateConversationFailed',
    });
  });
});
