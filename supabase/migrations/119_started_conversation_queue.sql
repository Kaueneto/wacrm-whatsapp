-- Opening a contact from the portfolio prepares a thread without starting
-- service. A first inbound/outbound message makes it eligible automatically.
-- Keep existing contacts/threads/links: no deletion or client cleanup race.
create or replace view public.started_conversations
with (security_invoker = true) as
select * from public.conversations
where last_message_at is not null
   or last_inbound_at is not null
   or last_reply_at is not null;
revoke all on public.started_conversations from public, anon;
grant select on public.started_conversations to authenticated, service_role;

-- Reuse the existing analytics bodies and their tenant/department/role
-- guards. Change only their conversation source, avoiding a second copy
-- of hundreds of lines of metrics SQL. Wrappers and grants stay intact.
do $$
declare
  signature text;
  original text;
  updated text;
begin
  foreach signature in array array[
    'public.dashboard_admin_overview_data(integer,text)',
    'public.supervisor_dashboard_metrics(integer,text)'
  ] loop
    original := pg_get_functiondef(signature::regprocedure);
    updated := regexp_replace(original,
      '\m(FROM|JOIN)\s+(public\.)?conversations\M',
      '\1 public.started_conversations', 'gi');
    if updated = original then
      raise exception 'Expected conversation source not found in %', signature;
    end if;
    execute updated;
  end loop;
end;
$$;
