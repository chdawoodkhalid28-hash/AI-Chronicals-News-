-- AI Chronicals News: human team access registry
-- Apply once in Supabase SQL Editor. The service-role key is server-only.
create table if not exists public.acn_team_members (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  email text not null unique,
  role text not null check (role in ('owner','admin','editor','reporter')),
  status text not null default 'invited' check (status in ('invited','active','suspended','removed')),
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists acn_team_members_email_lower_uq
  on public.acn_team_members (lower(email));

create table if not exists public.acn_team_audit_log (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_email text not null,
  action text not null,
  target_email text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.acn_team_members enable row level security;
alter table public.acn_team_audit_log enable row level security;

-- All reads/writes go through server-side API using the Supabase service-role key.
revoke all on public.acn_team_members from anon, authenticated;
revoke all on public.acn_team_audit_log from anon, authenticated;
grant all on public.acn_team_members to service_role;
grant all on public.acn_team_audit_log to service_role;
grant usage, select on sequence public.acn_team_audit_log_id_seq to service_role;
