-- Support installations where the optional self-service team queue is not installed.
create or replace function public.claim_flow_inactivity(p_now timestamptz default now(), p_limit integer default 50)
returns setof jsonb language plpgsql security definer set search_path=public as $$
declare item record; policy jsonb; activity timestamptz; reminder integer; closing integer;
  close_at timestamptz; action text; output_text text; action_count integer:=0;
begin
  if p_limit<=0 then return; end if;
  for item in
    select r.id,r.account_id,r.user_id,r.contact_id,r.conversation_id,r.current_node_key,r.transition_seq,
      r.last_advanced_at,r.idle_reminder_activity_at,r.idle_reminder_attempted_at,r.vars,r.collection_token,
      c.last_inbound_at,n.node_type,n.config
    from flow_runs r join flows f on f.id=r.flow_id and f.account_id=r.account_id
      join flow_nodes n on n.flow_id=r.flow_id and n.node_key=r.current_node_key
      join conversations c on c.id=r.conversation_id and c.account_id=r.account_id
    where r.status='active' and f.status='active' and c.status='open' and c.assigned_agent_id is null
      and coalesce(to_jsonb(c)->>'team_queue_enabled','false')<>'true' and not coalesce(c.ai_autoreply_disabled,false) and c.ai_flow_context is null
      and n.node_type in ('send_buttons','send_list','collect_input','collect_file','collect_messages')
      and valid_flow_inactivity(n.config->'inactivity')
      and greatest(r.last_advanced_at,c.last_inbound_at)<=p_now-interval '1 minute'
    order by greatest(r.last_advanced_at,c.last_inbound_at),r.id
    for update of r,c skip locked
  loop
    policy:=item.config->'inactivity';
    if coalesce(policy->>'reminder_minutes','') !~ '^[0-9]{1,4}$' or coalesce(policy->>'close_minutes','') !~ '^[0-9]{1,4}$' then continue; end if;
    reminder:=(policy->>'reminder_minutes')::integer; closing:=(policy->>'close_minutes')::integer;
    if reminder<1 or closing<=reminder or closing>1380
      or coalesce(policy->>'reminder_text','')='' or length(policy->>'reminder_text')>1024
      or coalesce(policy->>'close_text','')='' or length(policy->>'close_text')>1024 then continue; end if;
    activity:=greatest(item.last_advanced_at,item.last_inbound_at);
    if p_now<activity+make_interval(mins=>reminder) then continue; end if;
    if item.idle_reminder_activity_at is distinct from activity then
      action:='reminder'; output_text:=policy->>'reminder_text';
      update flow_runs set idle_reminder_activity_at=activity,idle_reminder_attempted_at=p_now where id=item.id;
    else
      -- Even after delayed processing, give the customer the configured grace period.
      close_at:=greatest(activity+make_interval(mins=>closing),item.idle_reminder_attempted_at+make_interval(mins=>closing-reminder));
      if p_now<close_at then continue; end if;
      action:='close'; output_text:=policy->>'close_text';
      update flow_runs set status='timed_out',ended_at=p_now,end_reason='inactivity_closed',transition_seq=transition_seq+1 where id=item.id;
      update conversations set status='closed',updated_at=p_now where id=item.conversation_id and account_id=item.account_id;
      insert into flow_run_events(flow_run_id,node_key,event_type,payload)
        values(item.id,item.current_node_key,'timeout',jsonb_build_object('reason','inactivity_closed'));
    end if;
    return next jsonb_build_object('run_id',item.id,'account_id',item.account_id,'user_id',item.user_id,
      'contact_id',item.contact_id,'conversation_id',item.conversation_id,'node_key',item.current_node_key,
      'transition_seq',item.transition_seq+case when action='close' then 1 else 0 end,
      'action',action,'text',output_text,'activity_at',activity,'vars',item.vars,'node_type',item.node_type,
      'collection_token',item.collection_token,'done_label',item.config->>'done_label');
    action_count:=action_count+1;
    exit when action_count>=least(p_limit,500);
  end loop;
end $$;


revoke all on function public.claim_flow_inactivity(timestamptz,integer) from public,anon,authenticated;
grant execute on function public.claim_flow_inactivity(timestamptz,integer) to service_role;
