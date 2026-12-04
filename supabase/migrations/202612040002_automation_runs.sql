create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  job_name text not null check (job_name in ('newsroom', 'production', 'engineering')),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed', 'skipped')),
  scheduled_at timestamptz not null,
  started_at timestamptz,
  finished_at timestamptz,
  idempotency_key text not null unique,
  source text not null default 'github-actions',
  metadata jsonb not null default '{}'::jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists automation_runs_created_at_idx
  on public.automation_runs (created_at desc);

create index if not exists automation_runs_job_status_idx
  on public.automation_runs (job_name, status, created_at desc);

alter table public.automation_runs enable row level security;

revoke all on table public.automation_runs from anon, authenticated;
grant all on table public.automation_runs to service_role;

comment on table public.automation_runs is
  'Private scheduler queue and run history. Jobs remain queued until a separately authorized worker executes them; publishing is not performed here.';
