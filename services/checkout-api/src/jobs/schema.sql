create table if not exists runtime_job_dispatches (
  id uuid primary key,
  run_id text,
  visibility_deadline timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists runtime_jobs (
  key text primary key,
  kind text not null check (kind in ('order', 'group-payment', 'group-checkout', 'group-settlement', 'email', 'push', 'customer-membership')),
  entity_id text not null,
  related_id text,
  due_at timestamptz not null,
  fingerprint text not null,
  generation integer not null default 1,
  dispatch_id uuid not null references runtime_job_dispatches(id),
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'blocked', 'obsolete')),
  run_id text,
  attempts integer not null default 0,
  last_error_code text,
  updated_at timestamptz not null default now()
);
create index if not exists runtime_jobs_dispatch on runtime_jobs(dispatch_id);
create index if not exists runtime_jobs_pending on runtime_jobs(due_at) where status in ('pending', 'running');

create table if not exists runtime_stripe_events (
  id text primary key,
  created_at timestamptz not null default now()
);

-- Additive extension for pre-existing deployments: no changes to pending job generations.
alter table runtime_jobs drop constraint if exists runtime_jobs_kind_check;
alter table runtime_jobs add constraint runtime_jobs_kind_check
  check (kind in ('order','group-payment','group-checkout','group-settlement','email','push','customer-membership'));
