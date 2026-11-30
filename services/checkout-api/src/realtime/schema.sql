create table if not exists realtime_revisions (
  scope_kind text not null, scope_id text not null, topic text not null,
  revision bigint not null default 1, value_hash text not null,
  primary key (scope_kind, scope_id, topic)
);
create table if not exists realtime_grants (
  subject_kind text not null, subject_id text not null,
  scope_kind text not null, scope_id text not null, topic text not null,
  primary key (subject_kind, subject_id, scope_kind, scope_id, topic)
);
