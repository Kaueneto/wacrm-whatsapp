import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, expect, it } from 'vitest';
import type { TeamPerformance } from './team-performance';

const db = new PGlite();
const id = (n: number) =>
  `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
    grant usage on schema auth to authenticated;
    create table profiles(user_id uuid primary key,account_id uuid,account_role text,full_name text,avatar_url text);
    create table departments(id uuid primary key,account_id uuid,name text);
    create table teams(id uuid primary key,account_id uuid,department_id uuid,name text);
    create table team_members(team_id uuid,user_id uuid,account_id uuid);
    create table conversations(id uuid primary key,account_id uuid,team_id uuid,assigned_agent_id uuid,status text,closed_at timestamptz);
    create table conversation_assignment_events(id uuid primary key,conversation_id uuid,team_id uuid,old_team_id uuid,
      agent_id uuid,old_agent_id uuid,created_at timestamptz);
    create table messages(id uuid primary key,conversation_id uuid,sender_id uuid,sender_type text,ai_generated boolean,status text,created_at timestamptz);
    create index on messages(conversation_id,created_at,id);
    alter table messages enable row level security;
    grant select on messages to authenticated;
  `);
  await db.exec(
    readFileSync('supabase/migrations/123_team_performance.sql', 'utf8')
  );
  await db.exec(
    `create table conversation_service_events(account_id uuid,team_id uuid,kind text,actor_user_id uuid,actor_name text,created_at timestamptz,conversation_id uuid,sequence bigint generated always as identity);`
  );
  await db.exec(
    readFileSync(
      'supabase/migrations/127_team_performance_closures.sql',
      'utf8'
    )
  );
  await db.exec(
    readFileSync('supabase/migrations/129_team_efficiency_quality.sql', 'utf8')
  );
  for (const [account, team, user, name] of [
    [10, 101, 3, 'Agent 3'],
    [10, 101, 3, 'Agent 3'],
    [10, 101, 4, 'Agent 4'],
    [10, 101, 99, 'Ex-integrante'],
    [10, 101, null, null],
    [11, 111, 9, 'Agent 9'],
  ] as const)
    await db.query(
      "insert into conversation_service_events(account_id,team_id,kind,actor_user_id,actor_name,created_at) values($1,$2,'closed',$3,$4,now()-interval '2 days')",
      [id(account), id(team), user ? id(user) : null, name]
    );
  for (const [n, account, role] of [
    [1, 10, 'owner'],
    [2, 10, 'supervisor'],
    [3, 10, 'agent'],
    [4, 10, 'agent'],
    [5, 10, 'agent'],
    [6, 10, 'agent'],
    [7, 10, 'viewer'],
    [8, 11, 'owner'],
    [9, 11, 'agent'],
    [10, 10, 'agent'],
  ] as const)
    await db.query('insert into profiles values($1,$2,$3,$4,null)', [
      id(n),
      id(account),
      role,
      `Agent ${n}`,
    ]);
  for (const [n, account] of [
    [201, 10],
    [202, 10],
    [301, 11],
  ])
    await db.query('insert into departments values($1,$2,$3)', [
      id(n),
      id(account),
      `Department ${n}`,
    ]);
  for (const [n, account, department] of [
    [101, 10, 201],
    [102, 10, 201],
    [103, 10, 202],
    [104, 10, 202],
    [111, 11, 301],
  ])
    await db.query('insert into teams values($1,$2,$3,$4)', [
      id(n),
      id(account),
      id(department),
      `Team ${n}`,
    ]);
  for (const [team, user, account] of [
    [101, 2, 10],
    [101, 3, 10],
    [103, 3, 10],
    [101, 4, 10],
    [102, 5, 10],
    [103, 6, 10],
    [111, 9, 11],
  ])
    await db.query('insert into team_members values($1,$2,$3)', [
      id(team),
      id(user),
      id(account),
    ]);
  for (const [n, account, team, agent, closed] of [
    [501, 10, 102, 5, false],
    [502, 10, 101, 4, true],
    [503, 10, 103, 6, false],
    [504, 11, 111, 9, false],
    [505, 10, 101, 3, false],
    [506, 10, 103, 6, true],
    [507, 10, 101, null, true],
  ] as const)
    await db.query(
      `insert into conversations values($1,$2,$3,$4,$5,case when $6 then now()-interval '2 days' end)`,
      [
        id(n),
        id(account),
        id(team),
        agent ? id(agent) : null,
        closed ? 'closed' : 'open',
        closed,
      ]
    );
  for (const [n, conversation, oldTeam, team, oldAgent, agent, days] of [
    [601, 501, 101, 102, 3, 5, 2],
    [602, 505, null, 101, null, 3, 1],
    [603, 506, 101, 103, 4, 6, 1],
  ] as const)
    await db.query(
      `insert into conversation_assignment_events values($1,$2,$3,$4,$5,$6,now()-make_interval(days=>$7))`,
      [
        id(n),
        id(conversation),
        id(team),
        oldTeam ? id(oldTeam) : null,
        id(agent),
        oldAgent ? id(oldAgent) : null,
        days,
      ]
    );
  for (const [n, conversation, sender, type, minutes, days, ai, status] of [
    [1, 501, null, 'customer', 0, 3, false, 'delivered'],
    [2, 501, 3, 'agent', 10, 3, false, 'sent'],
    [3, 501, 3, 'agent', 11, 3, false, 'sent'],
    [4, 501, null, 'customer', 20, 3, false, 'delivered'],
    [5, 501, 4, 'agent', 30, 3, true, 'sent'],
    [6, 501, 4, 'agent', 35, 3, false, 'failed'],
    [7, 501, 4, 'agent', 40, 3, false, 'sent'],
    [8, 501, null, 'customer', 0, 1, false, 'delivered'],
    [9, 501, 5, 'agent', 5, 1, false, 'sent'],
    [10, 502, 4, 'agent', 5, 3, false, 'sent'],
    [11, 503, null, 'customer', 0, 3, false, 'delivered'],
    [12, 503, 6, 'agent', 15, 3, false, 'sent'],
    [13, 504, 9, 'agent', 0, 3, false, 'sent'],
    [14, 505, 3, 'agent', 0, 2, false, 'sent'],
    [15, 503, 3, 'bot', 20, 3, false, 'sent'],
    [16, 501, 3, 'agent', 0, 100, false, 'sent'],
    [17, 501, 3, 'agent', 25, 3, false, 'sending'],
  ] as const)
    await db.query(
      `insert into messages values($1,$2,$3,$4,$5,$6,now()-make_interval(days=>$7)+make_interval(mins=>$8))`,
      [
        id(700 + n),
        id(conversation),
        sender ? id(sender) : null,
        type,
        ai,
        status,
        days,
        minutes,
      ]
    );
}, 30000);
afterAll(() => db.close());

