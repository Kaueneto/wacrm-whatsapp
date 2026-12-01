import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
const db = new PGlite();
const account = '00000000-0000-0000-0000-000000000001';
const other = '00000000-0000-0000-0000-000000000002';
const revision = '00000000-0000-0000-0000-000000000003';
const contact = '00000000-0000-0000-0000-000000000004';
const conversation = '00000000-0000-0000-0000-000000000005';
const broadcast = '00000000-0000-0000-0000-000000000006';
const attendance = {
  id: 7,
  categoryCode: '001',
  category: 'Acordo',
  description: 'Histórico UAU',
  createdAt: '2026-11-29T10:00:00Z',
  closedAt: '2026-11-30T10:00:00Z',
  statusCode: 0,
};
const groups = {
  all: [{ key: 'code:001', label: 'Acordo' }],
  open: [],
  closed: [{ key: 'code:001', label: 'Acordo' }],
};
async function save(
  records: unknown,
  attempted = '2026-11-30T10:00:00Z',
  target = account,
  rev = revision
) {
  await db.query('select save_uau_customer_attendances($1,$2,7,$3,$4,$5)', [
    target,
    rev,
    attempted,
    records === null ? null : JSON.stringify(records),
    records === null ? null : JSON.stringify(groups),
  ]);
}
async function timeline(
  source = 'all',
  before: unknown = null,
  beforeId: string | null = null,
  limit = 51,
  contracts = ['1_A_1']
) {
  return (
    await db.query<{
      id: string;
      source: string;
      kind: string;
      detail: Record<string, unknown>;
      created_at: Date;
    }>('select * from collection_customer_timeline($1,$2,7,$3,$4,$5,$6,$7)', [
      account,
      revision,
      contracts,
      source,
      before,
      beforeId,
      limit,
    ])
  ).rows;
}
describe('persistent attendance snapshots and customer timeline SQL', () => {
  beforeAll(async () => {
    await db.exec(`
      create role authenticated; create role anon; create role service_role;
      create table accounts(id uuid primary key);
      create table uau_connections(account_id uuid primary key,revision uuid);
      create table contacts(id uuid primary key,account_id uuid);
      create table contact_uau_links(contact_id uuid primary key,account_id uuid,connection_revision uuid,person_id integer);
      create table collection_contracts(account_id uuid,source_revision text,contract_key text,data jsonb);
      create table collection_contract_events(id uuid default gen_random_uuid(),account_id uuid,source_revision text,contract_key text,kind text,detail jsonb,created_at timestamptz);
      create table collection_sync_runs(id uuid,lease_token uuid,state text,origin text,phase text,last_progress_at timestamptz,total_contracts integer,metrics jsonb,heartbeat_at timestamptz,expires_at timestamptz);
      create table conversations(id uuid primary key,account_id uuid,contact_id uuid);
      create table conversation_service_events(id uuid default gen_random_uuid(),account_id uuid,conversation_id uuid,kind text,agent_name text,created_at timestamptz);
      create table messages(id uuid default gen_random_uuid(),conversation_id uuid,sender_type text,content_text text,content_type text,template_name text,status text,message_id text,created_at timestamptz);
      create table broadcasts(id uuid primary key,account_id uuid,name text,template_name text,campaign_id uuid);
      create table broadcast_recipients(id uuid default gen_random_uuid(),broadcast_id uuid,contact_id uuid,status text,dispatch_state text,whatsapp_message_id text,accepted_at timestamptz,sent_at timestamptz,delivered_at timestamptz,read_at timestamptz,replied_at timestamptz);
      create table contact_notes(id uuid default gen_random_uuid(),contact_id uuid,note_text text,created_at timestamptz);
      insert into accounts values('${account}'),('${other}');
      insert into uau_connections values('${account}','${revision}'),('${other}','${revision}');
      insert into contacts values('${contact}','${account}');
      insert into contact_uau_links values('${contact}','${account}','${revision}',7);
      insert into conversations values('${conversation}','${account}','${contact}');
      insert into collection_contracts values('${account}','${revision}','1_A_1','{"customerId":7,"sale":1,"company":"1","work":"A"}'),
        ('${account}','${revision}','1_A_2','{"customerId":7,"sale":2}'),
        ('${other}','${revision}','1_A_1','{"customerId":7,"sale":1}');
    `);
    await db.exec(
      readFileSync(
        'supabase/migrations/126_customer_attendance_cache_timeline.sql',
        'utf8'
      )
    );
  }, 30000);
  beforeEach(async () => {
    await db.exec(
      'reset role; truncate uau_customer_attendance_cache,collection_contract_events,conversation_service_events,messages,broadcast_recipients,broadcasts,contact_notes'
    );
  });
  afterAll(() => db.close());
  it('retains the last successful history when refresh fails and rejects late results', async () => {
    await save([attendance]);
    await save(null, '2026-11-30T11:00:00Z');
    await save([], '2026-11-30T09:00:00Z');
    const saved = (
      await db.query<{
        attendances: unknown;
        failed: boolean;
        updated_at: unknown;
      }>(
        'select attendances,failed,updated_at from uau_customer_attendance_cache'
      )
    ).rows[0];
    expect(saved.attendances).toEqual([attendance]);
    expect(saved.failed).toBe(true);
    expect(saved.updated_at).not.toBeNull();
    await save([], '2026-11-30T12:00:00Z');
    expect(
      (
        await db.query(
          'select attendances,failed from uau_customer_attendance_cache'
        )
      ).rows
    ).toEqual([{ attendances: [], failed: false }]);
  });
  it('distinguishes an initial lookup failure from a successful empty history', async () => {
    await save(null);
    expect(
      (
        await db.query(
          'select updated_at,failed from uau_customer_attendance_cache'
        )
      ).rows
    ).toEqual([{ updated_at: null, failed: true }]);
  });
  it('isolates equal ERP person IDs between accounts and rejects changed connections', async () => {
    await save([attendance]);
    await save([], '2026-11-30T11:00:00Z', other);
    expect((await timeline('uau')).length).toBe(2);
    await expect(
      save([], undefined, account, '00000000-0000-0000-0000-000000000099')
    ).rejects.toThrow('conexão UAU mudou');
  });
  it('prevents direct browser reads and execution of privileged cache/timeline functions', async () => {
    await db.exec('set role authenticated');
    await expect(
      db.query('select * from uau_customer_attendance_cache')
    ).rejects.toThrow('permission denied');
    await expect(timeline()).rejects.toThrow('permission denied');
    await db.exec('reset role');
  });
  it('merges exact linked-client sources, omits duplicate broadcast mirror messages and respects contract scope', async () => {
    await save([attendance]);
    await db.exec(`
      insert into collection_contract_events(account_id,source_revision,contract_key,kind,detail,created_at) values
        ('${account}','${revision}','1_A_1','stage_changed','{"from":"3-6","to":"7-20"}','2026-11-30T10:00:00Z'),
        ('${account}','${revision}','1_A_2','balance_changed','{}','2026-11-30T10:00:00Z'),
        ('${other}','${revision}','1_A_1','balance_changed','{}','2026-11-30T10:00:00Z');
      insert into conversation_service_events(account_id,conversation_id,kind,agent_name,created_at) values('${account}','${conversation}','assigned','Ana','2026-11-30T10:00:00Z');
      insert into broadcasts values('${broadcast}','${account}','Aviso','aviso',null);
      insert into broadcast_recipients(broadcast_id,contact_id,status,dispatch_state,whatsapp_message_id,accepted_at,delivered_at)
        values('${broadcast}','${contact}','delivered','accepted','wamid.1','2026-11-30T10:00:00Z','2026-11-30T11:00:00Z');
      insert into messages(conversation_id,sender_type,content_text,content_type,status,message_id,created_at) values
        ('${conversation}','agent','Espelho do envio','template','delivered','wamid.1','2026-11-30T10:00:00Z'),
        ('${conversation}','customer','Resposta','text','read','wamid.2','2026-11-30T12:00:00Z');
      insert into contact_notes(contact_id,note_text,created_at) values('${contact}','Retornar amanhã','2026-11-30T10:00:00Z');
    `);
    const rows = await timeline();
    expect(rows).toHaveLength(8);
    expect(rows.filter((event) => event.source === 'message')).toHaveLength(1);
    expect(rows.filter((event) => event.source === 'collection')).toHaveLength(
      1
    );
    expect(new Set(rows.map((event) => event.source)).size).toBe(6);
    expect((await timeline('broadcast')).map((event) => event.kind)).toEqual([
      'broadcast_delivered',
      'broadcast_accepted',
    ]);
    // No duplicated or lost events across ties and source-specific IDs.
    const result = [];
    let before: Date | null = null,
      beforeId: string | null = null;
    for (let page = 0; page < 10; page++) {
      const next = await timeline('all', before, beforeId, 2);
      if (!next.length) break;
      result.push(...next);
      before = next.at(-1)!.created_at;
      beforeId = next.at(-1)!.id;
    }
    expect(result.map((event) => event.id)).toEqual(
      rows.map((event) => event.id)
    );
  });
  it('never attributes messages without a confirmed UAU link', async () => {
    await db.exec(`insert into messages(conversation_id,sender_type,content_text,created_at) values('${conversation}','customer','Not linked','2026-11-30T10:00:00Z');
      update contact_uau_links set person_id=99 where contact_id='${contact}';`);
    expect(await timeline('message')).toEqual([]);
    await db.exec(
      `update contact_uau_links set person_id=7 where contact_id='${contact}'`
    );
  });
});
