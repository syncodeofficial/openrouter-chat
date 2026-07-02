# Private Chat — self-hosted ChatGPT-style workspace over free OpenRouter models

A Next.js (App Router) app that gives you a controlled, multi-user chat environment
in the spirit of a nexos.ai workspace — but fully yours. Auth, roles, per-user limits,
per-role model access, and usage logging, all enforced server-side with Supabase RLS.

## What it does

- **Auth (Supabase).** Email + password sign-in. Every request is tied to a user.
- **Roles.** `admin` and `member`. Admins are unrestricted; members are governed by DB rules.
- **Per-role model access.** `role_models` table decides which models a role can use.
  No rows for a role = any free model; rows present = restricted to those IDs.
- **Per-user rate + daily limits.** Read from each user's profile, enforced against the
  `usage_log` table (per-minute stays under OpenRouter's 20 rpm free cap).
- **Key stays server-side.** The browser never sees your OpenRouter key; `/api/chat`
  proxies and streams the response.
- **Live free-model list.** `/api/models` pulls the current catalogue and filters
  `:free` / $0 models, so it survives OpenRouter rotating its free slugs.

## Setup

1. **Install**
   ```bash
   npm install
   ```

2. **Supabase project.** Create one at supabase.com. In the SQL editor, run
   `supabase/migrations/0001_init.sql`. Grab your project URL and anon key from
   Project Settings → API.

3. **OpenRouter key.** openrouter.ai → Keys. Free models work with a $0 balance.
   Free tier: 20 req/min, and 50 req/day until you've bought $10 in credits (then
   1000/day). The $10 never expires — cheapest way to lift the daily ceiling.

4. **Env**
   ```bash
   cp .env.example .env.local
   # fill OPENROUTER_API_KEY, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY
   ```

5. **Run**
   ```bash
   npm run dev        # http://localhost:3000
   ```

6. **First account.** Sign up in the UI. (For instant testing, turn off email
   confirmation in Supabase → Authentication → Providers → Email.) Then make yourself
   admin in the SQL editor:
   ```sql
   update public.profiles set role = 'admin' where email = 'you@example.com';
   ```

## Governance you can tune

- **Restrict a role's models** (SQL editor):
  ```sql
  insert into public.role_models (role, model_id) values
    ('member', 'meta-llama/llama-3.3-70b-instruct:free'),
    ('member', 'deepseek/deepseek-r1:free');
  ```
  Members now see only those two; admins still see everything free. Model IDs must
  match live OpenRouter slugs (check openrouter.ai/models, filter Price = Free).

- **Change a user's limits**:
  ```sql
  update public.profiles set daily_limit = 500, rpm_limit = 18 where email = '...';
  ```

- **Audit usage**:
  ```sql
  select user_id, model_id, created_at from public.usage_log order by created_at desc limit 50;
  ```

## Deploy

Push to GitHub, import into Vercel. Set the three required env vars (plus optional ones)
in the Vercel dashboard. Add your deployed URL under Supabase → Authentication → URL
Configuration so auth redirects resolve.

## Files

```
app/
  page.tsx              auth gate (server) → renders the chat client
  chat-client.tsx       chat UI: model picker, streaming, sign out
  login/page.tsx        sign in / sign up
  api/models/route.ts   live free-model list, filtered by the user's role
  api/chat/route.ts     streaming proxy: auth + limits + role allowlist + logging
lib/
  openrouter.ts         OpenRouter constants + free-model helpers
  supabase/server.ts    createSupabaseServerClient
  supabase/client.ts    createSupabaseBrowserClient
  supabase/middleware.ts session refresh
middleware.ts           keeps the session fresh on every request
supabase/migrations/
  0001_init.sql         tables, RLS, roles, per-role model access, signup trigger
```
