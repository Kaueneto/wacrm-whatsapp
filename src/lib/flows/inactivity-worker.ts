import type { SupabaseClient } from '@supabase/supabase-js';
import { engineSendInteractiveButtons, engineSendText } from './meta-send';
import { customerServiceWindow } from '@/lib/whatsapp/customer-service-window';
import { collectionDoneId, interpolateCollectionText } from './collection';

interface InactivityAction {
  run_id: string;
  account_id: string;
  user_id: string;
  contact_id: string;
  conversation_id: string;
  node_key: string;
  transition_seq: number;
  action: 'reminder' | 'close';
  text: string;
  activity_at: string;
  vars: Record<string, unknown>;
  node_type: string;
  collection_token: string | null;
  done_label: string | null;
}

export async function processFlowInactivityTick(
  db: SupabaseClient,
  now = new Date()
) {
  const claimed = await db.rpc('claim_flow_inactivity', {
    p_now: now.toISOString(),
    p_limit: 50,
  });
  if (claimed.error)
    throw new Error(
      'Não foi possível processar inatividade. Confira a migration 113.'
    );
  const result = { claimed: 0, sent: 0, skipped: 0, failed: 0 };
  for (const action of (claimed.data ?? []) as InactivityAction[]) {
    result.claimed++;
    try {
      const run = await db
        .from('flow_runs')
        .select('id')
        .eq('id', action.run_id)
        .eq('account_id', action.account_id)
        .eq('status', action.action === 'close' ? 'timed_out' : 'active')
        .eq('current_node_key', action.node_key)
        .eq('transition_seq', action.transition_seq)
        .maybeSingle();
      const conversation = await db
        .from('conversations')
        .select('*')
        .eq('id', action.conversation_id)
        .eq('account_id', action.account_id)
        .maybeSingle();
      const c = conversation.data;
      if (run.error || conversation.error)
        throw new Error('Falha ao conferir o atendimento.');
      if (
        !run.data ||
        !c ||
        c.status !== (action.action === 'close' ? 'closed' : 'open') ||
        c.assigned_agent_id ||
        c.team_queue_enabled ||
        c.ai_autoreply_disabled ||
        c.ai_flow_context ||
        (c.last_inbound_at &&
          Date.parse(c.last_inbound_at) > Date.parse(action.activity_at)) ||
        customerServiceWindow(c.last_inbound_at, now.getTime()).expired
      ) {
        result.skipped++;
        continue;
      }
      const common = {
        accountId: action.account_id,
        userId: action.user_id,
        conversationId: action.conversation_id,
        contactId: action.contact_id,
      };
      const text = interpolateCollectionText(action.text, action.vars).slice(
        0,
        4096
      );
      const sent =
        action.action === 'reminder' &&
        action.node_type === 'collect_messages' &&
        action.collection_token
          ? await engineSendInteractiveButtons({
              ...common,
              bodyText: text.slice(0, 1024),
              buttons: [
                {
                  id: collectionDoneId(action.collection_token),
                  title: action.done_label || 'Concluir',
                },
              ],
            })
          : await engineSendText({ ...common, text });
      const logged = await db
        .from('flow_run_events')
        .insert({
          flow_run_id: action.run_id,
          node_key: action.node_key,
          event_type: 'message_sent',
          payload: {
            reason: `inactivity_${action.action}`,
            whatsapp_message_id: sent.whatsapp_message_id,
          },
        });
      if (logged.error) throw new Error('Falha ao registrar a confirmação.');
      result.sent++;
    } catch {
      result.failed++;
      // No blind resend: the external provider might have accepted the message.
      await db
        .from('flow_run_events')
        .insert({
          flow_run_id: action.run_id,
          node_key: action.node_key,
          event_type: 'error',
          payload: { reason: `inactivity_${action.action}_not_confirmed` },
        });
    }
  }
  return result;
}
