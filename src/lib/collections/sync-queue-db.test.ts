import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const db = new PGlite();
const account = '00000000-0000-0000-0000-000000000001';
const other = '00000000-0000-0000-0000-000000000002';
const admin = '00000000-0000-0000-0000-000000000011';
const revision = '00000000-0000-0000-0000-000000000099';
interface Job {
  id: string;
  lease_token: string;
  attempts: number;
  state: string;
  prepared_contracts: number;
  attempt_log: { state: string; error: string | null; prepared: number }[];
}
async function queue(target = account) {
  const settings = (
    await db.query<{ updated_at: string }>(
      'select updated_at::text from collection_portfolio_settings where account_id=$1',
      [target]
    )
  ).rows[0];
  return (
    await db.query<Job>('select * from queue_collection_sync($1,$2,$3,$4)', [
      target,
      revision,
      settings.updated_at,
      admin,
    ])
  ).rows[0];
}
async function claim() {
  return (await db.query<Job>('select * from claim_collection_sync()')).rows[0];
}
async function total(job: Job, count: number) {
  await db.query(
    "select progress_collection_sync($1,$2,'reconciling',$3,'{}')",
    [job.id, job.lease_token, count]
  );
}
function record(n: number, day = '2026-11-30') {
  return {
    contract_key: `1_PSG01_${n}`,
    data: {
      key: `1_PSG01_${n}`,
      referenceDate: day,
      overdueCents: 49900,
      openCents: 99800,
      state: 'overdue',
    },
    events: [{ key: 'first', kind: 'first_seen', detail: {} }],
  };
}
async function stage(job: Job, records = [record(1)]) {
  return db.query('select stage_collection_sync($1,$2,$3)', [
    job.id,
    job.lease_token,
    JSON.stringify(records),
  ]);
}
async function apply(job: Job, count = 1) {
  return db.query('select apply_collection_sync($1,$2,$3)', [
    job.id,
    job.lease_token,
    count,
  ]);
}
async function expire(job: Job) {
  await db.query(
    "update collection_sync_runs set expires_at=now()-interval '1 second' where id=$1",
    [job.id]
  );
}

