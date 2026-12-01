-- Persist ERP history once per customer/connection. Filters read this table only.
create table public.uau_customer_attendance_cache (
  account_id uuid not null references public.accounts(id) on delete cascade,
  source_revision text not null,
  person_id integer not null check(person_id > 0),
  attendances jsonb not null default '[]' check(jsonb_typeof(attendances)='array'),
  categories jsonb not null default '{"all":[],"open":[],"closed":[]}' check(jsonb_typeof(categories)='object'),
  updated_at timestamptz,
  last_attempt_at timestamptz not null,
  failed boolean not null default false,
  primary key(account_id,source_revision,person_id)
);
alter table public.uau_customer_attendance_cache enable row level security;
revoke all on public.uau_customer_attendance_cache from public,anon,authenticated;
grant select,insert,update,delete on public.uau_customer_attendance_cache to service_role;
create index if not exists contact_uau_person_history on public.contact_uau_links(account_id,connection_revision,person_id);
create index if not exists broadcast_recipient_contact_timeline on public.broadcast_recipients(contact_id,broadcast_id);

create function public.save_uau_customer_attendances(
  p_account uuid,p_revision text,p_person integer,p_attempted_at timestamptz,
  p_attendances jsonb,p_categories jsonb
) returns void language plpgsql security definer set search_path=public as $$
begin
  if p_person is null or p_person<1 or p_attempted_at is null
    or (p_attendances is not null and (jsonb_typeof(p_attendances)<>'array' or jsonb_typeof(p_categories) is distinct from 'object')) then
    raise exception 'Histórico de atendimento inválido.';
  end if;
  -- Lock the connection so a configuration change cannot publish an old snapshot.
  perform 1 from uau_connections where account_id=p_account and revision::text=p_revision for share;
  if not found then raise exception 'A conexão UAU mudou.'; end if;
  insert into uau_customer_attendance_cache as saved(account_id,source_revision,person_id,attendances,categories,updated_at,last_attempt_at,failed)
    values(p_account,p_revision,p_person,coalesce(p_attendances,'[]'),coalesce(p_categories,'{"all":[],"open":[],"closed":[]}'),
      case when p_attendances is not null then clock_timestamp() end,p_attempted_at,p_attendances is null)
    on conflict(account_id,source_revision,person_id) do update set
      attendances=case when excluded.failed then saved.attendances else excluded.attendances end,
      categories=case when excluded.failed then saved.categories else excluded.categories end,
      updated_at=case when excluded.failed then saved.updated_at else excluded.updated_at end,
      last_attempt_at=excluded.last_attempt_at,failed=excluded.failed
    where saved.last_attempt_at<=excluded.last_attempt_at;
