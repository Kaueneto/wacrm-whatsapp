import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
const db = new PGlite();
beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table accounts(id uuid primary key);
    create table flow_runs(id uuid primary key, account_id uuid);
    create table flow_nodes(node_type text constraint flow_nodes_node_type_check check(node_type in ('http_fetch')));
    insert into flow_nodes values ('http_fetch');`);
  await db.exec(readFileSync('supabase/migrations/111_flow_email.sql', 'utf8'));
});
afterAll(() => db.close());
it('preserves legacy HTTP nodes and accepts the new node types', async () => {
  await db.exec(
    "insert into flow_nodes values ('collect_file'),('send_email')"
  );
  expect(
    (await db.query('select count(*)::int as count from flow_nodes')).rows
  ).toEqual([{ count: 3 }]);
});
it('keeps credentials and delivery writes inaccessible to browser roles', async () => {
  expect(
    (
      await db.query(
        "select has_table_privilege('authenticated','email_connections','SELECT') as can_read, has_table_privilege('authenticated','flow_email_deliveries','INSERT') as can_send, has_table_privilege('service_role','email_connections','SELECT') as server_read"
      )
    ).rows
  ).toEqual([{ can_read: false, can_send: false, server_read: true }]);
});
it('prevents two attempts for the same node and run', async () => {
  await db.exec(
    "insert into accounts values ('00000000-0000-0000-0000-000000000001'); insert into flow_runs values ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001'); insert into flow_email_deliveries(account_id,flow_run_id,node_key,state) values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','email','processing');"
  );
  await expect(
    db.exec(
      "insert into flow_email_deliveries(account_id,flow_run_id,node_key,state) values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','email','processing')"
    )
  ).rejects.toThrow('duplicate');
});
