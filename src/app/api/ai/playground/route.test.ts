import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  loadAiConfig: vi.fn(),
  retrieveKnowledge: vi.fn(),
  generateReply: vi.fn(),
  db: {},
}));

vi.mock('@/lib/auth/account', () => ({
  requireRole: async () => ({
    supabase: h.db,
    accountId: 'account-1',
    userId: 'user-1',
  }),
  toErrorResponse: () => new Response(null, { status: 500 }),
}));
vi.mock('@/lib/ai/config', () => ({ loadAiConfig: h.loadAiConfig }));
vi.mock('@/lib/ai/knowledge', () => ({
  retrieveKnowledge: h.retrieveKnowledge,
}));
vi.mock('@/lib/ai/generate', () => ({ generateReply: h.generateReply }));

import { POST } from './route';
import { __resetRateLimitForTests } from '@/lib/rate-limit';

beforeEach(() => {
  vi.resetAllMocks();
  __resetRateLimitForTests();
  h.loadAiConfig.mockResolvedValue({
    provider: 'gemini',
    systemPrompt: 'Somos a Empresa Exemplo, uma construtora.',
  });
});

function post() {
  return POST(
    new Request('http://localhost/api/ai/playground', {
      method: 'POST',
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'Qual é o nome da empresa?' }],
      }),
    })
  );
}

describe('playground business context', () => {
  it('sends saved identity and retrieved facts to the provider and reports the excerpt count', async () => {
    h.retrieveKnowledge.mockResolvedValue([
      'A Empresa Exemplo constrói imóveis residenciais.',
    ]);
    h.generateReply.mockResolvedValue({
      text: 'Somos a Empresa Exemplo.',
      handoff: false,
    });

    const response = await post();
    expect(response.status).toBe(200);
    expect(h.loadAiConfig).toHaveBeenCalledWith(h.db, 'account-1', {
      requireActive: false,
    });
    expect(h.retrieveKnowledge).toHaveBeenCalledWith(
      h.db,
      'account-1',
      expect.anything(),
      'Qual é o nome da empresa?'
    );
    const prompt = h.generateReply.mock.calls[0][0].systemPrompt;
    expect(prompt).toContain('Somos a Empresa Exemplo, uma construtora.');
    expect(prompt).toContain(
      'A Empresa Exemplo constrói imóveis residenciais.'
    );
    expect(await response.json()).toEqual({
      reply: 'Somos a Empresa Exemplo.',
      handoff: false,
      knowledgeCount: 1,
    });
  });

  it('reports zero retrieved excerpts even when the model requests a handoff', async () => {
    h.retrieveKnowledge.mockResolvedValue([]);
    h.generateReply.mockResolvedValue({ text: '', handoff: true });

    const response = await post();
    expect(await response.json()).toEqual({
      reply: '',
      handoff: true,
      knowledgeCount: 0,
    });
  });

  it('does not call the model when the knowledge base cannot be read', async () => {
    const { AiError } = await import('@/lib/ai/types');
    h.retrieveKnowledge.mockRejectedValue(
      new AiError('Base indisponível', {
        code: 'knowledge_unavailable',
        status: 503,
      })
    );
    const response = await post();
    expect(response.status).toBe(503);
    expect((await response.json()).code).toBe('knowledge_unavailable');
    expect(h.generateReply).not.toHaveBeenCalled();
  });
});