end; $$;
revoke all on function public.save_uau_customer_attendances(uuid,text,integer,timestamptz,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_uau_customer_attendances(uuid,text,integer,timestamptz,jsonb,jsonb) to service_role;

-- Add a visible worker phase and keep lease/progress semantics from migration 122.
create or replace function public.progress_collection_sync(p_run uuid,p_token uuid,p_phase text default null,p_total integer default null,p_metrics jsonb default '{}')
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if p_phase is not null and p_phase not in ('validating','reading','discovering','reconciling','calculating','attendances','applying') then
    raise exception 'Etapa de importação inválida.';
  end if;
  if p_total<0 or jsonb_typeof(p_metrics) is distinct from 'object' then raise exception 'Progresso inválido.'; end if;
  update collection_sync_runs set
    last_progress_at=case when p_phase is not null and phase is distinct from p_phase or p_total is not null then now() else last_progress_at end,
    phase=coalesce(p_phase,phase),total_contracts=coalesce(p_total,total_contracts),
    metrics=metrics||p_metrics,heartbeat_at=now(),
    expires_at=now()+case when origin='manual' then interval '2 minutes' else interval '20 minutes' end
    where id=p_run and lease_token=p_token and state='running' and expires_at>now();
  if not found then raise exception 'A sincronização perdeu a validade.'; end if;
  return true;
end; $$;

-- Only the authorized server supplies contract keys after checking portfolio scope.
-- Stable keyset pagination avoids missing equal-timestamp events across sources.
create function public.collection_customer_timeline(
  p_account uuid,p_revision text,p_person integer,p_contracts text[],
  p_source text default 'all',p_before timestamptz default null,p_before_id text default null,p_limit integer default 51
) returns table(id text,source text,kind text,detail jsonb,created_at timestamptz)
language sql stable security definer set search_path=public as $$
  with linked_contacts as (
    select l.contact_id from contact_uau_links l join contacts c on c.id=l.contact_id and c.account_id=l.account_id
    where l.account_id=p_account and l.connection_revision::text=p_revision and l.person_id=p_person
      and exists(select 1 from uau_connections u where u.account_id=p_account and u.revision::text=p_revision)
  ), scoped_contracts as (
    select c.contract_key,c.data from collection_contracts c where c.account_id=p_account and c.source_revision=p_revision
      and c.contract_key=any(p_contracts)
      and (p_person is null or c.data->>'customerId'=p_person::text)
  ), attendances as (
    select a from uau_customer_attendance_cache c cross join lateral jsonb_array_elements(c.attendances) a
    where c.account_id=p_account and c.source_revision=p_revision and c.person_id=p_person
  ), timeline as (
    select 'collection:'||e.id::text id,'collection'::text source,e.kind,e.detail||jsonb_build_object(
      'contract',c.contract_key,'sale',c.data->'sale','work',c.data->>'work','company',c.data->>'company') detail,e.created_at
      from collection_contract_events e join scoped_contracts c on c.contract_key=e.contract_key
      where e.account_id=p_account and e.source_revision=p_revision
    union all
    select 'uau:'||(a->>'id')||':created','uau','attendance_created',a,(a->>'createdAt')::timestamptz from attendances
    union all
    select 'uau:'||(a->>'id')||':closed','uau','attendance_closed',a,(a->>'closedAt')::timestamptz from attendances where a->>'closedAt' is not null
    union all
    select 'service:'||s.id::text,'service',s.kind,to_jsonb(s)-'account_id',s.created_at
      from conversation_service_events s join conversations c on c.id=s.conversation_id and c.account_id=s.account_id
      join linked_contacts l on l.contact_id=c.contact_id where s.account_id=p_account
    union all
    select 'message:'||m.id::text,'message',case when m.sender_type='customer' then 'message_received' else 'message_sent' end,
      jsonb_build_object('text',m.content_text,'contentType',m.content_type,'template',m.template_name,'status',m.status,'conversationId',c.id,'senderType',m.sender_type),m.created_at
      from messages m join conversations c on c.id=m.conversation_id join linked_contacts l on l.contact_id=c.contact_id
      where c.account_id=p_account and not exists(
        select 1 from broadcast_recipients r join broadcasts b on b.id=r.broadcast_id and b.account_id=p_account
        where r.contact_id=c.contact_id and r.whatsapp_message_id=m.message_id)
    union all
    select 'broadcast:'||r.id::text||':'||event.kind,'broadcast',event.kind,
      jsonb_build_object('name',b.name,'template',b.template_name,'broadcastId',b.id,'campaignId',b.campaign_id,
        'status',r.status,'dispatchState',r.dispatch_state),event.at
      from broadcast_recipients r join broadcasts b on b.id=r.broadcast_id join linked_contacts l on l.contact_id=r.contact_id
      cross join lateral (values
        ('broadcast_accepted',coalesce(r.accepted_at,r.sent_at)),
        ('broadcast_delivered',r.delivered_at),('broadcast_read',r.read_at),('broadcast_replied',r.replied_at)
      ) event(kind,at) where b.account_id=p_account and event.at is not null
    union all
    select 'note:'||n.id::text,'note','note_created',jsonb_build_object('text',n.note_text),n.created_at
      from contact_notes n join linked_contacts l on l.contact_id=n.contact_id
  ) select t.id,t.source,t.kind,t.detail,t.created_at from timeline t
    where (p_source='all' or t.source=p_source) and t.created_at is not null
      and (p_before is null or (t.created_at,t.id)<(p_before,coalesce(p_before_id,'')))
    order by t.created_at desc,t.id desc limit greatest(1,least(p_limit,101));
$$;
revoke all on function public.collection_customer_timeline(uuid,text,integer,text[],text,timestamptz,text,integer) from public,anon,authenticated;
grant execute on function public.collection_customer_timeline(uuid,text,integer,text[],text,timestamptz,text,integer) to service_role;
