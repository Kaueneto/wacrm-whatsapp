import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, expect, it } from 'vitest';
import type { AgentOverview } from './agent-overview';
const db = new PGlite();
const id = (n: number) =>
  `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
beforeAll(async () => {
  await db.exec(`
    create role anon;create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select current_setting('test.user')::uuid$$;
    grant usage on schema auth to authenticated;
    create table profiles(user_id uuid,account_id uuid,account_role text);
    create table team_members(user_id uuid,account_id uuid,team_id uuid);
    create table contacts(id uuid,account_id uuid,name text,phone text);
    create table conversations(id uuid,account_id uuid,contact_id uuid,team_id uuid,
      assigned_agent_id uuid,team_queue_enabled boolean,queue_entered_at timestamptz,
      status text,first_inbound_at timestamptz,last_inbound_at timestamptz,last_reply_at timestamptz,
      closed_at timestamptz,last_message_at timestamptz);
    create table messages(id uuid,conversation_id uuid,sender_id uuid,sender_type text,
      ai_generated boolean,status text,created_at timestamptz);
    create table conversation_assignment_events(conversation_id uuid,agent_id uuid,created_at timestamptz);
    alter table profiles enable row level security;
    create policy self on profiles for select using(user_id=auth.uid());
    alter table conversations enable row level security;
    create policy visible on conversations for select using(account_id=current_setting('test.account')::uuid
      and (assigned_agent_id=auth.uid() or (team_queue_enabled and assigned_agent_id is null and exists
        (select 1 from team_members t where t.team_id=conversations.team_id and t.account_id=conversations.account_id and t.user_id=auth.uid()))));
    alter table messages enable row level security;
    create policy visible on messages for select using(exists(select 1 from conversations c where c.id=conversation_id));
    alter table contacts enable row level security;
    create policy visible on contacts for select using(exists(select 1 from conversations c where c.contact_id=contacts.id));
    alter table conversation_assignment_events enable row level security;
    create policy visible on conversation_assignment_events for select using(exists(select 1 from conversations c where c.id=conversation_id));
    grant select on all tables in schema public to authenticated;
    create view started_conversations with(security_invoker=true) as select * from conversations where last_message_at is not null;
    grant select on started_conversations to authenticated;
  `);
  await db.exec(
    readFileSync('supabase/migrations/121_agent_dashboard.sql', 'utf8')
  );
  await db.query(
    "insert into profiles values($1,$3,'agent'),($2,$3,'agent'),($4,$3,'owner')",
    [id(1), id(2), id(10), id(3)]
  );
  await db.query('insert into team_members values($1,$2,$3)', [
    id(1),
    id(10),
    id(20),
  ]);
  for (let n = 1; n <= 7; n++) {
    await db.query('insert into contacts values($1,$2,$3,$4)', [
      id(100 + n),
      n === 7 ? id(11) : id(10),
      `Contact ${n}`,
      '5562999990000',
    ]);
    await db.query(
      `insert into conversations values($1,$2,$3,$4,$5,$6,
      case when $6 then now()-interval '50 minutes' end,$7,
      now()-interval '2 days',now()-case when $7='pending' then interval '23 hours' else interval '10 minutes' end,
      case when $7='pending' then null else now()-interval '20 minutes' end,
      case when $7='closed' then now()-interval '2 hours' end,now())`,
      [
        id(200 + n),
        n === 7 ? id(11) : id(10),
        id(100 + n),
        n === 5 ? id(21) : id(20),
        [4, 5].includes(n) ? null : n === 6 ? id(2) : id(1),
        [4, 5].includes(n),
        n === 2 ? 'pending' : n === 3 ? 'closed' : 'open',
      ]
    );
    await db.query(
      "insert into conversation_assignment_events values($1,$2,now()-interval '3 hours')",
      [id(200 + n), n === 6 ? id(2) : id(1)]
    );
  }
  for (const [n, type, minutes, sender, ai, status] of [
    [1, 'customer', 60, null, false, 'delivered'],
    [2, 'customer', 55, null, false, 'delivered'],
    [3, 'bot', 54, null, false, 'sent'],
    [4, 'agent', 53, 1, true, 'sent'],
    [5, 'agent', 40, 1, false, 'sent'],
    [6, 'agent', 39, 1, false, 'sent'],
    [7, 'customer', 30, null, false, 'delivered'],
    [8, 'agent', 20, 1, false, 'sent'],
    [9, 'customer', 10, null, false, 'delivered'],
    [10, 'agent', 5, 1, false, 'failed'],
  ] as const) {
    await db.query(
      'insert into messages values($1,$2,$3,$4,$5,$6,now()-make_interval(mins=>$7))',
      [
        id(300 + n),
        id(201),
        sender ? id(sender) : null,
        type,
        ai,
        status,
        minutes,
      ]
    );
  }
  await db.query(
    "insert into messages values($1,$2,null,'customer',false,'delivered',now()-interval '23 hours')",
    [id(320), id(202)]
  );
  await db.query(
    "insert into messages values($1,$2,null,'customer',false,'delivered',now()-interval '40 minutes')",
    [id(321), id(204)]
  );
  await db.query(
    "insert into messages values($1,$2,null,'customer',false,'delivered',now()-interval '10 minutes')",
    [id(322), id(206)]
  );
}, 30000);
afterAll(() => db.close());
async function load(user = 1, days = 7, tz = 'UTC') {
  await db.exec('reset role');
  await db.query(
    "select set_config('test.user',$1,false),set_config('test.account',$2,false)",
    [id(user), id(10)]
  );
  await db.exec('set role authenticated');
  return (
    await db.query<{ data: AgentOverview }>(
      'select agent_dashboard($1,$2) data',
      [days, tz]
    )
  ).rows[0].data;
}
it('keeps personal counts separate from the eligible shared queue and excludes other accounts/agents', async () => {
  const data = await load();
  expect(data.counts).toEqual({ open: 1, pending: 1, closed: 1 });
  expect(data.newConversations).toBe(3);
  expect(data.resolved).toBe(1);
  expect(data.teamQueue).toBe(1);
  expect(data.waiting).toBe(2);
  expect(data.windowsClosing).toBe(1);
  expect(
    data.activity.some((e) =>
      ['Contact 5', 'Contact 6', 'Contact 7'].includes(e.name || '')
    )
  ).toBe(false);
  expect(data.activity.some((e) => e.name === 'Contact 4')).toBe(true);
  const other = await load(2);
  expect(other.counts).toEqual({ open: 1, pending: 0, closed: 0 });
  expect(other.teamQueue).toBe(0);
});
it('measures the first human reply to each customer burst, excluding bot, AI, failed and follow-up replies', async () => {
  const data = await load();
  expect(data.replySamples).toBe(2);
  expect(data.averageReplyMinutes).toBeCloseTo(15, 2);
  expect(
    data.series.filter((p) => p.averageReplyMinutes !== null).length
  ).toBeGreaterThan(0);
  expect(data.activity.filter((e) => e.kind === 'outbound')).toHaveLength(3);
});
it('validates range, respects time zones, and represents no-response buckets with null', async () => {
  const data = await load(1, 7, 'America/Sao_Paulo');
  expect(data.timeZone).toBe('America/Sao_Paulo');
  expect(data.series).toHaveLength(7);
  expect(data.series.some((p) => p.averageReplyMinutes === null)).toBe(true);
  expect((await load(1, 7, 'invalid/timezone')).timeZone).toBe('UTC');
  await expect(load(1, 365)).rejects.toMatchObject({ code: '22023' });
});
it('rejects anonymous or non-agent callers instead of returning organization metrics', async () => {
  await expect(load(3)).rejects.toMatchObject({ code: '42501' });
  await db.exec('reset role;set role anon');
  await expect(db.query('select agent_dashboard(7)')).rejects.toMatchObject({
    code: '42501',
  });
});
