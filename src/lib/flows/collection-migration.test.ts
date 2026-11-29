import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_INACTIVITY } from './collection';

const db = new PGlite();
const account = '00000000-0000-0000-0000-000000000001';
const other = '00000000-0000-0000-0000-000000000002';
const run = '00000000-0000-0000-0000-000000000003';
const flow = '00000000-0000-0000-0000-000000000004';
const conversation = '00000000-0000-0000-0000-000000000005';
const start = '2026-11-28T10:00:00Z';
beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table flows(id uuid primary key, account_id uuid, status text, fallback_policy jsonb);
    create table flow_nodes(flow_id uuid,node_key text,node_type text constraint flow_nodes_node_type_check check(node_type in ('collect_input')),config jsonb);
    create table conversations(id uuid primary key,account_id uuid,status text,last_inbound_at timestamptz,
      assigned_agent_id uuid,team_queue_enabled boolean default false,ai_autoreply_disabled boolean default false,ai_flow_context jsonb,updated_at timestamptz);
    create table flow_runs(id uuid primary key,account_id uuid,user_id uuid,contact_id uuid,conversation_id uuid,flow_id uuid,
      current_node_key text,status text,transition_seq integer default 0,reprompt_count integer default 0,vars jsonb default '{}',
      last_advanced_at timestamptz,ended_at timestamptz,end_reason text);
    create table flow_run_events(flow_run_id uuid,node_key text,event_type text,payload jsonb);`);
  await db.exec(
    readFileSync(
      'supabase/migrations/113_flow_collection_inactivity.sql',
      'utf8'
    )
  );
  await db.exec(readFileSync('supabase/migrations/114_flow_inactivity_legacy_queue.sql','utf8'));
});
afterAll(() => db.close());
beforeEach(async () => {
  await db.exec(
    'truncate flows,flow_nodes,conversations,flow_runs,flow_run_events'
  );
  await db.query(
    "insert into flows values ($1,$2,'active','{\"on_timeout_hours\":1}')",
    [flow, account]
  );
  await db.query(
    "insert into flow_nodes values ($1,'collect','collect_messages',$2)",
    [
      flow,
      JSON.stringify({
        prompt_text: 'Informe seus dados',
        var_key: 'dados',
        done_label: 'Concluir',
        done_keyword: 'concluir',
        next_node_key: 'end',
        inactivity: DEFAULT_INACTIVITY,
      }),
    ]
  );
  await db.query(
    "insert into conversations(id,account_id,status,last_inbound_at) values ($1,$2,'open',$3)",
    [conversation, account, start]
  );
  await db.query(
    "insert into flow_runs(id,account_id,user_id,contact_id,conversation_id,flow_id,current_node_key,status,last_advanced_at) values ($1,$2,$2,$2,$3,$4,'collect','active',$5)",
    [run, account, conversation, flow, start]
  );
});
async function begin(accountId = account, seq = 0) {
  const result = await db.query<{
    value: { collection_token: string; vars: Record<string, unknown> } | null;
  }>("select begin_flow_collection($1,$2,'collect','collect',$3) as value", [
    run,
    accountId,
    seq,
  ]);
  return result.rows[0].value;
}
async function record(
  token: string,
  message: string,
  text: string,
  finish = false,
  accountId = account
) {
  const result = await db.query<{
    value: { state: string; run?: { vars: Record<string, unknown> } };
  }>("select record_flow_collection($1,$2,'collect',$3,$4,$5,$6) as value", [
    run,
    accountId,
    token,
    message,
    text,
    finish,
  ]);
  return result.rows[0].value;
}
async function tick(time: string, limit = 50) {
  return (
    await db.query<{ action: { action: string; run_id: string } }>(
      'select claim_flow_inactivity($1,$2) as action',
      [time, limit]
    )
  ).rows.map((row) => row.action);
}

describe('collection persistence', () => {
  it('appends several messages atomically, ignores duplicates, and finishes once', async () => {
    const token = (await begin())!.collection_token;
    await Promise.all([
      record(token, 'm1', 'João da Silva'),
      record(token, 'm2', 'Administrativo ou financeiro'),
    ]);
    expect((await record(token, 'm2', 'duplicate')).state).toBe('duplicate');
    const finished = await record(token, 'done', '', true);
    expect(finished.state).toBe('finished');
    expect(finished.run?.vars.dados).toBe(
      'João da Silva\nAdministrativo ou financeiro'
    );
    expect((await record(token, 'late', 'late')).state).toBe('lost');
  });
  it('does not finish without a response or allow another account to read/change the collection', async () => {
    expect(await begin(other)).toBeNull();
    const token = (await begin())!.collection_token;
    expect((await record(token, 'done', '', true)).state).toBe('empty');
    expect((await record(token, 'm', 'secret', false, other)).state).toBe(
      'lost'
    );
  });
  it('bounds collected content and never duplicates rejected oversized text', async () => {
    const token = (await begin())!.collection_token;
    expect((await record(token, 'big', 'x'.repeat(12001))).state).toBe('limit');
    for (let i = 0; i < 30; i++)
      expect((await record(token, `m${i}`, 'a')).state).toBe('saved');
    expect((await record(token, 'extra', 'b')).state).toBe('limit');
    expect((await record(token, 'done', '', true)).run?.vars.dados).toBe(
      Array(30).fill('a').join('\n')
    );
  });
  it('does not allow browsers to call the server collection RPCs', async () => {
    expect(
      (
        await db.query(
          "select has_function_privilege('authenticated','begin_flow_collection(uuid,uuid,text,text,integer)','execute') as allowed"
        )
      ).rows
    ).toEqual([{ allowed: false }]);
  });
});
describe('inactivity lifecycle', () => {
  it('supports a database without the optional team queue column', async () => {
    await db.exec('alter table conversations drop column team_queue_enabled');
    try { expect((await tick('2026-11-28T10:02:00Z'))[0].action).toBe('reminder'); }
    finally { await db.exec('alter table conversations add column team_queue_enabled boolean default false'); }
  });
  it('claims one reminder, waits the grace period and closes the chat once', async () => {
    expect(await tick('2026-11-28T10:01:00Z')).toEqual([]);
    expect((await tick('2026-11-28T10:02:00Z'))[0].action).toBe('reminder');
    expect(await tick('2026-11-28T10:02:00Z')).toEqual([]);
    expect(await tick('2026-11-28T10:04:00Z')).toEqual([]);
    expect((await tick('2026-11-28T10:05:00Z'))[0].action).toBe('close');
    expect(await tick('2026-11-28T10:06:00Z')).toEqual([]);
    expect((await db.query('select status from conversations')).rows).toEqual([
      { status: 'closed' },
    ]);
    expect(
      (await db.query('select status,end_reason from flow_runs')).rows
    ).toEqual([{ status: 'timed_out', end_reason: 'inactivity_closed' }]);
  });
  it('resets the timer when the customer returns', async () => {
    await tick('2026-11-28T10:02:00Z');
    await db.exec(
      "update conversations set last_inbound_at='2026-11-28T10:03:00Z'"
    );
    expect(await tick('2026-11-28T10:04:00Z')).toEqual([]);
    expect((await tick('2026-11-28T10:05:00Z'))[0].action).toBe('reminder');
    expect((await tick('2026-11-28T10:08:00Z'))[0].action).toBe('close');
  });
  it('allows a full grace period even if the worker started late', async () => {
    expect((await tick('2026-11-28T10:30:00Z'))[0].action).toBe('reminder');
    expect(await tick('2026-11-28T10:31:00Z')).toEqual([]);
    expect((await tick('2026-11-28T10:33:00Z'))[0].action).toBe('close');
  });
  it.each([
    "assigned_agent_id='00000000-0000-0000-0000-000000000099'",
    "status='pending'",
    'team_queue_enabled=true',
    'ai_autoreply_disabled=true',
    "ai_flow_context='{}'",
  ])('does not touch human/AI ownership: %s', async (patch) => {
    await db.exec(`update conversations set ${patch}`);
    expect(await tick('2026-11-28T10:30:00Z')).toEqual([]);
  });
  it('leaves disabled policies untouched and avoids generic expiration of managed steps', async () => {
    expect(
      (
        await db.query(
          "select * from list_timed_out_flow_runs('2026-11-28T12:00:00Z',500)"
        )
      ).rows
    ).toEqual([]);
    await db.exec(
      `update flow_nodes set config=jsonb_set(config,'{inactivity,enabled}','false')`
    );
    expect(await tick('2026-11-28T10:30:00Z')).toEqual([]);
    expect(
      (
        await db.query(
          "select id from list_timed_out_flow_runs('2026-11-28T12:00:00Z',500)"
        )
      ).rows
    ).toHaveLength(1);
  });
  it('provides a read-only structural check when the limit is zero', async () => {
    expect(await tick('2026-11-28T10:30:00Z', 0)).toEqual([]);
    expect(
      (await db.query('select idle_reminder_activity_at from flow_runs')).rows
    ).toEqual([{ idle_reminder_activity_at: null }]);
  });
});
