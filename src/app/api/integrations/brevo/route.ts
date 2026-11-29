import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { EmailError } from '@/lib/email/brevo';
import { loadBrevoSettings, saveBrevoSettings } from '@/lib/email/settings';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const failed = (error: unknown) =>
  error instanceof EmailError
    ? Response.json({ error: error.message }, { status: 400, headers })
    : toErrorResponse(error);

export async function GET() {
  try {
    const { accountId } = await requireRole('admin');
    const data = await loadBrevoSettings(accountId);
    return Response.json(
      {
        connection: data
          ? { senderEmail: data.sender_email, senderName: data.sender_name }
          : null,
      },
      { headers }
    );
  } catch (error) {
    return failed(error);
  }
}
export async function PUT(request: Request) {
  try {
    const { accountId } = await requireRole('admin');
    const limit = checkRateLimit(`brevo:settings:${accountId}`, {
      limit: 8,
      windowMs: 60000,
    });
    if (!limit.success) return rateLimitResponse(limit);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new EmailError('Informe os dados do Brevo.');
    await saveBrevoSettings(accountId, body);
    return Response.json({ saved: true }, { headers });
  } catch (error) {
    return failed(error);
  }
}
