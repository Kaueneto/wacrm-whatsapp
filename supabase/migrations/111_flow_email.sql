create table public.email_connections (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  sender_email text not null,
  sender_name text not null,
  api_key_encrypted text not null,
  updated_at timestamptz not null default now()
);
create unique index flow_runs_email_account_key on public.flow_runs(id, account_id);
create table public.flow_email_deliveries (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  flow_run_id uuid not null,
  node_key text not null,
  state text not null check (state in ('processing','accepted','rejected','uncertain')),
  provider_message_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(flow_run_id, node_key),
  foreign key(flow_run_id, account_id) references public.flow_runs(id, account_id) on delete cascade
);
alter table public.email_connections enable row level security;
alter table public.flow_email_deliveries enable row level security;
revoke all on public.email_connections, public.flow_email_deliveries from public, anon, authenticated;
grant select, insert, update, delete on public.email_connections, public.flow_email_deliveries to service_role;

alter table public.flow_nodes drop constraint flow_nodes_node_type_check;
alter table public.flow_nodes add constraint flow_nodes_node_type_check check (node_type in (
  'start','send_message','send_buttons','send_list','send_media','collect_input','collect_file',
  'send_email','condition','set_tag','handoff','http_fetch','ai_assistant','end'
));
