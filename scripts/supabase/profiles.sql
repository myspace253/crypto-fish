-- FishChain: per-wallet profile persistence
--
-- Run this once in the Supabase SQL editor (or via `supabase db push`)
-- before enabling cloud sync in the app. It creates a `profiles` table
-- keyed by lowercased wallet address, storing the full game-state JSON
-- blob (points, owned rods, baits, catch log, transactions, etc.) plus a
-- few denormalized columns for quick queries/leaderboards.
--
-- Security model:
--   - Anyone can SELECT/UPSERT a row, but ONLY for the wallet address
--     they claim to be — enforced by matching `wallet` against a custom
--     request header `x-wallet-address` set by the client on every
--     request (see src/lib/supabase/client.ts).
--   - This is NOT the same as Supabase Auth-based RLS (auth.uid()),
--     because the app authenticates via wallet signature, not Supabase
--     Auth. If you later add Supabase Auth (e.g. SIWE), switch these
--     policies to use auth.uid() instead.

create table if not exists public.profiles (
  wallet            text primary key,                 -- lowercased 0x... address
  points            bigint not null default 0,
  total_catches     integer not null default 0,
  state             jsonb not null default '{}'::jsonb, -- full Profile JSON (see src/lib/game/state.ts)
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Keep updated_at fresh on every write.
create or replace function public.touch_profiles_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row
  execute function public.touch_profiles_updated_at();

-- Validate wallet format defensively (lowercase 0x + 40 hex chars).
alter table public.profiles
  add constraint profiles_wallet_format
  check (wallet ~ '^0x[a-f0-9]{40}$');

alter table public.profiles enable row level security;

-- Read: a wallet can read only its own row.
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles
  for select
  using (wallet = lower(coalesce(current_setting('request.headers', true)::json->>'x-wallet-address', '')));

-- Insert: a wallet can create only its own row.
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles
  for insert
  with check (wallet = lower(coalesce(current_setting('request.headers', true)::json->>'x-wallet-address', '')));

-- Update: a wallet can update only its own row.
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles
  for update
  using (wallet = lower(coalesce(current_setting('request.headers', true)::json->>'x-wallet-address', '')))
  with check (wallet = lower(coalesce(current_setting('request.headers', true)::json->>'x-wallet-address', '')));

-- Optional: index for leaderboard-style queries.
create index if not exists profiles_points_idx on public.profiles (points desc);
