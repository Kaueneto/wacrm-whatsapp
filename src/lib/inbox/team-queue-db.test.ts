import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, afterAll, it, expect } from 'vitest';
const db = new PGlite();
const id = (n: number) =>
  `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
beforeAll(async () => {
  await db.exec(`
    create role anon;create role authenticated;create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
    grant usage on schema auth to authenticated;
    create table accounts(id uuid primary key);
    create table teams(id uuid primary key,account_id uuid);
    create table profiles(user_id uuid primary key,account_id uuid,account_role text);
    create table team_members(team_id uuid,account_id uuid,user_id uuid);
    create table conversations(id uuid primary key,account_id uuid,contact_id uuid,team_id uuid,
      assigned_agent_id uuid,status text,ai_autoreply_disabled boolean,last_message_at timestamptz,
      last_inbound_at timestamptz,last_reply_at timestamptz,closed_at timestamptz);
    create table messages(id uuid,conversation_id uuid,sender_type text,created_at timestamptz);
    create function is_account_member(a uuid,r text) returns boolean language sql stable security definer as $$
      select exists(select 1 from profiles where account_id=a and user_id=auth.uid())$$;
    create function can_access_conversation(a uuid,t uuid,u uuid) returns boolean language sql stable as $$select u=auth.uid()$$;
    create function can_supervise_team(a uuid,t uuid) returns boolean language sql stable as $$select false$$;
    create function is_team_assignee(t uuid,a uuid,u uuid) returns boolean language sql stable as $$
      select exists(select 1 from team_members where team_id=t and account_id=a and user_id=u)$$;
    alter table conversations enable row level security;
    create policy base on conversations for all to authenticated using(is_account_member(account_id,'agent'));
    create policy support_conversation_scope on conversations as restrictive for all to authenticated using(false);
    grant select on conversations,profiles,team_members to authenticated;
  `);
  await db.exec(
    readFileSync('supabase/migrations/104_team_self_service_queue.sql', 'utf8')
  );
  await db.exec(
    readFileSync('supabase/migrations/120_support_queue_fifo.sql', 'utf8')
  );
}, 30000);
beforeEach(async () => {
  await db.exec(
    'reset role;truncate accounts,teams,profiles,team_members,conversations,messages'
  );
  await db.query('insert into accounts values($1)', [id(1)]);
  await db.query('insert into teams values($1,$3),($2,$3)', [
    id(2),
    id(3),
    id(1),
  ]);
  await db.query(
    "insert into profiles values($1,$4,'agent'),($2,$4,'agent'),($3,$4,'agent')",
    [id(4), id(5), id(9), id(1)]
  );
  await db.query(
    'insert into team_members values($1,$3,$4),($2,$3,$5),($1,$3,$6)',
    [id(2), id(3), id(1), id(4), id(5), id(9)]
  );
  await db.query(
    "insert into conversations(id,account_id,contact_id,status,last_message_at,last_inbound_at) values($1,$2,$3,'open','2026-11-29T10:00Z','2026-11-29T10:00Z')",
    [id(6), id(1), id(7)]
  );
});
afterAll(() => db.close());
async function asUser(n: number) {
  await db.exec('reset role');
  await db.query("select set_config('test.user',$1,false)", [id(n)]);
  await db.exec('set role authenticated');
}
async function route() {
  await db.query(
    "select route_support_conversation($1,$2,$3,null,'team_queue')",
    [id(1), id(7), id(2)]
  );
}
it('makes a handoff visible to the destination team only and lets one member claim it', async () => {
  await route();
  await asUser(5);
  expect((await db.query('select * from conversations')).rows).toHaveLength(0);
  await expect(
    db.query('select claim_team_conversation($1)', [id(6)])
  ).rejects.toMatchObject({ code: '42501' });
  await asUser(4);
  expect((await db.query('select * from conversations')).rows).toHaveLength(1);
  await db.query('select claim_team_conversation($1)', [id(6)]);
  expect(
    (
      await db.query(
        'select assigned_agent_id,queue_entered_at from conversations'
      )
    ).rows[0]
  ).toMatchObject({ assigned_agent_id: id(4), queue_entered_at: null });
  await asUser(9);
  await expect(
    db.query('select claim_team_conversation($1)', [id(6)])
  ).rejects.toMatchObject({ code: 'P0001' });
});
it('does not move the queue timestamp on extra messages, receipts, bot replies or rerouting', async () => {
  const before = (
    await db.query<{ queue_entered_at: Date | null }>(
      'select queue_entered_at from conversations'
    )
  ).rows[0];
  await db.exec(
    "update conversations set last_inbound_at='2026-11-29T11:00Z',last_message_at='2026-11-29T11:00Z'"
  );
  await route();
  await db.exec("update conversations set last_reply_at='2026-11-29T11:01Z'");
  expect(
    (
      await db.query<{ queue_entered_at: Date | null }>(
        'select queue_entered_at from conversations'
      )
    ).rows[0]
  ).toEqual(before);
});
it('starts a new queue turn after closure and does not queue a campaign-only thread', async () => {
  await db.exec(
    "update conversations set status='closed',closed_at='2026-11-29T11:00Z'"
  );
  expect(
    (
      await db.query<{ queue_entered_at: Date | null }>(
        'select queue_entered_at from conversations'
      )
    ).rows[0].queue_entered_at
  ).toBeNull();
  // The message-times trigger can update last_inbound_at before reopening.
  await db.exec(
    "update conversations set last_inbound_at='2026-11-29T12:00Z';update conversations set status='open'"
  );
  expect(
    (
      await db.query<{ queue_entered_at: Date }>(
        'select queue_entered_at from conversations'
      )
    ).rows[0].queue_entered_at.toISOString()
  ).toBe('2026-11-29T12:00:00.000Z');
  await db.query(
    "insert into conversations(id,account_id,contact_id,status,last_message_at) values($1,$2,$3,'open',now())",
    [id(8), id(1), id(10)]
  );
  expect(
    (
      await db.query<{ queue_entered_at: Date | null }>(
        'select queue_entered_at from conversations where id=$1',
        [id(8)]
      )
    ).rows[0].queue_entered_at
  ).toBeNull();
});
it('deployment preflight detects missing queue components without processing anything', async () => {
  expect(
    (await db.query<{ ready: boolean }>('select support_queue_ready() ready'))
      .rows[0].ready
  ).toBe(true);
  await db.exec(
    'begin;alter table conversations disable trigger track_support_queue_entry'
  );
  expect(
    (await db.query<{ ready: boolean }>('select support_queue_ready() ready'))
      .rows[0].ready
  ).toBe(false);
  await db.exec('rollback');
});

it('starts a fresh turn if an unassigned conversation was answered and the customer replies again', async () => {
  await db.exec("update conversations set last_reply_at='2026-11-29T11:00Z'");
  expect(
    (
      await db.query<{ queue_entered_at: Date | null }>(
        'select queue_entered_at from conversations'
      )
    ).rows[0].queue_entered_at
  ).toBeNull();
  await db.exec("update conversations set last_inbound_at='2026-11-29T12:00Z'");
  const row = (
    await db.query<{ queue_entered_at: Date }>(
      'select queue_entered_at from conversations'
    )
  ).rows[0];
  expect(row.queue_entered_at.toISOString()).toBe('2026-11-29T12:00:00.000Z');
});
