-- Internal attendance events: never WhatsApp messages and never part of
-- message-volume/response-time counters. Client sessions have read access only.
create table public.conversation_service_events (
  id uuid primary key default gen_random_uuid(),
  sequence bigint generated always as identity unique,
  account_id uuid not null references public.accounts(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  kind text not null check(kind in ('opened','claimed','assigned','transferred','unassigned','team_changed','pending','resumed','closed','reopened')),
  actor_user_id uuid,
  actor_name text,
  agent_id uuid,
  agent_name text,
  old_agent_id uuid,
  old_agent_name text,
  team_id uuid,
  team_name text,
  old_team_id uuid,
  old_team_name text,
  old_status text,
  status text not null,
  created_at timestamptz not null default clock_timestamp()
);
create index conversation_service_history on public.conversation_service_events(conversation_id,sequence desc);
alter table public.conversation_service_events enable row level security;
revoke all on public.conversation_service_events from public,anon,authenticated;
grant select on public.conversation_service_events to authenticated,service_role;
create policy conversation_service_history_read on public.conversation_service_events
for select to authenticated using(exists(select 1 from public.conversations c
  where c.id=conversation_id and c.account_id=conversation_service_events.account_id));

create function public.audit_conversation_service() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid; v_actor_name text; v_agent_name text; v_old_agent_name text;
  v_team_name text; v_old_team_name text; v_kind text; v_kinds text[] := '{}';
  v_old_agent uuid; v_old_team uuid; v_old_status text;
begin
  select p.user_id,p.full_name into v_actor,v_actor_name from public.profiles p
    where p.user_id=auth.uid() and p.account_id=new.account_id;
  select p.full_name into v_agent_name from public.profiles p
    where p.user_id=new.assigned_agent_id and p.account_id=new.account_id;
  select t.name into v_team_name from public.teams t
    where t.id=new.team_id and t.account_id=new.account_id;
  if tg_op='UPDATE' then
    v_old_agent := old.assigned_agent_id; v_old_team := old.team_id; v_old_status := old.status;
    select p.full_name into v_old_agent_name from public.profiles p
      where p.user_id=old.assigned_agent_id and p.account_id=new.account_id;
    select t.name into v_old_team_name from public.teams t
      where t.id=old.team_id and t.account_id=new.account_id;
    if new.status is distinct from old.status then
      v_kinds := array_append(v_kinds,case when new.status='closed' then 'closed'
        when old.status='closed' then 'reopened' when new.status='pending' then 'pending' else 'resumed' end);
    elsif old.first_inbound_at is null and new.first_inbound_at is not null then
      v_kinds := array_append(v_kinds,'opened');
    end if;
    -- Reopening can release the prior cycle's owner; it is not a new transfer.
    if new.assigned_agent_id is distinct from old.assigned_agent_id
      and not(old.status='closed' and new.status<>'closed' and new.assigned_agent_id is null) then
      v_kinds := array_append(v_kinds,case when new.assigned_agent_id is null then 'unassigned'
        when old.assigned_agent_id is not null then 'transferred'
        when v_actor=new.assigned_agent_id then 'claimed' else 'assigned' end);
    elsif new.team_id is distinct from old.team_id then
      v_kinds := array_append(v_kinds,'team_changed');
    end if;
  else
    if new.first_inbound_at is not null then
      v_kinds := array_append(v_kinds,case when new.status='closed' then 'closed' else 'opened' end);
    end if;
    if new.assigned_agent_id is not null then
      v_kinds := array_append(v_kinds,case when v_actor=new.assigned_agent_id then 'claimed' else 'assigned' end);
    end if;
  end if;
  foreach v_kind in array v_kinds loop
    insert into public.conversation_service_events(account_id,conversation_id,kind,actor_user_id,actor_name,
      agent_id,agent_name,old_agent_id,old_agent_name,team_id,team_name,old_team_id,old_team_name,old_status,status)
      values(new.account_id,new.id,v_kind,v_actor,v_actor_name,new.assigned_agent_id,v_agent_name,
        v_old_agent,v_old_agent_name,new.team_id,v_team_name,v_old_team,v_old_team_name,v_old_status,new.status);
  end loop;
  return new;
end;
$$;
revoke all on function public.audit_conversation_service() from public,anon,authenticated;
create trigger audit_conversation_service after insert or update of status,assigned_agent_id,team_id,first_inbound_at
on public.conversations for each row execute function public.audit_conversation_service();

-- Routing already had an audit. Preserve its dates and known actors; do not
-- invent a historical status or the author of an unrecorded closure.
insert into public.conversation_service_events(account_id,conversation_id,kind,actor_user_id,actor_name,
  agent_id,agent_name,old_agent_id,old_agent_name,team_id,team_name,old_team_id,old_team_name,status,created_at)
select c.account_id,e.conversation_id,
  case when e.agent_id is distinct from e.old_agent_id then
    case when e.agent_id is null then 'unassigned' when e.old_agent_id is not null then 'transferred'
      when e.actor_user_id=e.agent_id then 'claimed' else 'assigned' end else 'team_changed' end,
  e.actor_user_id,actor.full_name,e.agent_id,agent.full_name,e.old_agent_id,previous.full_name,
  e.team_id,t.name,e.old_team_id,ot.name,'unknown',e.created_at
from public.conversation_assignment_events e join public.conversations c on c.id=e.conversation_id
left join public.profiles actor on actor.user_id=e.actor_user_id and actor.account_id=c.account_id
left join public.profiles agent on agent.user_id=e.agent_id and agent.account_id=c.account_id
left join public.profiles previous on previous.user_id=e.old_agent_id and previous.account_id=c.account_id
left join public.teams t on t.id=e.team_id and t.account_id=c.account_id
left join public.teams ot on ot.id=e.old_team_id and ot.account_id=c.account_id
order by e.created_at,e.id;

-- Do not fabricate the author of older closures. Their audit starts at rollout.
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.conversation_service_events;
  end if;
end $$;
