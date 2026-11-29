export const MAX_EMAIL_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const isEmail = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 254 &&
  /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);

export class EmailError extends Error {
  constructor(
    message: string,
    public readonly uncertain = false
  ) {
    super(message);
  }
}

/** Extract only a validated address, never the raw provider message or API key. */
export function brevoBlockedIp(message: string): string | null {
  const candidate = message
    .match(
      /(?:unrecogni[sz]ed\s+ip(?:\s+address)?|unauthori[sz]ed\s+ip(?:\s+address)?|ip\s+address)\s*[:=]?\s*["'\[]?([0-9a-f:.]+)/i
    )?.[1]
    ?.replace(/\.+$/, '');
  if (!candidate) return null;
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(candidate)) {
    return candidate.split('.').every((part) => Number(part) <= 255)
      ? candidate
      : null;
  }
  if (!candidate.includes(':')) return null;
  try {
    // URL validates and normalizes IPv6 literals without making a network request.
    return new URL(`http://[${candidate}]`).hostname.slice(1, -1);
  } catch {
    return null;
  }
}

/** Interpret known provider failures without exposing its raw response or credentials. */
export function brevoFailureMessage(status: number, details: unknown): string {
  const payload =
    details && typeof details === 'object'
      ? (details as Record<string, unknown>)
      : {};
  const message =
    typeof payload.message === 'string' ? payload.message.toLowerCase() : '';
  const code =
    typeof payload.code === 'string' ? payload.code.toLowerCase() : '';
  if (
    status === 401 &&
    /unrecogni[sz]ed ip|unauthori[sz]ed ip|ip[^.]*not (?:allowed|authori[sz]ed)|ip[^.]*whitelist/.test(
      message
    )
  ) {
    const ip = brevoBlockedIp(message);
    return `${ip ? `O Brevo bloqueou o IP de saída ${ip} desta aplicação.` : 'O Brevo bloqueou o IP desta aplicação.'} No Brevo, acesse Configurações → Segurança → IPs autorizados e autorize exatamente ${ip ? 'esse endereço' : 'o endereço da tentativa mais recente'}, na seção de chaves de API. O IP local do computador ou o IP do navegador pode ser diferente. Depois tente salvar novamente.`;
  }
  if (status === 401) {
    return 'O Brevo não aceitou a chave de API (HTTP 401). Use uma chave ativa criada em SMTP e API → Chaves de API, não a chave SMTP. Confira também Segurança → IPs autorizados no Brevo.';
  }
  if (status === 403 || code === 'permission_denied') {
    return 'O Brevo negou acesso a esta operação. Confira as permissões da chave de API e se a conta está habilitada para usar o recurso solicitado.';
  }
  if (status === 429)
    return 'O Brevo limitou as consultas. Aguarde um momento antes de tentar novamente.';
  return `O Brevo recusou a operação (HTTP ${status}).`;
}

/** Fixed provider origin; errors never include the API key, recipient or document. */
export async function brevoRequest(
  apiKey: string,
  path: '/senders' | '/smtp/email',
  body?: object
) {
  let response: Response;
  try {
    response = await fetch(`https://api.brevo.com/v3${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new EmailError(
      body
        ? 'Não foi possível confirmar o envio no Brevo. Confira o histórico antes de tentar novamente.'
        : 'Não foi possível conectar ao Brevo.',
      !!body
    );
  }
  if (!response.ok) {
    const details: unknown = await response.json().catch(() => null);
    throw new EmailError(
      brevoFailureMessage(response.status, details),
      !!body && response.status >= 500
    );
  }
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    throw new EmailError('O Brevo retornou uma confirmação inválida.', !!body);
  }
}

export async function verifyBrevoSender(apiKey: string, senderEmail: string) {
  const result = await brevoRequest(apiKey, '/senders');
  const senders = result.senders as
    { email?: string; active?: boolean }[] | undefined;
  const sender = Array.isArray(senders)
    ? senders.find(
        (item) => item.email?.toLowerCase() === senderEmail.trim().toLowerCase()
      )
    : undefined;
  if (!sender)
    throw new EmailError(
      'Este e-mail não foi encontrado nos remetentes da conta vinculada à chave de API. Confira se a chave e o remetente pertencem à mesma conta Brevo.'
    );
  if (sender.active !== true)
    throw new EmailError(
      'O remetente foi encontrado, mas consta como inativo na API do Brevo. Verifique sua ativação em Remetentes no Brevo e tente novamente.'
    );
}

export async function sendBrevoEmail(args: {
  apiKey: string;
  senderEmail: string;
  senderName: string;
  to: string;
  subject: string;
  text: string;
  deliveryId: string;
  attachment?: { name: string; content: string };
}) {
  if (
    !isEmail(args.to) ||
    !isEmail(args.senderEmail) ||
    !args.subject.trim() ||
    /[\r\n]/.test(args.subject) ||
    args.subject.length > 200 ||
    !args.text.trim() ||
    args.text.length > 20000
  )
    throw new EmailError(
      'Confira o destinatário, assunto e mensagem do e-mail.'
    );
  const result = await brevoRequest(args.apiKey, '/smtp/email', {
    sender: { email: args.senderEmail, name: args.senderName },
    to: [{ email: args.to }],
    subject: args.subject,
    textContent: args.text,
    headers: { IdempotencyKey: args.deliveryId },
    ...(args.attachment ? { attachment: [args.attachment] } : {}),
  });
  if (typeof result.messageId !== 'string' || !result.messageId)
    throw new EmailError(
      'O Brevo não confirmou o identificador do envio. Confira o histórico antes de tentar novamente.',
      true
    );
  return result.messageId;
}
