-- schema-v26.sql
--
-- Integration tokens: a token-based API authentication system.
-- Anyone can request a token; only the Admin approves. Approved tokens
-- grant programmatic read or read+write access to everything the holder
-- can see in the app (same RLS-equivalent scope as their browser session,
-- enforced in application code since API callers have no Supabase session).
--
-- Idempotent — safe to re-run.
-- Run in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run.

-- ── Token requests ──────────────────────────────────────────────────────

create table if not exists public.integration_token_requests (
  id            uuid primary key default gen_random_uuid(),
  requested_by  uuid not null references public.profiles(id) on delete cascade,
  name          text not null,
  access_level  text not null default 'read'
                  check (access_level in ('read', 'read_write')),
  reason        text,
  status        text not null default 'pending'
                  check (status in ('pending', 'approved', 'rejected')),
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz,
  resolved_by   uuid references public.profiles(id) on delete set null
);

alter table public.integration_token_requests enable row level security;

drop policy if exists "itr_select" on public.integration_token_requests;
create policy "itr_select" on public.integration_token_requests
  for select using (public.is_admin() or requested_by = auth.uid());

drop policy if exists "itr_insert" on public.integration_token_requests;
create policy "itr_insert" on public.integration_token_requests
  for insert with check (requested_by = auth.uid());

drop policy if exists "itr_update" on public.integration_token_requests;
create policy "itr_update" on public.integration_token_requests
  for update using (public.is_admin());

do $$ begin
  alter publication supabase_realtime add table public.integration_token_requests;
exception when duplicate_object then null; end $$;

-- ── Tokens ──────────────────────────────────────────────────────────────

create table if not exists public.integration_tokens (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles(id) on delete cascade,
  request_id      uuid references public.integration_token_requests(id) on delete set null,
  name            text not null,
  prefix          text not null,
  encrypted_token text not null,
  access_level    text not null default 'read'
                    check (access_level in ('read', 'read_write')),
  last_used_at    timestamptz,
  revoked_at      timestamptz,
  created_at      timestamptz not null default now()
);

alter table public.integration_tokens enable row level security;

-- Users see their own tokens; Admin sees all. No insert/update/delete
-- policies — all writes go through the service client in server actions.
drop policy if exists "it_select" on public.integration_tokens;
create policy "it_select" on public.integration_tokens
  for select using (public.is_admin() or user_id = auth.uid());

do $$ begin
  alter publication supabase_realtime add table public.integration_tokens;
exception when duplicate_object then null; end $$;
