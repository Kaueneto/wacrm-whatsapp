-- Personal dashboard: caller identity is always derived from auth.uid().
-- Invoker security keeps all message/contact/queue reads behind existing RLS.
create index if not exists idx_messages_personal_reply on public.messages(sender_id,created_at)
where sender_type='agent' and not coalesce(ai_generated,false) and status is distinct from 'failed';
create index if not exists idx_assignment_personal_conversation
on public.conversation_assignment_events(agent_id,conversation_id,created_at);
create or replace function public.agent_dashboard(p_days integer default 7,p_tz text default 'UTC')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  v_user uuid := auth.uid(); v_account uuid; v_tz text := 'UTC';
  v_now timestamptz := now(); v_start timestamptz; v_unit text; v_step interval;
  result jsonb;
begin
  select account_id into v_account from public.profiles
    where user_id=v_user and account_role='agent';
  if v_account is null then raise exception 'Agent access required' using errcode='42501'; end if;
  if p_days is null or p_days not in (1,7,30,90) then
    raise exception 'Invalid period' using errcode='22023'; end if;
  if p_tz is not null then
    begin perform v_now at time zone p_tz; v_tz := p_tz;
    exception when invalid_parameter_value then v_tz := 'UTC'; end;
  end if;
  v_start := (date_trunc('day',v_now at time zone v_tz)-make_interval(days=>p_days-1)) at time zone v_tz;
  v_unit := case when p_days=1 then 'hour' else 'day' end;
  v_step := case when p_days=1 then interval '1 hour' else interval '1 day' end;

  with mine as materialized (
    select c.*,coalesce((select min(e.created_at) from public.conversation_assignment_events e
      where e.conversation_id=c.id and e.agent_id=v_user),c.first_inbound_at,c.last_inbound_at) received_at
    from public.started_conversations c
    where c.account_id=v_account and c.assigned_agent_id=v_user
  ), team_queue as materialized (
    select c.* from public.started_conversations c
    where c.account_id=v_account and c.team_queue_enabled and c.assigned_agent_id is null
      and c.status<>'closed' and c.queue_entered_at is not null
      and exists(select 1 from public.team_members tm
        where tm.account_id=v_account and tm.team_id=c.team_id and tm.user_id=v_user)
  ), waiting as materialized (
    select c.*,coalesce((select min(m.created_at) from public.messages m
      where m.conversation_id=c.id and m.sender_type='customer'
        and m.created_at>coalesce(c.last_reply_at,'-infinity'::timestamptz)),c.last_inbound_at) waiting_since
    from mine c where c.status<>'closed' and c.last_inbound_at is not null
      and (c.last_reply_at is null or c.last_reply_at<c.last_inbound_at)
  ), replies as materialized (
    select r.created_at,extract(epoch from r.created_at-q.asked_at)/60.0 minutes
    from public.messages r join public.conversations c on c.id=r.conversation_id
    cross join lateral (
      select max(h.created_at) previous_reply from public.messages h
      where h.conversation_id=r.conversation_id and h.sender_type='agent'
        and not coalesce(h.ai_generated,false) and h.status is distinct from 'failed'
        and (h.created_at,h.id)<(r.created_at,r.id)
    ) previous
    cross join lateral (
      select min(m.created_at) asked_at from public.messages m
      where m.conversation_id=r.conversation_id and m.sender_type='customer'
        and m.created_at>coalesce(previous.previous_reply,'-infinity'::timestamptz)
        and m.created_at<=r.created_at
    ) q
    where c.account_id=v_account and r.sender_type='agent' and r.sender_id=v_user
      and not coalesce(r.ai_generated,false) and r.status is distinct from 'failed'
      and r.created_at between v_start and v_now and q.asked_at is not null
  ), buckets as (
    select generate_series(v_start at time zone v_tz,v_now at time zone v_tz,v_step) t
  ), activity_scope as (
    select id,contact_id from mine union select id,contact_id from team_queue
  ), events as (
    select m.id::text id,case when m.sender_type='customer' then 'inbound' else 'outbound' end kind,
      m.created_at occurred_at,m.conversation_id,coalesce(ct.name,ct.phone) name
    from public.messages m join activity_scope c on c.id=m.conversation_id
      left join public.contacts ct on ct.id=c.contact_id
    where m.created_at between v_start and v_now and
      (m.sender_type='customer' or (m.sender_type='agent' and m.sender_id=v_user
        and not coalesce(m.ai_generated,false) and m.status is distinct from 'failed'))
    union all
    select 'closed-'||c.id,'resolved',c.closed_at,c.id,coalesce(ct.name,ct.phone)
      from mine c left join public.contacts ct on ct.id=c.contact_id
      where c.status='closed' and c.closed_at between v_start and v_now
    union all
    select 'assigned-'||c.id,'assigned',c.received_at,c.id,coalesce(ct.name,ct.phone)
      from mine c left join public.contacts ct on ct.id=c.contact_id
      where c.received_at between v_start and v_now
  )
  select jsonb_build_object(
    'days',p_days,'timeZone',v_tz,'generatedAt',v_now,'unit',v_unit,
    'counts',jsonb_build_object(
      'open',(select count(*) from mine where status='open'),
      'pending',(select count(*) from mine where status='pending'),
      'closed',(select count(*) from mine where status='closed')),
    'newConversations',(select count(*) from mine where received_at between v_start and v_now),
    'resolved',(select count(*) from mine where status='closed' and closed_at between v_start and v_now),
    'averageReplyMinutes',(select avg(minutes) from replies),
    'replySamples',(select count(*) from replies),
    'waiting',(select count(*) from waiting),
    'oldestWaitingSince',(select min(waiting_since) from waiting),
    'windowsClosing',(select count(*) from waiting where last_inbound_at+interval '24 hours'>v_now
      and last_inbound_at+interval '24 hours'<=v_now+interval '2 hours'),
    'teamQueue',(select count(*) from team_queue),
    'oldestQueueSince',(select min(queue_entered_at) from team_queue),
    'series',(select coalesce(jsonb_agg(jsonb_build_object(
      't',b.t at time zone v_tz,
      'newConversations',(select count(*) from mine c where date_trunc(v_unit,c.received_at at time zone v_tz)=b.t),
      'resolved',(select count(*) from mine c where c.status='closed' and date_trunc(v_unit,c.closed_at at time zone v_tz)=b.t),
      'averageReplyMinutes',(select avg(r.minutes) from replies r where date_trunc(v_unit,r.created_at at time zone v_tz)=b.t)
    ) order by b.t),'[]'::jsonb) from buckets b),
    'activity',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',e.id,'kind',e.kind,'at',e.occurred_at,'conversationId',e.conversation_id,'name',e.name
    ) order by e.occurred_at desc,e.id),'[]'::jsonb) from (select * from events order by occurred_at desc,id limit 50) e)
  ) into result;
  return result;
end;
$$;
revoke all on function public.agent_dashboard(integer,text) from public,anon;
grant execute on function public.agent_dashboard(integer,text) to authenticated;
