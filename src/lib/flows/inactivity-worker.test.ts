import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createFakeDb, type FakeTables } from './fake-db.test-helper';
const h = vi.hoisted(() => ({ text: vi.fn(), buttons: vi.fn() }));
vi.mock('./meta-send', () => ({ engineSendText: h.text, engineSendInteractiveButtons: h.buttons }));
import { processFlowInactivityTick } from './inactivity-worker';
const now = new Date('2026-11-28T10:02:00Z');
const action = { run_id: 'run', account_id: 'a', user_id: 'u', contact_id: 'c', conversation_id: 'cv', node_key: 'collect', transition_seq: 1,
  action: 'reminder', text: 'Ainda está aí, {{vars.nome}}?', activity_at: '2026-11-28T10:00:00Z', vars: { nome: 'Ana' }, node_type: 'collect_messages', collection_token: 'token', done_label: 'Concluir' };
let tables: FakeTables;
beforeEach(() => {
  h.text.mockReset().mockResolvedValue({ whatsapp_message_id: 'sent' }); h.buttons.mockReset().mockResolvedValue({ whatsapp_message_id: 'sent' });
  tables = { flow_runs: [{ id: 'run', account_id: 'a', status: 'active', current_node_key: 'collect', transition_seq: 1 }],
    conversations: [{ id: 'cv', account_id: 'a', status: 'open', last_inbound_at: '2026-11-28T10:00:00Z' }] };
});
function database(actions = [action]) { return { ...createFakeDb(tables), rpc: async () => ({ data: actions, error: null }) } as unknown as SupabaseClient; }
describe('inactivity message dispatch', () => {
  it('keeps the completion button available in the collection reminder', async () => {
    expect(await processFlowInactivityTick(database(), now)).toMatchObject({ sent: 1 });
    expect(h.buttons).toHaveBeenCalledWith(expect.objectContaining({ bodyText: 'Ainda está aí, Ana?', buttons: [{ id: 'collect_done:token', title: 'Concluir' }] }));
  });
  it.each(['customer_returned','human_assigned','flow_advanced','different_account'])('skips stale action after %s', async (reason) => {
    if (reason === 'customer_returned') tables.conversations[0].last_inbound_at = '2026-11-28T10:01:00Z';
    if (reason === 'human_assigned') tables.conversations[0].assigned_agent_id = 'agent';
    if (reason === 'flow_advanced') tables.flow_runs[0].transition_seq = 2;
    if (reason === 'different_account') tables.conversations[0].account_id = 'other';
    expect(await processFlowInactivityTick(database(), now)).toMatchObject({ skipped: 1, sent: 0 });
    expect(h.text).not.toHaveBeenCalled(); expect(h.buttons).not.toHaveBeenCalled();
  });
  it('sends closure only for the closed conversation and timed-out run', async () => {
    tables.flow_runs[0].status = 'timed_out'; tables.conversations[0].status = 'closed';
    expect(await processFlowInactivityTick(database([{ ...action, action: 'close' }]), now)).toMatchObject({ sent: 1 });
    expect(h.text).toHaveBeenCalledOnce(); expect(h.buttons).not.toHaveBeenCalled();
  });
  it('does not retry an uncertain provider failure inside a tick', async () => {
    h.buttons.mockRejectedValueOnce(new Error('timeout'));
    expect(await processFlowInactivityTick(database(), now)).toMatchObject({ failed: 1 });
    expect(h.buttons).toHaveBeenCalledTimes(1);
    expect(tables.flow_run_events[0]).toMatchObject({ event_type: 'error', payload: { reason: 'inactivity_reminder_not_confirmed' } });
  });
  it('does not send free-form messages outside the customer service window', async () => {
    tables.conversations[0].last_inbound_at = '2026-11-26T10:00:00Z';
    expect(await processFlowInactivityTick(database(), now)).toMatchObject({ skipped: 1 });
    expect(h.buttons).not.toHaveBeenCalled();
  });
});
