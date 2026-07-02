-- Only run this if 0001_init.sql failed partway and you want a clean slate
-- before re-running it. Safe to run even if nothing exists yet.
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();
drop function if exists public.is_admin();
drop table if exists public.role_models;
drop table if exists public.usage_log;
drop table if exists public.profiles;
