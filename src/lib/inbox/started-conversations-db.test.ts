import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

const db = new PGlite();
beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table conversations(id text primary key,account_id text,status text,
      last_message_at timestamptz,last_inbound_at timestamptz,last_reply_at timestamptz);
    alter table conversations enable row level security;
    create policy tenant on conversations for select to authenticated
      using(account_id = current_setting('test.account',true));
    grant select on conversations to authenticated;
    create function dashboard_admin_overview_data(integer,text) returns jsonb
      language plpgsql stable security definer set search_path=public as $$
      begin
        if current_setting('test.admin',true) is distinct from 'yes' then
          raise exception 'Forbidden' using errcode='42501';
        end if;
        return (select jsonb_build_object('count',count(*)) FROM conversations
          WHERE account_id=current_setting('test.account',true));
      end; $$;
    create function supervisor_dashboard_metrics(integer,text) returns jsonb
      language sql stable security definer set search_path=public as $$
      select jsonb_build_object('count',count(*)) FROM public.conversations c
      WHERE c.account_id=current_setting('test.account',true) $$;
  `);
  await db.exec(
    readFileSync(
      'supabase/migrations/119_started_conversation_queue.sql',
      'utf8'
    )
  );
}, 30000);
beforeEach(async () => {
  await db.exec(`reset role; set test.account='a'; set test.admin='no'; truncate conversations;
    insert into conversations values
      ('opening-only','a','open',null,null,null),
      ('history','a','closed','2026-11-28',null,null),
      ('other-account','b','open','2026-11-29',null,null);`);
});
afterAll(() => db.close());

it('keeps a direct-link thread but excludes it from the queue until first interaction', async () => {
  expect(
    (await db.query("select * from conversations where id='opening-only'")).rows
  ).toHaveLength(1);
  expect(
    (await db.query('select id from started_conversations order by id')).rows
  ).toEqual([{ id: 'history' }, { id: 'other-account' }]);
  await db.exec(
    "update conversations set last_message_at='2026-11-29' where id='opening-only'"
  );
  expect(
    (
      await db.query(
        "select id from started_conversations where id='opening-only'"
      )
    ).rows
  ).toHaveLength(1);
});
it('retains existing RLS and denies anonymous access to the queue view', async () => {
  await db.exec('set role authenticated');
  expect((await db.query('select id from started_conversations')).rows).toEqual(
    [{ id: 'history' }]
  );
  await db.exec('reset role; set role anon');
  await expect(
    db.query('select id from started_conversations')
  ).rejects.toMatchObject({ code: '42501' });
});
it('excludes drafts from both analytics without changing their access guards', async () => {
  await expect(
    db.query("select dashboard_admin_overview_data(30,'UTC')")
  ).rejects.toMatchObject({ code: '42501' });
  await db.exec("set test.admin='yes'");
  for (const fn of [
    'dashboard_admin_overview_data',
    'supervisor_dashboard_metrics',
  ]) {
    const result = await db.query<{ data: { count: number } }>(
      `select ${fn}(30,'UTC') data`
    );
    expect(result.rows[0].data.count).toBe(1);
  }
  await db.exec(
    "update conversations set last_inbound_at='2026-11-29' where id='opening-only'"
  );
  expect(
    (
      await db.query<{ data: { count: number } }>(
        "select dashboard_admin_overview_data(30,'UTC') data"
      )
    ).rows[0].data.count
  ).toBe(2);
});
