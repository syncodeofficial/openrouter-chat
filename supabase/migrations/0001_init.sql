-- ============================================================
-- Private Chat — schema, RLS, governance
-- Run this in the Supabase SQL editor (or via the CLI migration).
-- ============================================================

-- ------------------------------------------------------------
-- 1. Tables first (functions below reference them, so order matters:
--    a `language sql` function is validated against real objects at
--    CREATE FUNCTION time, not just when it's called).
-- ------------------------------------------------------------

create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  role        text not null default 'member' check (role in ('admin', 'member')),
  daily_limit int  not null default 200,   -- max requests / 24h
  rpm_limit   int  not null default 15,    -- max requests / minute (keep < 20)
  created_at  timestamptz not null default now()
);

create table if not exists public.usage_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  model_id   text not null,
  created_at timestamptz not null default now()
);

create index if not exists usage_log_user_time_idx
  on public.usage_log (user_id, created_at desc);

create table if not exists public.role_models (
  role     text not null,
  model_id text not null,
  primary key (role, model_id)
);

-- ------------------------------------------------------------
-- 2. Helper: check admin without recursive RLS on profiles.
--    SECURITY DEFINER lets it bypass RLS on the inner read.
--    Now safe to create — public.profiles already exists.
-- ------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- ------------------------------------------------------------
-- 3. RLS + policies
-- ------------------------------------------------------------

alter table public.profiles enable row level security;

drop policy if exists "own profile read" on public.profiles;
create policy "own profile read" on public.profiles
  for select using (auth.uid() = id or public.is_admin());

drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles
  for update using (public.is_admin()) with check (public.is_admin());

alter table public.usage_log enable row level security;

drop policy if exists "own usage insert" on public.usage_log;
create policy "own usage insert" on public.usage_log
  for insert with check (auth.uid() = user_id);

drop policy if exists "own usage read" on public.usage_log;
create policy "own usage read" on public.usage_log
  for select using (auth.uid() = user_id or public.is_admin());

alter table public.role_models enable row level security;

drop policy if exists "authenticated read role_models" on public.role_models;
create policy "authenticated read role_models" on public.role_models
  for select using (auth.role() = 'authenticated');

drop policy if exists "admin manage role_models" on public.role_models;
create policy "admin manage role_models" on public.role_models
  for all using (public.is_admin()) with check (public.is_admin());

-- ------------------------------------------------------------
-- 4. Auto-create a profile when a user signs up
-- ------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- After your first signup, promote yourself to admin:
--   update public.profiles set role = 'admin' where email = 'you@example.com';
--
-- Example: restrict 'member' to two models only:
--   insert into public.role_models (role, model_id) values
--     ('member', 'meta-llama/llama-3.3-70b-instruct:free'),
--     ('member', 'deepseek/deepseek-r1:free');
-- ============================================================
