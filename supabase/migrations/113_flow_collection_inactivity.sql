alter table public.flow_runs
  add column collection_token uuid,
  add column collection_parts jsonb not null default '[]'::jsonb,
  add column idle_reminder_activity_at timestamptz,
  add column idle_reminder_attempted_at timestamptz;

alter table public.flow_nodes drop constraint flow_nodes_node_type_check;
alter table public.flow_nodes add constraint flow_nodes_node_type_check check(node_type in (
  'start','send_message','send_buttons','send_list','send_media','collect_input','collect_file',
  'collect_messages','send_email','condition','set_tag','handoff','http_fetch','ai_assistant','end'
));

create function public.begin_flow_collection(p_run uuid, p_account uuid, p_node text, p_expected text, p_seq integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r flow_runs%rowtype; cfg jsonb;
begin
  select * into r from flow_runs where id=p_run and account_id=p_account and status='active' for update;
  if not found or r.current_node_key is distinct from p_expected or r.transition_seq<>p_seq then return null; end if;
  select n.config into cfg from flow_nodes n join flows f on f.id=n.flow_id
    where n.flow_id=r.flow_id and n.node_key=p_node and n.node_type='collect_messages' and f.status='active';
  if cfg is null or coalesce(cfg->>'var_key','') !~ '^[a-zA-Z_][a-zA-Z0-9_]*$' then return null; end if;
  update flow_runs set current_node_key=p_node, collection_token=gen_random_uuid(), collection_parts='[]',
    vars=jsonb_set(coalesce(vars,'{}'),array[cfg->>'var_key'],'""'::jsonb),
    transition_seq=transition_seq+1, reprompt_count=0, last_advanced_at=clock_timestamp(),
    idle_reminder_activity_at=null, idle_reminder_attempted_at=null
    where id=p_run returning * into r;
  return to_jsonb(r);
end $$;

create function public.record_flow_collection(p_run uuid,p_account uuid,p_node text,p_token uuid,p_message text,p_text text,p_finish boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r flow_runs%rowtype; cfg jsonb; joined text; part text:=btrim(coalesce(p_text,''), E' \t\n\r');
begin
  select * into r from flow_runs where id=p_run and account_id=p_account and status='active' for update;
  if not found or r.current_node_key<>p_node or r.collection_token is distinct from p_token or p_token is null
    then return jsonb_build_object('state','lost'); end if;
  select n.config into cfg from flow_nodes n join flows f on f.id=n.flow_id
    where n.flow_id=r.flow_id and n.node_key=p_node and n.node_type='collect_messages' and f.status='active';
  if cfg is null then return jsonb_build_object('state','lost'); end if;
  if exists(select 1 from jsonb_array_elements(r.collection_parts) p where p->>'id'=p_message)
    then return jsonb_build_object('state','duplicate','run',to_jsonb(r)); end if;
  if p_finish then
    if jsonb_array_length(r.collection_parts)=0 then return jsonb_build_object('state','empty'); end if;
    update flow_runs set current_node_key=cfg->>'next_node_key', transition_seq=transition_seq+1,
      reprompt_count=0,last_advanced_at=clock_timestamp(),collection_token=null,
      idle_reminder_activity_at=null,idle_reminder_attempted_at=null
      where id=p_run returning * into r;
    insert into flow_run_events(flow_run_id,node_key,event_type,payload)
      values(p_run,p_node,'reply_received',jsonb_build_object('meta_message_id',p_message,'reply_kind','collection_finished'));
    return jsonb_build_object('state','finished','run',to_jsonb(r));
  end if;
  if part='' or p_message is null then return jsonb_build_object('state','empty'); end if;
  select string_agg(p->>'text', E'\n' order by ord) into joined
    from jsonb_array_elements(r.collection_parts) with ordinality as entries(p,ord);
  joined:=concat_ws(E'\n',joined,part);
  if jsonb_array_length(r.collection_parts)>=30 or char_length(joined)>12000
    then return jsonb_build_object('state','limit'); end if;
  update flow_runs set collection_parts=collection_parts||jsonb_build_array(jsonb_build_object('id',p_message,'text',part)),
    vars=jsonb_set(coalesce(vars,'{}'),array[cfg->>'var_key'],to_jsonb(joined)),
    transition_seq=transition_seq+1,last_advanced_at=clock_timestamp(),
    idle_reminder_activity_at=null,idle_reminder_attempted_at=null
    where id=p_run returning * into r;
  insert into flow_run_events(flow_run_id,node_key,event_type,payload)
    values(p_run,p_node,'reply_received',jsonb_build_object('meta_message_id',p_message,'reply_kind','collection_text','text_length',char_length(part)));
  return jsonb_build_object('state','saved','run',to_jsonb(r));
end $$;

create function public.valid_flow_inactivity(cfg jsonb) returns boolean
language sql immutable set search_path=public as $$
  select case when jsonb_typeof(cfg->'enabled')='boolean' and cfg->>'enabled'='true'
    and jsonb_typeof(cfg->'reminder_minutes')='number' and jsonb_typeof(cfg->'close_minutes')='number'
    and coalesce(cfg->>'reminder_minutes','') ~ '^[0-9]{1,4}$' and coalesce(cfg->>'close_minutes','') ~ '^[0-9]{1,4}$'
    and jsonb_typeof(cfg->'reminder_text')='string' and length(btrim(cfg->>'reminder_text')) between 1 and 1024
    and jsonb_typeof(cfg->'close_text')='string' and length(btrim(cfg->>'close_text')) between 1 and 1024
    then (cfg->>'reminder_minutes')::integer>=1 and (cfg->>'close_minutes')::integer>(cfg->>'reminder_minutes')::integer
      and (cfg->>'close_minutes')::integer<=1380 else false end;
$$;

create function public.claim_flow_inactivity(p_now timestamptz default now(), p_limit integer default 50)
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
      and not coalesce(c.team_queue_enabled,false) and not coalesce(c.ai_autoreply_disabled,false) and c.ai_flow_context is null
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

create or replace function public.list_timed_out_flow_runs(p_now timestamptz,p_limit integer)
returns table(id uuid,last_advanced_at timestamptz,fallback_policy jsonb)
language sql stable security definer set search_path=public as $$
  select r.id,r.last_advanced_at,f.fallback_policy from flow_runs r left join flows f on f.id=r.flow_id
  where r.status='active' and not exists(select 1 from flow_nodes n where f.status='active' and n.flow_id=r.flow_id and n.node_key=r.current_node_key
    and n.node_type in ('send_buttons','send_list','collect_input','collect_file','collect_messages') and valid_flow_inactivity(n.config->'inactivity'))
    and r.last_advanced_at<=p_now-make_interval(secs=>3600*(case when jsonb_typeof(f.fallback_policy->'on_timeout_hours')='number'
      and (f.fallback_policy->>'on_timeout_hours')::numeric>0 then least((f.fallback_policy->>'on_timeout_hours')::numeric,87600) else 24 end)::double precision)
  order by r.last_advanced_at,r.id limit greatest(p_limit,0);
$$;

revoke all on function public.begin_flow_collection(uuid,uuid,text,text,integer), public.record_flow_collection(uuid,uuid,text,uuid,text,text,boolean), public.claim_flow_inactivity(timestamptz,integer) from public,anon,authenticated;
grant execute on function public.begin_flow_collection(uuid,uuid,text,text,integer), public.record_flow_collection(uuid,uuid,text,uuid,text,text,boolean), public.claim_flow_inactivity(timestamptz,integer) to service_role;
