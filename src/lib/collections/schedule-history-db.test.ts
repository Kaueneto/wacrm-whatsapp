import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
const db = new PGlite();
const account = '00000000-0000-0000-0000-000000000001';
const other = '00000000-0000-0000-0000-000000000002';
const admin = '00000000-0000-0000-0000-000000000011';
const agent = '00000000-0000-0000-0000-000000000012';
async function claim() {
  return (
    await db.query<{ schedule_lease: string }>(
      'select * from claim_collection_schedule()'
    )
  ).rows[0];
}
async function asUser(user: string) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec('set role authenticated');
}
describe('durable scheduled synchronization history', () => {
  beforeAll(async () => {
    await db.exec(`
      create role authenticated; create role anon; create role service_role bypassrls;
      create schema auth; create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table accounts(id uuid primary key);
      create table profiles(user_id uuid,account_id uuid,role text);
      create function is_account_member(target uuid,minimum text) returns boolean language sql stable security definer as $$select exists(select 1 from profiles where user_id=auth.uid() and account_id=target and role in ('owner','admin'))$$;
      create table collection_portfolio_settings(account_id uuid primary key references accounts(id),setup jsonb,schedule_next_at timestamptz,schedule_lease uuid,schedule_lease_until timestamptz);
      create table collection_sync_runs(id uuid primary key default gen_random_uuid(),account_id uuid references accounts(id),state text default 'running',started_at timestamptz default now(),finished_at timestamptz,expires_at timestamptz default now()+interval '20 minutes',total_contracts integer,error text);
      alter table collection_sync_runs enable row level security;
      grant usage on schema public,auth to authenticated,service_role;
      grant select on collection_sync_runs to authenticated;
      create policy run_admin on collection_sync_runs for select to authenticated using(is_account_member(account_id,'admin'));
    `);
    await db.exec(
      readFileSync(
        'supabase/migrations/116_collection_schedule_history.sql',
        'utf8'
      )
    );
  });
  beforeEach(async () => {
    await db.exec(`reset role; truncate accounts cascade; truncate profiles;
      insert into accounts values('${account}'),('${other}');
      insert into profiles values('${admin}','${account}','admin'),('${agent}','${account}','agent');
      insert into collection_portfolio_settings(account_id,setup,schedule_next_at) values('${account}','{"schedule":{"enabled":true}}',now()-interval '1 minute');`);
  });
  afterAll(() => db.close());
  it('creates the attempt in the same transaction as its lease, before any UAU preflight', async () => {
    const row = await claim();
    expect(
      (
        await db.query(
          'select id,state,sync_run_id from collection_schedule_executions'
        )
      ).rows
    ).toEqual([
      { id: row.schedule_lease, state: 'running', sync_run_id: null },
    ]);
    expect(await claim()).toBeUndefined();
  });
  it('keeps separate failures and retries instead of overwriting the previous attempt', async () => {
    await claim();
    await db.exec(
      "update collection_schedule_executions set state='failed',finished_at=now(),error='Conexão indisponível'; update collection_portfolio_settings set schedule_lease=null,schedule_lease_until=null;"
    );
    await claim();
    expect(
      (
        await db.query(
          'select state,error from collection_sync_execution_history order by started_at,id'
        )
      ).rows
    ).toHaveLength(2);
    expect(
      (
        await db.query(
          "select error from collection_sync_execution_history where state='failed'"
        )
      ).rows
    ).toEqual([{ error: 'Conexão indisponível' }]);
  });
  it('uses the confirmed import result and avoids a duplicate row for the linked execution', async () => {
    const row = await claim();
    const run = (
      await db.query<{ id: string }>(
        "insert into collection_sync_runs(account_id,state,finished_at,total_contracts) values($1,'succeeded',now(),12) returning id",
        [account]
      )
    ).rows[0];
    await db.query(
      'update collection_schedule_executions set sync_run_id=$1 where id=$2',
      [run.id, row.schedule_lease]
    );
    expect(
      (
        await db.query(
          'select state,total_contracts,origin from collection_sync_execution_history'
        )
      ).rows
    ).toEqual([
      { state: 'succeeded', total_contracts: 12, origin: 'scheduled' },
    ]);
  });
  it('identifies interrupted attempts and still shows imports from before this history existed', async () => {
    await claim();
    await db.exec(
      "update collection_schedule_executions set lease_until=now()-interval '1 minute'"
    );
    await db.query(
      "insert into collection_sync_runs(account_id,state,finished_at) values($1,'succeeded',now())",
      [account]
    );
    expect(
      (
        await db.query(
          'select state from collection_sync_execution_history order by state'
        )
      ).rows
    ).toEqual([{ state: 'interrupted' }, { state: 'succeeded' }]);
  });
  it('isolates organizations and prevents attendants from reading or editing the history', async () => {
    await claim();
    await db.query(
      "insert into collection_sync_runs(account_id,state) values($1,'succeeded')",
      [other]
    );
    await asUser(admin);
    expect(
      (
        await db.query(
          'select account_id from collection_sync_execution_history'
        )
      ).rows
    ).toEqual([{ account_id: account }]);
    await expect(
      db.query("update collection_schedule_executions set state='succeeded'")
    ).rejects.toMatchObject({ code: '42501' });
    await asUser(agent);
    expect(
      (await db.query('select * from collection_sync_execution_history')).rows
    ).toEqual([]);
  });
  it('rolls back the lease if the attempt cannot be persisted', async () => {
    await db.exec(
      "create function reject_schedule_history() returns trigger language plpgsql as $$begin raise exception 'history unavailable'; end;$$; create trigger reject_history before insert on collection_schedule_executions for each row execute function reject_schedule_history();"
    );
    try {
      await expect(claim()).rejects.toThrow('history unavailable');
      expect(
        (
          await db.query(
            'select schedule_lease from collection_portfolio_settings'
          )
        ).rows
      ).toEqual([{ schedule_lease: null }]);
    } finally {
      await db.exec(
        'drop trigger reject_history on collection_schedule_executions; drop function reject_schedule_history()'
      );
    }
  });
});