async function load(user = 1, days = 7, tz = 'UTC') {
  await db.exec('reset role');
  await db.query("select set_config('test.user',$1,false)", [id(user)]);
  await db.exec('set role authenticated');
  return (
    await db.query<{ data: TeamPerformance }>(
      'select team_performance($1,$2) data',
      [days, tz]
    )
  ).rows[0].data;
}
it('compares teams without double-counting conversations and excludes pending, failed, AI and bot sends', async () => {
  const data = await load();
  expect(data.scope).toBe('account');
  expect(data.teams).toHaveLength(4);
  const team = data.teams.find((t) => t.id === id(101))!;
  expect(team.attended).toBe(2);
  expect(team.messages).toBe(4);
  expect(team.replySamples).toBe(2);
  expect(team.medianMinutes).toBeCloseTo(15, 2);
  const a = team.members.find((m) => m.userId === id(3))!;
  const b = team.members.find((m) => m.userId === id(4))!;
  expect(a).toMatchObject({ attended: 1, messages: 2, replySamples: 1 });
  expect(a.medianMinutes).toBeCloseTo(10, 2);
  expect(b).toMatchObject({
    attended: 2,
    messages: 2,
    replySamples: 1,
    closed: 2,
  });
  expect(b.medianMinutes).toBeCloseTo(20, 2);
  expect(team.closed).toBe(3);
  expect(team.unassignedClosures).toBe(1);
});
it('keeps reply and closure attribution with the team at that time after transfers', async () => {
  const data = await load();
  expect(data.teams.find((t) => t.id === id(102))).toMatchObject({
    attended: 1,
    messages: 1,
    replySamples: 1,
    closed: 0,
  });
  expect(data.teams.find((t) => t.id === id(102))!.medianMinutes).toBeCloseTo(
    5,
    2
  );
  expect(data.teams.find((t) => t.id === id(103))).toMatchObject({
    attended: 1,
    messages: 1,
    closed: 0,
  });
  // The pre-transfer message in a conversation with a known null old team is excluded.
  expect(
    data.teams
      .find((t) => t.id === id(101))!
      .members.find((m) => m.userId === id(3))!.messages
  ).toBe(2);
});
it('allows agents to see only their own teams, including peer rankings and zero-activity members', async () => {
  const data = await load(3);
  expect(data.scope).toBe('member');
  expect(data.teams.map((t) => t.id).sort()).toEqual([id(101), id(103)]);
  expect(
    data.teams
      .find((t) => t.id === id(101))!
      .members.find((m) => m.userId === id(2))
  ).toMatchObject({
    attended: 0,
    messages: 0,
    replySamples: 0,
    medianMinutes: null,
  });
  expect((await load(5)).teams.map((t) => t.id)).toEqual([id(102)]);
  expect((await load(10)).teams).toEqual([]);
});
it('scopes supervisors to departments and owners to their account, not other organizations', async () => {
  expect((await load(2)).teams.map((t) => t.id).sort()).toEqual([
    id(101),
    id(102),
  ]);
  expect((await load(8)).teams.map((t) => t.id)).toEqual([id(111)]);
  expect(JSON.stringify(await load(3))).not.toContain('Agent 9');
});
it('returns no inbox data and does not relax existing RLS for peers', async () => {
  const data = await load(3);
  expect((await db.query('select * from messages')).rows).toHaveLength(0);
  const payload = JSON.stringify(data);
  expect(payload).not.toMatch(
    /conversationId|sender_id|contact|content_text|email/
  );
});
it('validates periods and caller role and preserves null for missing samples', async () => {
  const data = await load(3, 1, 'America/Sao_Paulo');
  expect(data.timeZone).toBe('America/Sao_Paulo');
  expect(
    data.teams.every((t) => t.messages === 0 && t.medianMinutes === null)
  ).toBe(true);
  expect((await load(3, 7, 'not/a-timezone')).timeZone).toBe('UTC');
  await expect(load(3, 365)).rejects.toMatchObject({ code: '22023' });
  await expect(load(7)).rejects.toMatchObject({ code: '42501' });
  await db.exec('reset role;set role anon');
  await expect(db.query('select team_performance(7)')).rejects.toMatchObject({
    code: '42501',
  });
});
it('counts actual closure authors and repeated cycles separately from current closed assignees', async () => {
  const team = (await load()).teams.find((t) => t.id === id(101))!;
  expect(team.closed).toBe(3);
  expect(team.closedBy).toBe(4); // Automatic closure is excluded from human rankings.
  expect(team.members.find((m) => m.userId === id(3))!.closedBy).toBe(2);
  expect(team.members.find((m) => m.userId === id(4))).toMatchObject({
    closed: 2,
    closedBy: 1,
  });
  expect(team.members.find((m) => m.userId === id(99))).toMatchObject({
    name: 'Ex-integrante',
    closedBy: 1,
    currentMember: false,
  });
});

