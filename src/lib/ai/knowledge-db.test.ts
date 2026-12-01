import { PGlite } from '@electric-sql/pglite';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { retrieveKnowledge } from './knowledge';

const db = new PGlite();
const account = '00000000-0000-0000-0000-000000000001';
const foreignAccount = '00000000-0000-0000-0000-000000000002';

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE ai_knowledge_chunks (
      id uuid, account_id uuid, content text,
      fts tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED
    );
    ALTER TABLE ai_knowledge_chunks ENABLE ROW LEVEL SECURITY;
    CREATE POLICY own_account ON ai_knowledge_chunks FOR SELECT
      USING (account_id = current_setting('test.account')::uuid);
    GRANT SELECT ON ai_knowledge_chunks TO authenticated;
    INSERT INTO ai_knowledge_chunks(id, account_id, content) VALUES
      ('00000000-0000-0000-0000-000000000010', '${account}',
       'Sobre a empresa: a Horizonte Serviços oferece climatização em Campinas.'),
      ('00000000-0000-0000-0000-000000000020', '${foreignAccount}',
       'Sobre a empresa: informação confidencial de outra conta.');
  `);
  const searchMigration = readFileSync(
    'supabase/migrations/053_ai_reply_integrity.sql',
    'utf8'
  );
  await db.exec(
    searchMigration.slice(
      searchMigration.indexOf(
        'CREATE OR REPLACE FUNCTION public.match_ai_knowledge_fts'
      )
    )
  );
  const revoke = readFileSync(
    'supabase/migrations/067_support_automatic_routing.sql',
    'utf8'
  ).match(
    /REVOKE EXECUTE ON FUNCTION public\.match_ai_knowledge_fts[^;]+;/
  )![0];
  await db.exec(revoke);
  await db.query("SELECT set_config('test.account', $1, false)", [account]);
  await db.exec('SET ROLE authenticated');
});

afterAll(() => db.close());

it('reproduces the revoked RPC privilege from migration 067', async () => {
  await expect(
    db.query('SELECT * FROM match_ai_knowledge_fts($1, $2, 5)', [
      account,
      'sobre a empresa',
    ])
  ).rejects.toMatchObject({ code: '42501' });
});

it('retrieves the company through the fallback while PostgreSQL enforces account isolation', async () => {
  // Exercise the real retrieval function against PostgreSQL, adapting only the
  // Supabase query-builder transport. No mocked search results or model calls.
  const client = {
    rpc: async (
      _name: string,
      args: { p_account_id: string; p_query: string; p_match_count: number }
    ) => {
      try {
        const result = await db.query(
          'SELECT * FROM match_ai_knowledge_fts($1, $2, $3)',
          [args.p_account_id, args.p_query, args.p_match_count]
        );
        return { data: result.rows, error: null };
      } catch (error) {
        return { data: null, error };
      }
    },
    from: () => ({
      select: (_columns: string, options?: { head: boolean }) => ({
        eq: (_column: string, selectedAccount: string) =>
          options?.head
            ? db
                .query<{ count: number }>(
                  'SELECT count(*)::integer AS count FROM ai_knowledge_chunks WHERE account_id=$1',
                  [selectedAccount]
                )
                .then((result) => ({
                  count: result.rows[0].count,
                  error: null,
                }))
            : {
                textSearch: (_column: string, query: string) => ({
                  limit: (limit: number) =>
                    db
                      .query(
                        "SELECT id, content FROM ai_knowledge_chunks WHERE account_id=$1 AND fts @@ to_tsquery('simple', $2) LIMIT $3",
                        [selectedAccount, query, limit]
                      )
                      .then((result) => ({ data: result.rows, error: null })),
                }),
              },
      }),
    }),
  } as unknown as SupabaseClient;

  expect(
    await retrieveKnowledge(
      client,
      account,
      { embeddingsApiKey: null },
      'sobre a empresa'
    )
  ).toEqual([
    'Sobre a empresa: a Horizonte Serviços oferece climatização em Campinas.',
  ]);
  expect(
    await retrieveKnowledge(
      client,
      foreignAccount,
      { embeddingsApiKey: null },
      'sobre a empresa'
    )
  ).toEqual([]);
  // Even explicitly requesting a foreign account cannot escape RLS.
  expect(
    (
      await db.query(
        'SELECT content FROM ai_knowledge_chunks WHERE account_id=$1',
        [foreignAccount]
      )
    ).rows
  ).toEqual([]);
});
