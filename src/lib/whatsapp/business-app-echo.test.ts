import { expect, it, vi } from 'vitest';
const { writes, db } = vi.hoisted(() => {
  const writes: {table:string; patch:Record<string,unknown>}[] = [];
  const db = { from: (table:string) => {
    const value = table === 'whatsapp_config' ? {account_id:'account',user_id:'owner',access_token:'token'}
      : table === 'contacts' ? [{id:'contact',phone:'5562999990001'}]
      : table === 'conversations' ? [{id:'conversation',status:'closed'}] : [];
    const chain = {
      select: () => chain, eq: () => chain, in: () => chain, order: () => chain, lte: () => chain,
      limit: () => Promise.resolve({data:value,error:null}),
      single: () => Promise.resolve({data:value,error:null}),
      maybeSingle: () => Promise.resolve({data:null,error:null}),
      update: (patch:Record<string,unknown>) => { writes.push({table,patch}); return chain; },
      upsert: (patch:Record<string,unknown>) => {writes.push({table,patch});return Promise.resolve({error:null});},
      or: () => Promise.resolve({error:null}),
      then: (resolve:(v:unknown)=>unknown) => Promise.resolve({data:value,error:null}).then(resolve),
    };
    return chain;
  }};
  return {writes,db};
});
vi.mock('@supabase/supabase-js', () => ({createClient:()=>db}));
vi.mock('./encryption', () => ({decrypt:()=> 'token'}));
vi.mock('./message-status-sync', () => ({applyPendingMessageStatuses:vi.fn(),applyMessageStatus:vi.fn()}));
vi.mock('@/lib/automations/engine', () => ({resumeAwaitingReply:vi.fn(),runAutomationsForTrigger:vi.fn()}));
vi.mock('@/lib/flows/engine', () => ({dispatchInboundToFlows:vi.fn()}));
vi.mock('@/lib/ai/auto-reply', () => ({dispatchInboundToAiReply:vi.fn()}));
import { processWebhook } from './webhook-processor';
import { dispatchInboundToFlows } from '@/lib/flows/engine';
it('saves a phone-sent echo as outgoing to its recipient without customer effects', async () => {
  await processWebhook({entry:[{id:'waba',changes:[{field:'smb_message_echoes',value:{
    messaging_product:'whatsapp', metadata:{phone_number_id:'sender',display_phone_number:'business'},
    message_echoes:[{id:'echo',from:'5562999999999',to:'5562999990001',timestamp:'1795982400',type:'text',text:{body:'Pelo celular'}}],
  }}]}]});
  expect(writes.find(w=>w.table==='messages')?.patch).toMatchObject({conversation_id:'conversation',sender_type:'agent',sender_id:null,message_id:'echo',content_text:'Pelo celular'});
  expect(writes.find(w=>w.table==='conversations')?.patch).not.toHaveProperty('last_inbound_at');
  expect(dispatchInboundToFlows).not.toHaveBeenCalled();
  expect(writes.find(w=>w.table==='flow_runs')?.patch.status).toBe('paused_by_agent');
});
