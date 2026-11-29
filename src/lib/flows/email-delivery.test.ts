import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FlowRunRow } from './types';
import { createFakeDb, type FakeTables } from './fake-db.test-helper';
import { EmailError } from '@/lib/email/brevo';

const h = vi.hoisted(() => ({ send: vi.fn(), settings: vi.fn() }));
vi.mock('@/lib/email/settings', () => ({ loadBrevoSettings: h.settings }));
vi.mock('@/lib/email/brevo', async (original) => ({
  ...(await original<typeof import('@/lib/email/brevo')>()),
  sendBrevoEmail: h.send,
}));
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: () => 'key' }));
import { deliverFlowEmail, readFlowPdf } from './email-delivery';

const run = {
  id: 'run',
  account_id: 'account',
  conversation_id: 'conversation',
  vars: {},
} as FlowRunRow;
const cfg = {
  to: 'rh@example.com',
  subject: 'CV',
  text: 'Nome',
  next_node_key: 'ok',
  failure_next: 'rh',
};
beforeEach(() => {
  h.send.mockReset().mockResolvedValue('brevo-message');
  h.settings
    .mockReset()
    .mockResolvedValue({
      api_key_encrypted: 'encrypted',
      sender_email: 'robot@example.com',
      sender_name: 'Castel',
    });
});
function database(tables: FakeTables, duplicate = false) {
  const base = createFakeDb(tables);
  return {
    ...base,
    from(table: string) {
      const builder = base.from(table);
      builder.single = builder.maybeSingle;
      if (table === 'flow_email_deliveries' && duplicate) {
        builder.insert = () => ({
          select: () => ({
            single: async () => ({ data: null, error: { code: '23505' } }),
          }),
        });
      }
      return builder;
    },
    storage: {
      from: () => ({
        download: async () => ({
          data: new Blob(['%PDF-1.7\ncontent'], { type: 'application/pdf' }),
          error: null,
        }),
      }),
    },
  } as unknown as SupabaseClient;
}
describe('flow email persistence and attachments', () => {
  it('persists provider acceptance before returning success', async () => {
    const tables: FakeTables = {};
    expect(await deliverFlowEmail(database(tables), run, 'email', cfg)).toBe(
      'brevo-message'
    );
    expect(tables.flow_email_deliveries[0]).toMatchObject({
      account_id: 'account',
      state: 'accepted',
      provider_message_id: 'brevo-message',
    });
  });
  it('does not send again after an accepted attempt or an uncertain attempt', async () => {
    for (const state of ['accepted', 'uncertain', 'processing', 'rejected']) {
      const tables = {
        flow_email_deliveries: [
          {
            account_id: 'account',
            flow_run_id: 'run',
            node_key: 'email',
            state,
            provider_message_id: state === 'accepted' ? 'prior' : null,
          },
        ],
      };
      const promise = deliverFlowEmail(
        database(tables, true),
        run,
        'email',
        cfg
      );
      if (state === 'accepted') expect(await promise).toBe('prior');
      else await expect(promise).rejects.toThrow('já foi tentado');
    }
    expect(h.send).not.toHaveBeenCalled();
  });
  it('records timeout uncertainty without retrying the provider', async () => {
    h.send.mockRejectedValueOnce(new EmailError('timeout', true));
    const tables: FakeTables = {};
    await expect(
      deliverFlowEmail(database(tables), run, 'email', cfg)
    ).rejects.toThrow('timeout');
    expect(tables.flow_email_deliveries[0].state).toBe('uncertain');
    expect(h.send).toHaveBeenCalledTimes(1);
  });
  it('only attaches a PDF from the same account and conversation', async () => {
    const origin =
      process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://test.supabase.co';
    const tables = {
      conversations: [{ id: 'conversation', account_id: 'account' }],
      messages: [
        {
          id: 'document',
          conversation_id: 'conversation',
          sender_type: 'customer',
          content_type: 'document',
          media_type: 'application/pdf',
          media_url: `${origin}/storage/v1/object/public/chat-media/account-account/inbound/file.pdf`,
        },
      ],
    };
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', origin);
    const db = database(tables);
    expect(await readFlowPdf(db, run, 'document')).toMatchObject({
      id: 'document',
      content: Buffer.from('%PDF-1.7\ncontent').toString('base64'),
    });
    await expect(
      readFlowPdf(db, { ...run, account_id: 'other' }, 'document')
    ).rejects.toThrow('Atendimento indisponível');
    await expect(
      readFlowPdf(db, { ...run, conversation_id: 'other' }, 'document')
    ).rejects.toThrow('Atendimento indisponível');
    vi.unstubAllEnvs();
  });
});
