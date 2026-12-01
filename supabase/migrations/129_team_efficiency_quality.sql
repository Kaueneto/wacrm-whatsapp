-- Efficiency and operational quality from recorded human activity.
-- Reopening is an operational signal, never a customer satisfaction score.
create or replace function public.team_performance(p_days integer default 7,p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_user uuid := auth.uid(); v_account uuid; v_role text; v_tz text := 'UTC';
  v_now timestamptz := now(); v_start timestamptz; result jsonb;
begin
  select p.account_id,p.account_role::text into v_account,v_role
    from public.profiles p where p.user_id=v_user;
  if v_account is null or v_role is null or v_role not in ('owner','admin','supervisor','agent') then
    raise exception 'Support access required' using errcode='42501'; end if;
  if p_days is null or p_days not in (1,7,30,90) then
    raise exception 'Invalid period' using errcode='22023'; end if;
  if p_tz is not null then
    begin perform v_now at time zone p_tz; v_tz := p_tz;
    exception when invalid_parameter_value then v_tz := 'UTC'; end;
  end if;
  v_start := (date_trunc('day',v_now at time zone v_tz)-make_interval(days=>p_days-1)) at time zone v_tz;

  with allowed as materialized (
    select t.id,t.name,d.name department from public.teams t
    join public.departments d on d.id=t.department_id and d.account_id=t.account_id
    where t.account_id=v_account and (
      v_role in ('owner','admin') or
      (v_role='agent' and exists(select 1 from public.team_members tm
        where tm.account_id=v_account and tm.team_id=t.id and tm.user_id=v_user)) or
      (v_role='supervisor' and exists(select 1 from public.team_members tm
        join public.teams st on st.id=tm.team_id and st.account_id=tm.account_id
        where tm.account_id=v_account and tm.user_id=v_user and st.department_id=t.department_id))
    )
  ), candidates as materialized (
    select c.* from public.conversations c where c.account_id=v_account and (
      c.team_id in(select id from allowed) or exists(
        select 1 from public.conversation_assignment_events e where e.conversation_id=c.id
          and (e.team_id in(select id from allowed) or e.old_team_id in(select id from allowed)))
    )
  ), sent as materialized (
    select r.id,r.conversation_id,r.sender_id,r.created_at,
      -- Reconstruct routing at the time of the reply, not today's assignee.
      case when prior.id is not null then prior.team_id
        when following.id is not null then following.old_team_id else c.team_id end team_id
    from public.messages r join candidates c on c.id=r.conversation_id
    join public.profiles p on p.user_id=r.sender_id and p.account_id=v_account
    left join lateral (select e.id,e.team_id from public.conversation_assignment_events e
      where e.conversation_id=c.id and e.created_at<=r.created_at
      order by e.created_at desc,e.id desc limit 1) prior on true
    left join lateral (select e.id,e.old_team_id from public.conversation_assignment_events e
      where e.conversation_id=c.id and e.created_at>r.created_at
      order by e.created_at,e.id limit 1) following on prior.id is null
    where r.sender_type='agent' and not coalesce(r.ai_generated,false)
      and r.status in ('sent','delivered','read') and r.created_at between v_start and v_now
  ), replies as materialized (
    select s.*,extract(epoch from s.created_at-q.asked_at)/60.0 minutes
    from sent s
    left join lateral (select h.created_at from public.messages h
      where h.conversation_id=s.conversation_id and h.sender_type='agent'
        and not coalesce(h.ai_generated,false) and h.status in ('sent','delivered','read')
        and (h.created_at,h.id)<(s.created_at,s.id)
      order by h.created_at desc,h.id desc limit 1) previous on true
    left join lateral (select min(m.created_at) asked_at from public.messages m
      where m.conversation_id=s.conversation_id and m.sender_type='customer'
        and m.created_at>coalesce(previous.created_at,'-infinity'::timestamptz)
        and m.created_at<=s.created_at) q on true
    where s.team_id in(select id from allowed)
  ), closed as materialized (
    -- This is the latest closure of currently closed attendances, not an audit
    -- of all closure cycles or a claim that the assignee personally closed it.
    select c.id,
      case when prior.id is not null then prior.team_id
        when following.id is not null then following.old_team_id else c.team_id end team_id,
      case when prior.id is not null then prior.agent_id
        when following.id is not null then following.old_agent_id else c.assigned_agent_id end user_id
    from candidates c
    left join lateral (select e.id,e.team_id,e.agent_id from public.conversation_assignment_events e
      where e.conversation_id=c.id and e.created_at<=c.closed_at
      order by e.created_at desc,e.id desc limit 1) prior on true
    left join lateral (select e.id,e.old_team_id,e.old_agent_id from public.conversation_assignment_events e
      where e.conversation_id=c.id and e.created_at>c.closed_at
      order by e.created_at,e.id limit 1) following on prior.id is null
    where c.status='closed' and c.closed_at between v_start and v_now
  ), recorded_closures as materialized (
    select e.team_id,e.actor_user_id user_id,e.actor_name from public.conversation_service_events e
    where e.account_id=v_account and e.kind='closed' and e.actor_user_id is not null
      and e.team_id in(select id from allowed) and e.created_at between v_start and v_now
  ), first_replies as materialized (
    select r.id,r.conversation_id,r.sender_id,r.team_id,
      extract(epoch from r.created_at-asked.at)/60.0 minutes
    from replies r
    left join lateral (
      select max(e.created_at) at from public.conversation_service_events e
      where e.account_id=v_account and e.conversation_id=r.conversation_id
        and e.kind='closed' and e.created_at<r.created_at
    ) boundary on true
    cross join lateral (
      select min(m.created_at) at from public.messages m
      where m.conversation_id=r.conversation_id and m.sender_type='customer'
        and m.created_at>coalesce(boundary.at,'-infinity'::timestamptz)
        and m.created_at<=r.created_at
    ) asked
    where asked.at is not null and not exists (
      select 1 from public.messages h
      where h.conversation_id=r.conversation_id and h.sender_type='agent'
        and not coalesce(h.ai_generated,false) and h.status in ('sent','delivered','read')
        and (h.created_at,h.id)<(r.created_at,r.id)
        and h.created_at>coalesce(boundary.at,'-infinity'::timestamptz)
    )
  ), closure_cycles as materialized (
    select e.team_id,e.actor_user_id user_id,e.created_at,
      case when started.kind in ('opened','reopened') then extract(epoch from e.created_at-started.created_at)/60.0 end minutes,
      e.created_at<=v_now-interval '24 hours' mature,
      exists(select 1 from public.conversation_service_events r
        where r.account_id=v_account and r.conversation_id=e.conversation_id and r.kind='reopened'
          and r.sequence>e.sequence and r.created_at<=e.created_at+interval '24 hours'
          and not exists(select 1 from public.conversation_service_events intervening
            where intervening.account_id=v_account and intervening.conversation_id=e.conversation_id
              and intervening.kind='closed' and intervening.sequence>e.sequence
              and intervening.sequence<r.sequence)) reopened
    from public.conversation_service_events e
    left join lateral (
      select b.created_at,b.kind from public.conversation_service_events b
      where b.account_id=v_account and b.conversation_id=e.conversation_id
        and b.kind in ('opened','reopened','closed') and b.sequence<e.sequence
      order by b.sequence desc limit 1
    ) started on true
    where e.account_id=v_account and e.kind='closed' and e.actor_user_id is not null
      and e.team_id in(select id from allowed) and e.created_at between v_start and v_now
      and (started.created_at is null or started.created_at<=e.created_at)
  ), quality_stats as (
    select a.id team_id,owner.user_id,
      (select percentile_cont(0.5) within group(order by r.minutes) from first_replies r
        where r.team_id=a.id and (owner.user_id is null or r.sender_id=owner.user_id)) first_minutes,
      (select count(*) from first_replies r
        where r.team_id=a.id and (owner.user_id is null or r.sender_id=owner.user_id)) first_samples,
      (select percentile_cont(0.5) within group(order by c.minutes) from closure_cycles c
        where c.team_id=a.id and (owner.user_id is null or c.user_id=owner.user_id)) closure_minutes,
      (select count(c.minutes) from closure_cycles c
        where c.team_id=a.id and (owner.user_id is null or c.user_id=owner.user_id)) closure_samples,
      (select count(*) from closure_cycles c where c.team_id=a.id and c.mature
        and (owner.user_id is null or c.user_id=owner.user_id)) observed,
      (select count(*) from closure_cycles c where c.team_id=a.id and c.mature and c.reopened
        and (owner.user_id is null or c.user_id=owner.user_id)) reopened
    from allowed a cross join lateral (
      select null::uuid user_id union select r.sender_id from replies r where r.team_id=a.id
      union select e.user_id from recorded_closures e where e.team_id=a.id
      union select tm.user_id from public.team_members tm where tm.account_id=v_account and tm.team_id=a.id
    ) owner
  ), roster as (
    select tm.team_id,tm.user_id from public.team_members tm
      where tm.account_id=v_account and tm.team_id in(select id from allowed)
    union select r.team_id,r.sender_id from replies r
    union select e.team_id,e.user_id from recorded_closures e
    union select c.team_id,c.user_id from closed c where c.team_id in(select id from allowed) and c.user_id is not null
  ), member_stats as (
    select roster.team_id,roster.user_id,coalesce(p.full_name,(select e.actor_name from recorded_closures e
      where e.team_id=roster.team_id and e.user_id=roster.user_id limit 1)) full_name,p.avatar_url,
      exists(select 1 from public.team_members tm where tm.team_id=roster.team_id
        and tm.user_id=roster.user_id and tm.account_id=v_account) current_member,
      (select count(distinct r.conversation_id) from replies r
        where r.team_id=roster.team_id and r.sender_id=roster.user_id) attended,
      (select count(*) from replies r where r.team_id=roster.team_id and r.sender_id=roster.user_id) messages,
      (select count(r.minutes) from replies r where r.team_id=roster.team_id and r.sender_id=roster.user_id) reply_samples,
      (select percentile_cont(0.5) within group(order by r.minutes) from replies r
        where r.team_id=roster.team_id and r.sender_id=roster.user_id) median_minutes,
      (select count(*) from closed c where c.team_id=roster.team_id and c.user_id=roster.user_id) closed,
      (select count(*) from recorded_closures e where e.team_id=roster.team_id and e.user_id=roster.user_id) closed_by
    from roster left join public.profiles p on p.user_id=roster.user_id and p.account_id=v_account
  )
  select jsonb_build_object('days',p_days,'timeZone',v_tz,'periodStart',v_start,'generatedAt',v_now,
    'userId',v_user,'scope',case when v_role='agent' then 'member' when v_role='supervisor' then 'department' else 'account' end,
    'teams',coalesce((select jsonb_agg(jsonb_build_object(
      'id',a.id,'name',a.name,'department',a.department,
      'attended',(select count(distinct r.conversation_id) from replies r where r.team_id=a.id),
      'messages',(select count(*) from replies r where r.team_id=a.id),
      'replySamples',(select count(r.minutes) from replies r where r.team_id=a.id),
      'medianMinutes',(select percentile_cont(0.5) within group(order by r.minutes) from replies r where r.team_id=a.id),
      'closed',(select count(*) from closed c where c.team_id=a.id),
      'closedBy',(select count(*) from recorded_closures e where e.team_id=a.id),
      'unassignedClosures',(select count(*) from closed c where c.team_id=a.id and c.user_id is null),
      'firstResponseMinutes',q.first_minutes,'firstResponseSamples',q.first_samples,
      'closureMinutes',q.closure_minutes,'closureSamples',q.closure_samples,
      'reopenRate',100.0*q.reopened/nullif(q.observed,0),'reopenSamples',q.observed,'reopened',q.reopened,
      'members',coalesce((select jsonb_agg(jsonb_build_object('userId',m.user_id,'name',m.full_name,
        'avatarUrl',m.avatar_url,'currentMember',m.current_member,'attended',m.attended,'messages',m.messages,
        'replySamples',m.reply_samples,'medianMinutes',m.median_minutes,'closed',m.closed,'closedBy',m.closed_by,
        'firstResponseMinutes',mq.first_minutes,'firstResponseSamples',mq.first_samples,
        'closureMinutes',mq.closure_minutes,'closureSamples',mq.closure_samples,
        'reopenRate',100.0*mq.reopened/nullif(mq.observed,0),'reopenSamples',mq.observed,'reopened',mq.reopened)
        order by m.full_name nulls last,m.user_id) from member_stats m left join quality_stats mq on mq.team_id=m.team_id and mq.user_id=m.user_id where m.team_id=a.id),'[]'::jsonb)
    ) order by a.department,a.name,a.id) from allowed a left join quality_stats q on q.team_id=a.id and q.user_id is null),'[]'::jsonb)) into result;
  return result;
end;
$$;
revoke all on function public.team_performance(integer,text) from public,anon;
grant execute on function public.team_performance(integer,text) to authenticated;
