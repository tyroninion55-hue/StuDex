-- Run this in Supabase SQL Editor.
-- The users table was already created in the previous step.

create table if not exists public.sessions(
  token_hash text primary key,
  user_id bigint not null references public.users(id) on delete cascade,
  expires_at bigint not null
);

create table if not exists public.data(
  user_id bigint primary key references public.users(id) on delete cascade,
  json text not null,
  version integer not null,
  updated_at bigint not null
);

create table if not exists public.sms_sent(
  user_id bigint not null references public.users(id) on delete cascade,
  task_id text not null,
  slot text not null,
  sent_at bigint not null,
  primary key(user_id, task_id, slot)
);

alter table public.users enable row level security;
alter table public.sessions enable row level security;
alter table public.data enable row level security;
alter table public.sms_sent enable row level security;

-- The backend uses the Supabase service-role key, so it bypasses RLS.
-- Do not grant public read/write access to these tables.
