import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

const db = new PGlite();
const id = (n: number) =>
  `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table contacts(id uuid primary key, account_id uuid);
    create table broadcasts(id uuid primary key, account_id uuid, user_id uuid);
    create table broadcast_jobs(broadcast_id uuid primary key, account_id uuid, template_snapshot jsonb, header_media_url text);
    create table broadcast_recipients(id uuid primary key, broadcast_id uuid, contact_id uuid,
      whatsapp_message_id text, dispatch_state text, status text, accepted_at timestamptz,
      sent_at timestamptz, read_at timestamptz, template_params jsonb);
    create table conversations(id uuid primary key default gen_random_uuid(), account_id uuid,
      user_id uuid, contact_id uuid, status text default 'open', unread_count int default 0,
      last_inbound_at timestamptz, last_message_at timestamptz, last_message_text text,
      unique(account_id,contact_id));
    create table messages(id uuid primary key default gen_random_uuid(), conversation_id uuid,
      sender_type text, sender_id uuid, content_type text, content_text text, media_url text,
      template_name text, message_id text, status text, created_at timestamptz,
      template_cost_context jsonb, unique(conversation_id,message_id));
  `);
  await db.exec(
    readFileSync('supabase/migrations/117_broadcast_inbox_history.sql', 'utf8')
  );
}, 30000);
beforeEach(async () => {
  await db.exec(
    'truncate contacts,broadcasts,broadcast_jobs,broadcast_recipients,conversations,messages'
  );
  await db.query('insert into contacts values($1,$2)', [id(1), id(2)]);
  await db.query('insert into broadcasts values($1,$2,$3)', [
    id(3),
    id(2),
    id(4),
  ]);
  await db.query('insert into broadcast_jobs values($1,$2,$3,null)', [
    id(3),
    id(2),
    JSON.stringify({ name: 'teste', body_text: 'Olá {{1}}, data {{2}}.' }),
  ]);
  await db.query(
    `insert into broadcast_recipients(id,broadcast_id,contact_id,dispatch_state,status,template_params)
    values($1,$2,$3,'queued','pending','["Ana","29/11/2026"]')`,
    [id(5), id(3), id(1)]
  );
});
afterAll(async () => {
  await db.close();
});
async function accept() {
  await db.exec(
    "update broadcast_recipients set dispatch_state='accepted',whatsapp_message_id='wamid.test',accepted_at='2026-11-29T20:00:00Z'"
  );
}
it('records the accepted snapshot without another send and mirrors delivery exactly once', async () => {
  await accept();
  await db.exec("update broadcast_recipients set status='delivered'");
  await db.query('select sync_broadcast_inbox_message($1)', [id(5)]);
  const { rows } = await db.query('select * from messages');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    content_text: 'Olá Ana, data 29/11/2026.',
    status: 'delivered',
    message_id: 'wamid.test',
    template_cost_context: null,
  });
  await db.exec("update broadcast_recipients set status='sent'");
  expect(
    (await db.query<{ status: string }>('select status from messages')).rows[0]
      .status
  ).toBe('delivered');
  const c = (await db.query('select * from conversations')).rows[0];
  expect(c).toMatchObject({ unread_count: 0, last_inbound_at: null });
});
it('preserves closed support and a newer inbound preview while recovering historical delivery', async () => {
  await db.query(
    `insert into conversations(account_id,user_id,contact_id,status,unread_count,last_inbound_at,last_message_at,last_message_text)
    values($1,$2,$3,'closed',2,'2026-11-29T21:00:00Z','2026-11-29T21:00:00Z','Nova mensagem')`,
    [id(2), id(4), id(1)]
  );
  await accept();
  expect((await db.query('select * from conversations')).rows[0]).toMatchObject(
    { status: 'closed', unread_count: 2, last_message_text: 'Nova mensagem' }
  );
  expect((await db.query('select * from messages')).rows).toHaveLength(1);
});

it('renders named template parameters in the same sorted order as sending', async () => {
  await db.query('update broadcast_jobs set template_snapshot=$1', [
    JSON.stringify({
      name: 'named',
      body_text: 'Data {{data}}, olá {{nome}} — {{nome}}.',
    }),
  ]);
  await db.exec(
    `update broadcast_recipients set template_params='["29/11/2026","Ana"]'`
  );
  await accept();
  const { rows } = await db.query<{ content_text: string }>(
    'select content_text from messages'
  );
  expect(rows[0].content_text).toBe('Data 29/11/2026, olá Ana — Ana.');
});
it('does not create a conversation for unsent or uncertain recipients or cross-account contacts', async () => {
  await db.exec("update broadcast_recipients set dispatch_state='unknown'");
  expect((await db.query('select * from conversations')).rows).toHaveLength(0);
  await db.query('update contacts set account_id=$1', [id(9)]);
  await accept();
  expect((await db.query('select * from messages')).rows).toHaveLength(0);
});