it('measures the first response of each cycle, excluding older replies and follow-ups', async () => {
  // Without a recorded closure, an earlier human response belongs to the same cycle.
  expect(
    (await load()).teams.find((t) => t.id === id(101))!.firstResponseSamples
  ).toBe(0);
  await db.exec('reset role; begin');
  try {
    await db.query(
      "insert into conversation_service_events(account_id,team_id,kind,created_at,conversation_id) values($1,$2,'closed',now()-interval '4 days',$3)",
      [id(10), id(101), id(501)]
    );
    const team = (await load()).teams.find((t) => t.id === id(101))!;
    expect(team.firstResponseSamples).toBe(1);
    expect(team.firstResponseMinutes).toBeCloseTo(10);
    expect(team.replySamples).toBe(2);
    expect(
      team.members.find((m) => m.userId === id(4))!.firstResponseMinutes
    ).toBeNull();
  } finally {
    await db.exec('reset role; rollback');
  }
});

it('measures recorded cycles and attributes mature reopening rates to the original closer', async () => {
  await db.exec('reset role; begin');
  try {
    await db.exec(`
      insert into conversation_service_events(account_id,team_id,kind,actor_user_id,created_at,conversation_id) values
      ('${id(10)}','${id(101)}','opened',null,now()-interval '4 days','${id(502)}'),
      ('${id(10)}','${id(101)}','closed','${id(3)}',now()-interval '4 days'+interval '60 minutes','${id(502)}'),
      ('${id(10)}','${id(102)}','reopened',null,now()-interval '4 days'+interval '120 minutes','${id(502)}'),
      ('${id(10)}','${id(101)}','closed','${id(3)}',now()-interval '4 days'+interval '180 minutes','${id(502)}'),
      ('${id(10)}','${id(101)}','closed','${id(3)}',now()-interval '1 hour','${id(502)}');
    `);
    const team = (await load()).teams.find((t) => t.id === id(101))!;
    expect(team.closureSamples).toBe(2);
    expect(team.closureMinutes).toBeCloseTo(60);
    // Four older fixture closures + two complete cycles; recent closure is excluded.
    expect(team.reopenSamples).toBe(6);
    expect(team.reopened).toBe(1);
    expect(team.reopenRate).toBeCloseTo(100 / 6);
    const member = team.members.find((m) => m.userId === id(3))!;
    expect(member.reopenSamples).toBe(4);
    expect(member.reopenRate).toBe(25);
    expect((await load(5)).teams[0].reopenSamples).toBe(0);
    expect((await load(5)).teams[0].reopenRate).toBeNull();
  } finally {
    await db.exec('reset role; rollback');
  }
});
