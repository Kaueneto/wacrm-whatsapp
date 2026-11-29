import { supabaseAdmin } from '@/lib/ai/admin-client';
import { decrypt, encrypt } from '@/lib/whatsapp/encryption';
import { EmailError, isEmail, verifyBrevoSender } from './brevo';

export async function loadBrevoSettings(accountId: string) {
  const { data, error } = await supabaseAdmin()
    .from('email_connections')
    .select('sender_email,sender_name,api_key_encrypted')
    .eq('account_id', accountId)
    .maybeSingle();
  if (error)
    throw new EmailError(
      'Não foi possível ler a integração de e-mail. Confira a migration 111.'
    );
  return data as {
    sender_email: string;
    sender_name: string;
    api_key_encrypted: string;
  } | null;
}

export async function saveBrevoSettings(
  accountId: string,
  body: Record<string, unknown>
) {
  const senderEmail =
    typeof body.senderEmail === 'string' ? body.senderEmail.trim() : '';
  const senderName =
    typeof body.senderName === 'string' ? body.senderName.trim() : '';
  if (
    !isEmail(senderEmail) ||
    !senderName ||
    senderName.length > 100 ||
    /[\r\n]/.test(senderName)
  )
    throw new EmailError(
      'Informe um remetente válido e um nome de até 100 caracteres.'
    );
  const previous = await loadBrevoSettings(accountId);
  const apiKey =
    typeof body.apiKey === 'string' && body.apiKey.trim()
      ? body.apiKey.trim()
      : previous
        ? decrypt(previous.api_key_encrypted)
        : '';
  if (!apiKey || apiKey.length > 1000 || /\s/.test(apiKey))
    throw new EmailError('Informe a chave de API do Brevo.');
  if (apiKey.startsWith('xsmtpsib-'))
    throw new EmailError(
      'Esta é uma chave SMTP. Crie uma chave em SMTP e API → Chaves de API no Brevo e use essa chave para conectar.'
    );
  await verifyBrevoSender(apiKey, senderEmail);
  const { error } = await supabaseAdmin()
    .from('email_connections')
    .upsert({
      account_id: accountId,
      sender_email: senderEmail,
      sender_name: senderName,
      api_key_encrypted: encrypt(apiKey),
      updated_at: new Date().toISOString(),
    });
  if (error)
    throw new EmailError('Não foi possível salvar a integração de e-mail.');
}
