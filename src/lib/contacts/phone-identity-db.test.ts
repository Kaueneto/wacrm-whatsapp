import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { contactPhoneKey } from '@/lib/whatsapp/phone-utils';

const db = new PGlite();
const id = (n: number) =>
  `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const migration = readFileSync(
  'supabase/migrations/118_contact_phone_identity.sql',
  'utf8'
);
beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table contacts(id uuid primary key, account_id uuid, phone text, name text,
      email text, company text, avatar_url text, wa_user_id text, wa_parent_user_id text,
      wa_username text, unique(id,account_id));
    create table conversations(id uuid primary key, contact_id uuid references contacts,
      account_id uuid, status text, unread_count int, last_message_text text,
      first_inbound_at timestamptz, last_inbound_at timestamptz, last_reply_at timestamptz,
      last_message_at timestamptz, unique(account_id,contact_id));
    create table messages(id uuid primary key, conversation_id uuid references conversations,
      message_id text, content_text text, unique(conversation_id,message_id));
    create table broadcast_recipients(id uuid primary key, contact_id uuid references contacts);
    create table flow_runs(id uuid primary key, contact_id uuid references contacts,
      conversation_id uuid references conversations);
    create table contact_notes(id uuid primary key, contact_id uuid references contacts, body text);
    create table contact_uau_links(contact_id uuid primary key, account_id uuid,
      foreign key(contact_id,account_id) references contacts(id,account_id));
  `);
  await db.exec(migration);
}, 30000);
beforeEach(async () => {
  await db.exec(`drop index if exists idx_contacts_account_phone_identity;
    truncate contact_identity_merge_audit, contacts, conversations, messages,
      broadcast_recipients, flow_runs, contact_notes, contact_uau_links cascade`);
});
afterAll(() => db.close());
async function pair() {
  await db.query(
    `insert into contacts(id,account_id,phone,name,wa_user_id) values
    ($1,$3,'556298765432','Nome do WhatsApp','BR.stable'),
    ($2,$3,'+5562998765432','Nome da planilha',null)`,
    [id(1), id(2), id(3)]
  );
  await db.query(
    `insert into conversations(id,contact_id,account_id,status,unread_count,last_message_at,last_message_text)
    values($1,$3,$5,'pending',1,'2026-11-28','Resposta'),($2,$4,$5,'open',2,'2026-11-29','Template')`,
    [id(4), id(5), id(1), id(2), id(3)]
  );
}
it('uses the same key as JavaScript and blocks racing alias inserts per tenant', async () => {
  await db.exec(migration);
  for (const phone of [
    '+5562998765432',
    '556298765432',
    '556232154321',
    '5562932154321',
    '5491198765432',
    '',
  ]) {
    const result = await db.query<{ key: string }>(
      'select contact_phone_identity($1) key',
      [phone]
    );
    expect(result.rows[0].key).toBe(contactPhoneKey(phone));
  }
  await db.query('insert into contacts(id,account_id,phone) values($1,$2,$3)', [
    id(1),
    id(3),
    '5562998765432',
  ]);
  await expect(
    db.query('insert into contacts(id,account_id,phone) values($1,$2,$3)', [
      id(2),
      id(3),
      '556298765432',
    ])
  ).rejects.toMatchObject({ code: '23505' });
  await db.query('insert into contacts(id,account_id,phone) values($1,$2,$3)', [
    id(2),
    id(9),
    '556298765432',
  ]);
});
it('moves history and every FK while retaining names, state, dates and an audit', async () => {
  await pair();
  await db.query(
    `insert into messages values($1,$3,'wamid.original','Original'),($2,$4,'wamid.template','Template')`,
    [id(6), id(7), id(4), id(5)]
  );
  await db.query('insert into broadcast_recipients values($1,$2)', [
    id(8),
    id(2),
  ]);
  await db.query('insert into flow_runs values($1,$2,$3)', [
    id(9),
    id(2),
    id(5),
  ]);
  await db.query("insert into contact_notes values($1,$2,'Área comercial')", [
    id(10),
    id(2),
  ]);
  await db.query('insert into contact_uau_links values($1,$2)', [id(2), id(3)]);
  await db.query('select merge_contact_phone_alias($1,$2)', [id(1), id(2)]);
  expect((await db.query('select id from contacts')).rows).toEqual([
    { id: id(1) },
  ]);
  expect((await db.query('select conversation_id from messages')).rows).toEqual(
    [{ conversation_id: id(4) }, { conversation_id: id(4) }]
  );
  expect(
    (await db.query('select contact_id,conversation_id from flow_runs')).rows[0]
  ).toEqual({ contact_id: id(1), conversation_id: id(4) });
  expect(
    (await db.query('select contact_id from contact_uau_links')).rows[0]
  ).toEqual({ contact_id: id(1) });
  expect(
    (
      await db.query(
        'select status,unread_count,last_message_text from conversations'
      )
    ).rows[0]
  ).toEqual({
    status: 'pending',
    unread_count: 3,
    last_message_text: 'Template',
  });
  const audit = (
    await db.query<{ snapshot: { removed: { name: string } } }>(
      'select snapshot from contact_identity_merge_audit'
    )
  ).rows[0];
  expect(audit.snapshot.removed.name).toBe('Nome da planilha');
  await db.exec(migration);
});
it('aborts the whole repair on a duplicate message instead of deleting history', async () => {
  await pair();
  await db.query(
    `insert into messages values($1,$3,'wamid.same','First'),($2,$4,'wamid.same','Second')`,
    [id(6), id(7), id(4), id(5)]
  );
  await expect(
    db.query('select merge_contact_phone_alias($1,$2)', [id(1), id(2)])
  ).rejects.toMatchObject({ code: '23505' });
  expect((await db.query('select * from messages')).rows).toHaveLength(2);
  expect((await db.query('select * from contacts')).rows).toHaveLength(2);
  expect(
    (await db.query('select * from contact_identity_merge_audit')).rows
  ).toHaveLength(0);
});
it('refuses different tenants or conflicting Meta identities', async () => {
  await pair();
  await db.query("update contacts set wa_user_id='BR.other' where id=$1", [
    id(2),
  ]);
  await expect(
    db.query('select merge_contact_phone_alias($1,$2)', [id(1), id(2)])
  ).rejects.toThrow('compatible identity');
  await db.query(
    'update contacts set wa_user_id=null,account_id=$1 where id=$2',
    [id(99), id(2)]
  );
  await expect(
    db.query('select merge_contact_phone_alias($1,$2)', [id(1), id(2)])
  ).rejects.toThrow('compatible identity');
});
