-- Meta may return Brazilian mobile wa_ids without the added ninth digit.
-- Identity comparison only: never rewrite the phone used for delivery.
create or replace function public.contact_phone_identity(phone text)
returns text language sql immutable strict parallel safe
set search_path = public
as $$
  select regexp_replace(regexp_replace(phone, '[^0-9]', '', 'g'),
    '^(55[1-9][0-9])9([6-9][0-9]{7})$', '\1\2');
$$;

-- Deliberately no FKs: retain the original records after an audited merge.
create table if not exists public.contact_identity_merge_audit (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  kept_contact_id uuid not null,
  removed_contact_id uuid not null,
  created_at timestamptz not null default now(),
  snapshot jsonb not null
);
alter table public.contact_identity_merge_audit enable row level security;
revoke all on public.contact_identity_merge_audit from anon, authenticated;
grant select, insert on public.contact_identity_merge_audit to service_role;

-- Administrative repair only. Explicit pair, same tenant and identity, no
-- conflicting Meta IDs. Any child unique conflict aborts the entire merge;
-- never silently delete messages, tags, field values, or active flow runs.
create or replace function public.merge_contact_phone_alias(p_keep uuid, p_remove uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  kept contacts%rowtype;
  removed contacts%rowtype;
  target conversations%rowtype;
  source conversations%rowtype;
  ref record;
  saved_conversations jsonb;
begin
  if p_keep = p_remove then raise exception 'Choose two different contacts'; end if;
  -- Short administrative transaction; block new aliases while repairing.
  lock table public.contacts in share row exclusive mode;
  select * into strict kept from contacts where id = p_keep for update;
  select * into strict removed from contacts where id = p_remove for update;
  if kept.account_id <> removed.account_id
    or coalesce(contact_phone_identity(kept.phone), '') = ''
    or contact_phone_identity(kept.phone) is distinct from contact_phone_identity(removed.phone)
    or (nullif(kept.wa_user_id, '') is not null
      and nullif(removed.wa_user_id, '') is not null
      and kept.wa_user_id <> removed.wa_user_id) then
    raise exception 'Contacts do not have a verified compatible identity';
  end if;

  perform 1 from conversations where contact_id in (p_keep, p_remove) order by id for update;
  select jsonb_agg(to_jsonb(c)) into saved_conversations
    from conversations c where contact_id in (p_keep, p_remove);
  insert into contact_identity_merge_audit(account_id, kept_contact_id, removed_contact_id, snapshot)
    values (kept.account_id, p_keep, p_remove,
      jsonb_build_object('kept', to_jsonb(kept), 'removed', to_jsonb(removed),
        'conversations', coalesce(saved_conversations, '[]'::jsonb)));

  select * into target from conversations where contact_id = p_keep;
  select * into source from conversations where contact_id = p_remove;
  if source.id is not null and target.id is not null then
    -- Move every referencing table, including future FK additions. A unique
    -- message_id collision raises an error instead of discarding either row.
    for ref in
      select distinct ns.nspname, rel.relname, att.attname
      from pg_constraint fk
      join pg_class rel on rel.oid = fk.conrelid
      join pg_namespace ns on ns.oid = rel.relnamespace
      cross join lateral unnest(fk.conkey, fk.confkey) cols(local_att, foreign_att)
      join pg_attribute att on att.attrelid = fk.conrelid and att.attnum = cols.local_att
      join pg_attribute referenced on referenced.attrelid = fk.confrelid and referenced.attnum = cols.foreign_att
      where fk.contype = 'f' and fk.confrelid = 'public.conversations'::regclass
        and referenced.attname = 'id'
    loop
      execute format('update %I.%I set %I = $1 where %I = $2',
        ref.nspname, ref.relname, ref.attname, ref.attname) using target.id, source.id;
    end loop;
    update conversations set
      unread_count = coalesce(target.unread_count, 0) + coalesce(source.unread_count, 0),
      first_inbound_at = least(target.first_inbound_at, source.first_inbound_at),
      last_inbound_at = greatest(target.last_inbound_at, source.last_inbound_at),
      last_reply_at = greatest(target.last_reply_at, source.last_reply_at),
      last_message_at = greatest(target.last_message_at, source.last_message_at),
      last_message_text = case when source.last_message_at > target.last_message_at
        or target.last_message_at is null then source.last_message_text else target.last_message_text end
    where id = target.id;
    delete from conversations where id = source.id;
  end if;

  for ref in
    select distinct ns.nspname, rel.relname, att.attname
    from pg_constraint fk
    join pg_class rel on rel.oid = fk.conrelid
    join pg_namespace ns on ns.oid = rel.relnamespace
    cross join lateral unnest(fk.conkey, fk.confkey) cols(local_att, foreign_att)
    join pg_attribute att on att.attrelid = fk.conrelid and att.attnum = cols.local_att
    join pg_attribute referenced on referenced.attrelid = fk.confrelid and referenced.attnum = cols.foreign_att
    where fk.contype = 'f' and fk.confrelid = 'public.contacts'::regclass
      and referenced.attname = 'id'
  loop
    execute format('update %I.%I set %I = $1 where %I = $2',
      ref.nspname, ref.relname, ref.attname, ref.attname) using p_keep, p_remove;
  end loop;

  -- Preserve original metadata in the audit; fill only missing values.
  -- Clear removed unique Meta IDs before assigning them to the survivor.
  delete from contacts where id = p_remove;
  update contacts set
    name = coalesce(nullif(kept.name, ''), removed.name),
    email = coalesce(nullif(kept.email, ''), removed.email),
    company = coalesce(nullif(kept.company, ''), removed.company),
    avatar_url = coalesce(nullif(kept.avatar_url, ''), removed.avatar_url),
    wa_user_id = coalesce(nullif(kept.wa_user_id, ''), removed.wa_user_id),
    wa_parent_user_id = coalesce(nullif(kept.wa_parent_user_id, ''), removed.wa_parent_user_id),
    wa_username = coalesce(nullif(kept.wa_username, ''), removed.wa_username)
  where id = p_keep;
end;
$$;
revoke all on function public.merge_contact_phone_alias(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_contact_phone_alias(uuid, uuid) to service_role;

-- Existing deployments: review/merge explicit duplicate pairs before this
-- statement, in the same transaction. Fail safely if any remain.
create unique index if not exists idx_contacts_account_phone_identity
  on public.contacts(account_id, public.contact_phone_identity(phone))
  where public.contact_phone_identity(phone) <> '';
