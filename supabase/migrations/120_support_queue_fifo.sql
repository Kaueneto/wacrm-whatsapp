-- Preserve the customer's turn until someone claims or closes the attendance.
alter table public.conversations add column queue_entered_at timestamptz;
update public.conversations c set queue_entered_at = coalesce(
  (select min(m.created_at) from public.messages m
    where m.conversation_id = c.id and m.sender_type = 'customer'
      and m.created_at > greatest(coalesce(c.closed_at,'-infinity'::timestamptz),
        coalesce(c.last_reply_at,'-infinity'::timestamptz))), c.last_inbound_at)
where c.status <> 'closed' and c.assigned_agent_id is null and c.last_inbound_at is not null
  and (c.team_queue_enabled or c.last_reply_at is null or c.last_reply_at < c.last_inbound_at);

create function public.track_support_queue_entry() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'closed' or new.assigned_agent_id is not null then
    new.queue_entered_at := null;
  elsif not new.team_queue_enabled and new.last_reply_at >= new.last_inbound_at then
    new.queue_entered_at := null;
  elsif tg_op = 'UPDATE' then
    if old.assigned_agent_id is not null then
      new.queue_entered_at := case when new.last_inbound_at is not null then now() end;
    elsif old.status = 'closed' then
      new.queue_entered_at := case when new.last_inbound_at is not null then
        case when new.last_inbound_at > old.closed_at or old.closed_at is null
          then new.last_inbound_at else now() end end;
    elsif old.queue_entered_at is not null then
      new.queue_entered_at := old.queue_entered_at;
    else
      new.queue_entered_at := new.last_inbound_at;
    end if;
  else
    new.queue_entered_at := new.last_inbound_at;
  end if;
  return new;
end;
$$;
create trigger track_support_queue_entry before insert or update on public.conversations
for each row execute function public.track_support_queue_entry();
create index idx_conversation_fifo_queue on public.conversations(account_id,team_id,queue_entered_at,id)
where queue_entered_at is not null and assigned_agent_id is null and status <> 'closed';

-- CREATE OR REPLACE adds the new columns without changing view grants/RLS.
create or replace view public.started_conversations with (security_invoker=true) as
select * from public.conversations where last_message_at is not null
  or last_inbound_at is not null or last_reply_at is not null;

-- Read-only deployment preflight; an older routing function rejects team_queue.
create function public.support_queue_ready() returns boolean
language sql stable security definer set search_path=public as $$
  select coalesce(
    to_regprocedure('public.can_access_team_queue(uuid,uuid)') is not null
    and to_regprocedure('public.claim_team_conversation(uuid)') is not null
    and pg_get_functiondef(to_regprocedure('public.route_support_conversation(uuid,uuid,uuid,uuid,text)')) like '%''team_queue''%'
    and exists(select 1 from information_schema.columns where table_schema='public'
      and table_name='conversations' and column_name='team_queue_enabled')
    and exists(select 1 from information_schema.columns where table_schema='public'
      and table_name='conversations' and column_name='queue_entered_at')
    and exists(select 1 from pg_trigger where tgrelid='public.conversations'::regclass
      and tgname='track_support_queue_entry' and tgenabled='O'), false);
$$;
revoke all on function public.support_queue_ready() from public,anon,authenticated;
grant execute on function public.support_queue_ready() to service_role;
