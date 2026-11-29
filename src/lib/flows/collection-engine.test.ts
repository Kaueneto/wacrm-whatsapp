import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeTables } from './fake-db.test-helper';
const h = vi.hoisted(() => ({ tables: {} as FakeTables, rpc: vi.fn(), text: vi.fn(), buttons: vi.fn() }));
vi.mock('./admin-client', async () => {
  const { createFakeDb } = await import('./fake-db.test-helper');
  return { supabaseAdmin: () => ({ ...createFakeDb(h.tables), rpc: h.rpc }) };
});
vi.mock('./meta-send', () => ({ engineSendText: h.text, engineSendInteractiveButtons: h.buttons, engineSendInteractiveList: vi.fn(), engineSendMedia: vi.fn() }));
import { dispatchInboundToFlows } from './engine';
const initial = () => ({ id: 'run', account_id: 'a', user_id: 'u', contact_id: 'c', conversation_id: 'cv', flow_id: 'flow', current_node_key: 'collect', collection_token: 'token', transition_seq: 1, vars: {}, status: 'active', reprompt_count: 0, last_advanced_at: new Date().toISOString() });
beforeEach(() => {
  h.rpc.mockReset(); h.text.mockReset().mockResolvedValue({ whatsapp_message_id: 'text' }); h.buttons.mockReset().mockResolvedValue({ whatsapp_message_id: 'buttons' });
  h.tables = { flows: [{ id: 'flow', account_id: 'a', status: 'active', fallback_policy: {} }], flow_runs: [initial()], flow_run_events: [],
    flow_nodes: [{ flow_id: 'flow', node_key: 'collect', node_type: 'collect_messages', config: { prompt_text: 'Envie os dados', var_key: 'dados', done_label: 'Concluir', done_keyword: 'concluir', next_node_key: 'summary' } },
      { flow_id: 'flow', node_key: 'summary', node_type: 'send_message', config: { text: 'Confira: {{vars.dados}}', next_node_key: 'end' } }, { flow_id: 'flow', node_key: 'end', node_type: 'end', config: {} }] };
});
const dispatch = (message: {kind:'text';text:string;meta_message_id:string}|{kind:'interactive_reply';reply_id:string;reply_title:string;meta_message_id:string}) => dispatchInboundToFlows({ accountId:'a',userId:'u',contactId:'c',conversationId:'cv',isFirstInboundMessage:false,message });
describe('multiple-message collection runtime',()=>{
  it('stores text via the atomic RPC without advancing or responding to every message',async()=>{
    h.rpc.mockResolvedValue({data:{state:'saved',run:{...initial(),transition_seq:2,vars:{dados:'João'}}},error:null});
    expect(await dispatch({kind:'text',text:'João',meta_message_id:'m1'})).toMatchObject({consumed:true,outcome:'advanced'});
    expect(h.rpc).toHaveBeenCalledWith('record_flow_collection',expect.objectContaining({p_text:'João',p_message:'m1',p_finish:false,p_token:'token'}));
    expect(h.text).not.toHaveBeenCalled(); expect(h.buttons).not.toHaveBeenCalled();
    expect(h.tables.flow_run_events).not.toContainEqual(expect.objectContaining({event_type:'reply_received'}));
  });
  it('advances only after an explicit finish and carries the entire collected text onward',async()=>{
    h.rpc.mockResolvedValue({data:{state:'finished',run:{...initial(),current_node_key:'summary',transition_seq:3,vars:{dados:'João\nFinanceiro ou administrativo'}}},error:null});
    await dispatch({kind:'interactive_reply',reply_id:'collect_done:token',reply_title:'Concluir',meta_message_id:'done'});
    expect(h.rpc).toHaveBeenCalledWith('record_flow_collection',expect.objectContaining({p_finish:true}));
    expect(h.text).toHaveBeenCalledWith(expect.objectContaining({text:'Confira: João\nFinanceiro ou administrativo'}));
  });
  it('ignores a stale completion button from a previous collection visit',async()=>{
    await dispatch({kind:'interactive_reply',reply_id:'collect_done:old',reply_title:'Concluir',meta_message_id:'old'});
    expect(h.rpc).not.toHaveBeenCalled(); expect(h.text).not.toHaveBeenCalled();
  });
  it('does not mark the reply consumed in the audit before a failed buffer write',async()=>{
    h.rpc.mockResolvedValue({data:null,error:{message:'unavailable'}});
    expect(await dispatch({kind:'text',text:'João',meta_message_id:'m1'})).toMatchObject({consumed:true,outcome:'run_error'});
    expect(h.tables.flow_run_events).not.toContainEqual(expect.objectContaining({event_type:'reply_received'}));
  });
});
