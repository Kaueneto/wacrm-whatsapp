import type { SupabaseClient } from '@supabase/supabase-js';
import { decrypt } from '@/lib/whatsapp/encryption';
import {
  EmailError,
  MAX_EMAIL_ATTACHMENT_BYTES,
  sendBrevoEmail,
} from '@/lib/email/brevo';
import { loadBrevoSettings } from '@/lib/email/settings';
import type { FlowRunRow, SendEmailNodeConfig } from './types';

export function attachmentStoragePath(
  url: string,
  accountId: string,
  projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
) {
  if (!projectUrl) throw new EmailError('Armazenamento indisponível.');
  const parsed = new URL(url),
    project = new URL(projectUrl);
  const prefix = '/storage/v1/object/public/chat-media/';
  if (parsed.origin !== project.origin || !parsed.pathname.startsWith(prefix))
    throw new EmailError(
      'O documento ainda não foi salvo na plataforma. Encaminhe o atendimento ao RH.'
    );
  const path = decodeURIComponent(parsed.pathname.slice(prefix.length));
  if (
    !path.startsWith(`account-${accountId}/`) ||
    path.split('/').some((part) => part === '..' || part === '.') ||
    path.includes('\\')
  )
    throw new EmailError('Documento fora do atendimento autorizado.');
  return path;
}

/** Reads only the inbound PDF already persisted in this account's conversation. */
export async function readFlowPdf(
  db: SupabaseClient,
  run: FlowRunRow,
  messageKey: string,
  byMetaId = false
) {
  const access = await db
    .from('conversations')
    .select('id')
    .eq('id', run.conversation_id!)
    .eq('account_id', run.account_id)
    .maybeSingle();
  if (access.error || !access.data)
    throw new EmailError('Atendimento indisponível para este documento.');
  const { data, error } = await db
    .from('messages')
    .select('id,content_type,media_type,media_url')
    .eq('conversation_id', run.conversation_id!)
    .eq('sender_type', 'customer')
    .eq(byMetaId ? 'message_id' : 'id', messageKey)
    .maybeSingle();
  if (
    error ||
    !data ||
    data.content_type !== 'document' ||
    data.media_type?.split(';')[0].toLowerCase() !== 'application/pdf' ||
    !data.media_url
  )
    throw new EmailError('Envie um documento PDF de até 5 MB.');
  const path = attachmentStoragePath(data.media_url, run.account_id);
  const stored = await db.storage.from('chat-media').download(path);
  if (stored.error || !stored.data)
    throw new EmailError(
      'Não foi possível ler o PDF salvo. Encaminhe o atendimento ao RH.'
    );
  if (!stored.data.size || stored.data.size > MAX_EMAIL_ATTACHMENT_BYTES)
    throw new EmailError('Envie um documento PDF de até 5 MB.');
  const bytes = Buffer.from(await stored.data.arrayBuffer());
  if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-')
    throw new EmailError('O arquivo recebido não é um PDF válido.');
  return {
    id: String(data.id),
    name: `documento-${data.id}.pdf`,
    content: bytes.toString('base64'),
  };
}

/** One provider attempt per node/run; uncertain outcomes are never silently resent. */
export async function deliverFlowEmail(
  db: SupabaseClient,
  run: FlowRunRow,
  nodeKey: string,
  cfg: SendEmailNodeConfig
) {
  const settings = await loadBrevoSettings(run.account_id);
  if (!settings)
    throw new EmailError('Configure o Brevo em Configurações → Integrações.');
  const attachmentId = cfg.attachment_var ? run.vars[cfg.attachment_var] : null;
  if (cfg.attachment_var && typeof attachmentId !== 'string')
    throw new EmailError('O fluxo ainda não recebeu o documento solicitado.');
  const attachment =
    typeof attachmentId === 'string'
      ? await readFlowPdf(db, run, attachmentId)
      : undefined;
  const claim = await db
    .from('flow_email_deliveries')
    .insert({
      account_id: run.account_id,
      flow_run_id: run.id,
      node_key: nodeKey,
      state: 'processing',
    })
    .select('id')
    .single();
  if (claim.error) {
    if (claim.error.code !== '23505')
      throw new EmailError(
        'Não foi possível registrar o envio. Confira a migration 111.'
      );
    const prior = await db
      .from('flow_email_deliveries')
      .select('state,provider_message_id')
      .eq('account_id', run.account_id)
      .eq('flow_run_id', run.id)
      .eq('node_key', nodeKey)
      .maybeSingle();
    if (
      !prior.error &&
      prior.data?.state === 'accepted' &&
      prior.data.provider_message_id
    )
      return String(prior.data.provider_message_id);
    throw new EmailError(
      'Este envio já foi tentado. Confira o histórico no Brevo antes de reenviar.',
      true
    );
  }
  if (!claim.data?.id)
    throw new EmailError('Não foi possível confirmar o registro do envio.');
  let messageId: string;
  try {
    messageId = await sendBrevoEmail({
      apiKey: decrypt(settings.api_key_encrypted),
      senderEmail: settings.sender_email,
      senderName: settings.sender_name,
      to: cfg.to,
      subject: cfg.subject,
      text: cfg.text,
      deliveryId: claim.data.id,
      attachment,
    });
  } catch (error) {
    await db
      .from('flow_email_deliveries')
      .update({
        state:
          error instanceof EmailError && !error.uncertain
            ? 'rejected'
            : 'uncertain',
        updated_at: new Date().toISOString(),
      })
      .eq('id', claim.data.id)
      .eq('account_id', run.account_id);
    throw error;
  }
  const saved = await db
    .from('flow_email_deliveries')
    .update({
      state: 'accepted',
      provider_message_id: messageId,
      updated_at: new Date().toISOString(),
    })
    .eq('id', claim.data.id)
    .eq('account_id', run.account_id)
    .select('id')
    .single();
  if (saved.error || !saved.data)
    throw new EmailError(
      'O Brevo aceitou o envio, mas a confirmação local falhou. Não reenvie sem conferir.',
      true
    );
  return messageId;
}
