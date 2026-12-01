import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, expect, it } from 'vitest';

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
    create table profiles(user_id uuid,account_id uuid,full_name text);
    create table teams(id uuid,account_id uuid,name text);
    create table conversations(id uuid primary key,account_id uuid references accounts(id),status text default 'open',
      assigned_agent_id uuid,team_id uuid,first_inbound_at timestamptz,last_inbound_at timestamptz,last_message_at timestamptz);
    create table messages(id uuid);
    create table conversation_assignment_events(id uuid,conversation_id uuid,actor_user_id uuid,agent_id uuid,old_agent_id uuid,team_id uuid,old_team_id uuid,created_at timestamptz);
    alter table conversations enable row level security;
    create policy scope on conversations for all to authenticated using(account_id=current_setting('test.account')::uuid
      and (assigned_agent_id=auth.uid() or assigned_agent_id is null or auth.uid()='${id(3)}')) with check(account_id=current_setting('test.account')::uuid);
    grant select,update on conversations to authenticated;
    insert into accounts values('${id(10)}'),('${id(11)}');
    insert into profiles values('${id(1)}','${id(10)}','Kauê'),('${id(2)}','${id(10)}','Rodrigo'),('${id(3)}','${id(10)}','Gestor'),('${id(9)}','${id(11)}','Outra conta');
    insert into teams values('${id(101)}','${id(10)}','Cobrança'),('${id(102)}','${id(10)}','Comercial');
    insert into conversations values('${id(201)}','${id(10)}','open','${id(1)}','${id(101)}',now(),now(),now());
    insert into conversation_assignment_events values('${id(301)}','${id(201)}','${id(1)}','${id(1)}',null,'${id(101)}',null,now()-interval '1 day');
  `);
  await db.exec(
    readFileSync(
      'supabase/migrations/124_conversation_service_history.sql',
      'utf8'
    )
  );
}, 30000);
afterAll(() => db.close());
async function actor(user: number | null) {
  await db.exec('reset role');
  await db.query(
    "select set_config('test.user',$1,false),set_config('test.account',$2,false)",
    [user ? id(user) : '', id(10)]
  );
  if (user) await db.exec('set role authenticated');
}
async function events(conversation = 201) {
  return (
    await db.query<{
      kind: string;
      actor_user_id: string | null;
      actor_name: string | null;
      agent_name: string | null;
      old_agent_name: string | null;
      status: string;
      created_at: string;
    }>(
      'select * from conversation_service_events where conversation_id=$1 order by sequence',
      [id(conversation)]
    )
  ).rows;
}
it('preserves real routing history without inventing past closure authors or states', async () => {
  await actor(1);
  expect(await events()).toMatchObject([
    {
      kind: 'claimed',
      actor_user_id: id(1),
      actor_name: 'Kauê',
      agent_name: 'Kauê',
      status: 'unknown',
    },
  ]);
  expect(
    Date.now() - Date.parse((await events())[0].created_at)
  ).toBeGreaterThan(23 * 60 * 60 * 1000);
});
it('records first contact, self-claim, pending and resume once, without creating WhatsApp messages', async () => {
  await actor(null);
  await db.query(
    'insert into conversations(id,account_id,team_id) values($1,$2,$3)',
    [id(202), id(10), id(101)]
  );
  expect(await events(202)).toHaveLength(0);
  await db.query(
    'update conversations set first_inbound_at=now(),last_inbound_at=now(),last_message_at=now() where id=$1',
    [id(202)]
  );
  await actor(1);
  await db.query(
    "update conversations set assigned_agent_id=$1,status='open' where id=$2",
    [id(1), id(202)]
  );
  await db.query("update conversations set status='pending' where id=$1", [
    id(202),
  ]);
  await db.query("update conversations set status='pending' where id=$1", [
    id(202),
  ]);
  await db.query("update conversations set status='open' where id=$1", [
    id(202),
  ]);
  expect((await events(202)).map((e) => e.kind)).toEqual([
    'opened',
    'claimed',
    'pending',
    'resumed',
  ]);
  expect((await events(202))[1]).toMatchObject({
    actor_user_id: id(1),
    actor_name: 'Kauê',
    agent_name: 'Kauê',
  });
  await actor(null);
  expect((await db.query('select * from messages')).rows).toEqual([]);
});
it('records the actual closer rather than assuming the current assignee closed it', async () => {
  await actor(3);
  await db.query('update conversations set assigned_agent_id=$1 where id=$2', [
    id(2),
    id(201),
  ]);
  await db.query("update conversations set status='closed' where id=$1", [
    id(201),
  ]);
  expect((await events()).at(-2)).toMatchObject({
    kind: 'transferred',
    actor_name: 'Gestor',
    old_agent_name: 'Kauê',
    agent_name: 'Rodrigo',
  });
  expect((await events()).at(-1)).toMatchObject({
    kind: 'closed',
    actor_user_id: id(3),
    actor_name: 'Gestor',
    agent_name: 'Rodrigo',
  });
  await actor(null);
  await db.query("update profiles set full_name='Novo nome' where user_id=$1", [
    id(3),
  ]);
  expect((await events()).at(-1)?.actor_name).toBe('Gestor');
});
it('records responsibility assigned at conversation creation without inventing a customer contact',async()=>{
  await actor(null);
  await db.query('insert into conversations(id,account_id,team_id,assigned_agent_id) values($1,$2,$3,$4)',[id(204),id(10),id(101),id(1)]);
  expect(await events(204)).toMatchObject([{kind:'assigned',actor_user_id:null,agent_name:'Kauê'}]);
});
it('retains every closure through reopening and distinguishes automatic actions', async () => {
  await actor(null);
  const before = (
    await db.query(
      'select last_inbound_at,last_message_at from conversations where id=$1',
      [id(201)]
    )
  ).rows[0];
  await db.query(
    "update conversations set status='open',assigned_agent_id=null where id=$1",
    [id(201)]
  );
  expect((await events()).at(-1)).toMatchObject({
    kind: 'reopened',
    actor_user_id: null,
  });
  expect((await events()).filter((e) => e.kind === 'unassigned')).toHaveLength(
    0
  );
  await db.query("update conversations set status='closed' where id=$1", [
    id(201),
  ]);
  expect((await events()).filter((e) => e.kind === 'closed')).toHaveLength(2);
  expect((await events()).at(-1)).toMatchObject({
    kind: 'closed',
    actor_user_id: null,
    actor_name: null,
  });
  expect(
    (
      await db.query(
        'select last_inbound_at,last_message_at from conversations where id=$1',
        [id(201)]
      )
    ).rows[0]
  ).toEqual(before);
});
it('rolls back the audit together with the operation and ignores unrelated updates', async () => {
  await actor(null);
  const count = (await events()).length;
  await db.exec('begin');
  await db.query("update conversations set status='open' where id=$1", [
    id(201),
  ]);
  expect(await events()).toHaveLength(count + 1);
  await db.exec('rollback');
  expect(await events()).toHaveLength(count);
  await db.query('update conversations set last_inbound_at=now() where id=$1', [
    id(201),
  ]);
  expect(await events()).toHaveLength(count);
});
it('keeps read access within conversation RLS and rejects client attempts to forge or delete events', async () => {
  await actor(2);
  expect(await events(202)).toEqual([]); // Assigned to Kauê, not Rodrigo.
  await expect(
    db.query(
      "insert into conversation_service_events(account_id,conversation_id,kind,status) values($1,$2,'closed','closed')",
      [id(10), id(202)]
    )
  ).rejects.toMatchObject({ code: '42501' });
  await expect(
    db.query("update conversation_service_events set actor_name='forged'")
  ).rejects.toMatchObject({ code: '42501' });
  await expect(
    db.query('delete from conversation_service_events')
  ).rejects.toMatchObject({ code: '42501' });
  await actor(null);
  await db.query(
    "insert into conversations(id,account_id,status,first_inbound_at) values($1,$2,'open',now())",
    [id(203), id(11)]
  );
  await actor(3);
  expect(await events(203)).toEqual([]);
  await db.exec('reset role;set role anon');
  await expect(
    db.query('select * from conversation_service_events')
  ).rejects.toMatchObject({ code: '42501' });
});
