import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EmailError,
  brevoBlockedIp,
  brevoFailureMessage,
  sendBrevoEmail,
  verifyBrevoSender,
} from './brevo';

afterEach(() => vi.unstubAllGlobals());
const args = {
  apiKey: 'secret',
  senderEmail: 'robot@example.com',
  senderName: 'Castel',
  to: 'rh@example.com',
  subject: 'Currículo',
  text: 'Nome: Ana',
  deliveryId: 'delivery-1',
  attachment: { name: 'curriculo.pdf', content: 'JVBERi0=' },
};

describe('Brevo transactional mail', () => {
  it.each([
    [
      'We detected an unrecognised IP address 192.0.2.1. Please authorize it.',
      '192.0.2.1',
    ],
    ['Unrecognized IP address: "2001:db8::1"', '2001:db8::1'],
    ['Unauthorized IP address [2001:db8::]', '2001:db8::'],
    ['Unrecognised IP address 999.0.2.1', null],
    ['Unrecognised IP address secret-key', null],
    ['Key not found', null],
  ])('extracts only a valid blocked address from %s', (message, expected) => {
    expect(brevoBlockedIp(message)).toBe(expected);
  });
  it('sends the private credential only in the request header with a base64 attachment', async () => {
    const fetch = vi.fn(async () =>
      Response.json({ messageId: 'provider-1' }, { status: 201 })
    );
    vi.stubGlobal('fetch', fetch);
    expect(await sendBrevoEmail(args)).toBe('provider-1');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.headers).toMatchObject({ 'api-key': 'secret' });
    expect(JSON.parse(String(init.body))).toMatchObject({
      headers: { IdempotencyKey: 'delivery-1' },
      attachment: [args.attachment],
      to: [{ email: 'rh@example.com' }],
    });
    expect(String(init.body)).not.toContain('secret');
  });
  it('does not disclose provider responses or credentials on rejection', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response('secret and personal data', { status: 400 })
      )
    );
    await expect(sendBrevoEmail(args)).rejects.toMatchObject({
      uncertain: false,
      message: 'O Brevo recusou a operação (HTTP 400).',
    });
  });
  it('treats network failures, server errors and missing message ids as uncertain', async () => {
    for (const fetch of [
      vi.fn(async () => {
        throw Error('timeout');
      }),
      vi.fn(async () => new Response('', { status: 503 })),
      vi.fn(async () => Response.json({})),
    ]) {
      vi.stubGlobal('fetch', fetch);
      await expect(sendBrevoEmail(args)).rejects.toMatchObject({
        uncertain: true,
      });
    }
  });
  it('rejects header injection before making a provider request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(
      sendBrevoEmail({ ...args, subject: 'Currículo\r\nBcc: leak@example.com' })
    ).rejects.toBeInstanceOf(EmailError);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('requires the configured sender to be active', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          senders: [{ email: 'robot@example.com', active: false }],
        })
      )
    );
    await expect(
      verifyBrevoSender('secret', 'robot@example.com')
    ).rejects.toThrow('inativo');
  });
  it('identifies the exact blocked IP without disclosing the API key or raw provider response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          {
            code: 'unauthorized',
            message:
              'We have detected you are using an unrecognised IP address 192.0.2.1 with secret-key',
          },
          { status: 401 }
        )
      )
    );
    const error = await verifyBrevoSender(
      'secret-key',
      'robot@example.com'
    ).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(EmailError);
    expect((error as Error).message).toContain('IP de saída 192.0.2.1');
    expect((error as Error).message).not.toContain('secret-key');
  });
  it('distinguishes invalid API keys, permission errors and unknown response bodies', () => {
    expect(
      brevoFailureMessage(401, {
        code: 'unauthorized',
        message: 'Key not found',
      })
    ).toContain('não aceitou a chave');
    expect(brevoFailureMessage(403, { code: 'permission_denied' })).toContain(
      'permissões'
    );
    expect(brevoFailureMessage(400, { message: 'private data' })).toBe(
      'O Brevo recusou a operação (HTTP 400).'
    );
  });
  it('accepts a verified active Gmail sender without requiring domain authentication', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ senders: [{ email: 'test@gmail.com', active: true }] })
      )
    );
    await expect(
      verifyBrevoSender('key', 'TEST@gmail.com')
    ).resolves.toBeUndefined();
  });
  it('explains when the API key belongs to a different account than the sender', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ senders: [] }))
    );
    await expect(verifyBrevoSender('key', 'test@gmail.com')).rejects.toThrow(
      'mesma conta'
    );
  });
});