describe('manual imports on the durable worker queue', () => {
  beforeAll(async () => {
    await db.exec(`create role authenticated;create role anon;create role service_role bypassrls;
      create schema auth;create table accounts(id uuid primary key);create table auth.users(id uuid primary key);
      create table profiles(user_id uuid,account_id uuid,role text);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function is_account_member(target uuid,minimum text) returns boolean language sql stable security definer as $$select exists(select 1 from profiles where user_id=auth.uid() and account_id=target and role='admin')$$;
      grant usage on schema public,auth to authenticated,service_role;
      insert into accounts values('${account}'),('${other}');insert into auth.users values('${admin}');insert into profiles values('${admin}','${account}','admin');
      create table uau_connections(account_id uuid primary key,revision uuid);
      insert into uau_connections values('${account}','${revision}'),('${other}','${revision}');`);
    for (const file of [
      '106_collection_portfolio_setup',
      '108_collection_portfolio_sync',
      '110_collection_sync_schedule',
      '116_collection_schedule_history',
      '122_collection_manual_queue',
    ])
      await db.exec(readFileSync(`supabase/migrations/${file}.sql`, 'utf8'));
    await db.query(
      "insert into collection_portfolio_settings(account_id,setup,updated_by) values($1,'{}',$3),($2,'{}',$3)",
      [account, other, admin]
    );
  }, 30000);
  beforeEach(async () => {
    await db.exec(
      'reset role;truncate collection_sync_records,collection_daily_positions,collection_contract_events,collection_contracts,collection_sync_runs cascade'
    );
    await db.query('update uau_connections set revision=$1', [revision]);
    await db.exec(
      "update collection_portfolio_settings set setup='{}',schedule_next_at=null,schedule_lease=null,schedule_lease_until=null"
    );
  });
  afterAll(() => db.close());
  it('persists a queued request before any ERP work and deduplicates repeated clicks', async () => {
    const first = await queue();
    expect(first.state).toBe('queued');
    expect((await queue()).id).toBe(first.id);
    expect(
      (
        await db.query(
          'select origin,state from collection_sync_execution_history'
        )
      ).rows
    ).toEqual([{ origin: 'manual', state: 'queued' }]);
    expect(
      (await db.query('select count(*)::int as n from collection_sync_runs'))
        .rows[0]
    ).toEqual({ n: 1 });
  });
  it('reserves work once and excludes queued work from the scheduled claimant', async () => {
    await queue();
    await db.exec(
      `update collection_portfolio_settings set setup='{"schedule":{"enabled":true}}',schedule_next_at=now()-interval '1 minute' where account_id='${account}'`
    );
    expect(
      (await db.query('select * from claim_collection_schedule()')).rows
    ).toEqual([]);
    expect((await claim()).attempts).toBe(1);
    expect(await claim()).toBeUndefined();
  });
  it('keeps organizations independent while allowing different workers to reserve different accounts', async () => {
    const a = await queue(),
      b = await queue(other);
    const first = await claim(),
      second = await claim();
    expect(new Set([first.id, second.id])).toEqual(new Set([a.id, b.id]));
  });
  it('restarts an expired attempt cleanly and rejects every write from its old token', async () => {
    await queue();
    const old = await claim();
    await total(old, 2);
    await stage(old);
    await expire(old);
    const next = await claim();
    expect(next.id).toBe(old.id);
    expect(next.lease_token).not.toBe(old.lease_token);
    expect(next.attempts).toBe(2);
    expect(next.prepared_contracts).toBe(0);
    expect(next.attempt_log[0]).toMatchObject({
      state: 'interrupted',
      prepared: 1,
    });
    expect(
      (await db.query('select * from collection_sync_records')).rows
    ).toEqual([]);
    await expect(stage(old)).rejects.toThrow('validade');
    await expect(apply(old)).rejects.toThrow();
    await expect(
      db.query('select progress_collection_sync($1,$2)', [
        old.id,
        old.lease_token,
      ])
    ).rejects.toThrow('validade');
    await db.query("select fail_collection_sync($1,$2,'old worker',true)", [
      old.id,
      old.lease_token,
    ]);
    expect(
      (
        await db.query('select state from collection_sync_runs where id=$1', [
          next.id,
        ])
      ).rows[0]
    ).toEqual({ state: 'running' });
    await total(next, 1);
    await stage(next, [record(1, '2026-12-01')]);
    await apply(next);
    expect(
      (
        await db.query(
          "select data->>'referenceDate' as day from collection_contracts"
        )
      ).rows
    ).toEqual([{ day: '2026-12-01' }]);
  });
  it('bounds automatic recovery at three attempts and retains all interruptions', async () => {
    await queue();
    let job = await claim();
    for (let i = 0; i < 2; i++) {
      await expire(job);
      job = await claim();
    }
    await expire(job);
    expect(await claim()).toBeUndefined();
    const result = (await db.query<Job>('select * from collection_sync_runs'))
      .rows[0];
    expect(result.state).toBe('failed');
    expect(result.attempts).toBe(3);
    expect(result.attempt_log.map((a) => a.state)).toEqual([
      'interrupted',
      'interrupted',
      'interrupted',
    ]);
  });
  it('retains a failed attempt after a later retry succeeds', async () => {
    await queue();
    const first = await claim();
    await total(first, 1);
    await db.query(
      "select fail_collection_sync($1,$2,'UAU temporariamente indisponível',true)",
      [first.id, first.lease_token]
    );
    expect(await claim()).toBeUndefined();
    await db.exec(
      "update collection_sync_runs set available_at=now()-interval '1 second'"
    );
    const next = await claim();
    await total(next, 1);
    await stage(next);
    await apply(next);
    const history = (
      await db.query<{ attempt_log: Job['attempt_log'] }>(
        'select attempt_log from collection_sync_execution_history'
      )
    ).rows[0];
    expect(history.attempt_log.map((a) => a.state)).toEqual([
      'failed',
      'succeeded',
    ]);
    expect(history.attempt_log[0].error).toContain('UAU');
  });
  it('cannot publish a partial count even if the caller supplies the partial number', async () => {
    await queue();
    const job = await claim();
    await total(job, 815);
    await stage(job);
    await expect(apply(job, 1)).rejects.toThrow('incompleto');
    expect((await db.query('select * from collection_contracts')).rows).toEqual(
      []
    );
    expect(
      (await db.query('select * from collection_contract_events')).rows
    ).toEqual([]);
  });
  it('publishes 815 prepared contracts atomically without duplicating events', async () => {
    await queue();
    const job = await claim();
    await total(job, 815);
    for (let start = 0; start < 815; start += 25)
      await stage(
        job,
        Array.from({ length: Math.min(25, 815 - start) }, (_, i) =>
          record(start + i + 1)
        )
      );
    expect((await db.query('select * from collection_contracts')).rows).toEqual(
      []
    );
    await apply(job, 815);
    await apply(job, 815);
    expect(
      (await db.query('select count(*)::int as n from collection_contracts'))
        .rows[0]
    ).toEqual({ n: 815 });
    expect(
      (
        await db.query(
          'select count(*)::int as n from collection_contract_events'
        )
      ).rows[0]
    ).toEqual({ n: 815 });
    expect(
      (
        await db.query(
          'select phase,prepared_contracts from collection_sync_runs'
        )
      ).rows[0]
    ).toEqual({ phase: 'completed', prepared_contracts: 815 });
  });
  it('preserves the live portfolio when settings change before applying', async () => {
    await queue();
    const job = await claim();
    await total(job, 1);
    await stage(job);
    await db.exec(
      "update collection_portfolio_settings set updated_at=now()+interval '1 second'"
    );
    await expect(apply(job)).rejects.toThrow('Configuração alterada');
    expect((await db.query('select * from collection_contracts')).rows).toEqual(
      []
    );
  });
  it('rejects enqueueing against a stale connection revision', async () => {
    await db.query('update uau_connections set revision=$1', [other]);
    await expect(queue()).rejects.toThrow('Conexão alterada');
  });
  it('prevents browser users from enqueueing, claiming, staging or renewing directly and isolates history', async () => {
    await queue();
    await queue(other);
    const job = await claim();
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      admin,
    ]);
    await db.exec('set role authenticated');
    expect(
      (
        await db.query(
          'select account_id from collection_sync_execution_history'
        )
      ).rows
    ).toEqual([{ account_id: account }]);
    await expect(
      db.query('select * from claim_collection_sync()')
    ).rejects.toMatchObject({ code: '42501' });
    await expect(stage(job)).rejects.toMatchObject({ code: '42501' });
    await expect(
      db.query('select progress_collection_sync($1,$2)', [
        job.id,
        job.lease_token,
      ])
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      db.query('select queue_collection_sync($1,$2,now(),$3)', [
        account,
        revision,
        admin,
      ])
    ).rejects.toMatchObject({ code: '42501' });
  });
});
