-- MaxPay Pro — Secure Supabase Schema with Auth + Row Level Security (RLS)
-- Run this complete script in Supabase Dashboard -> SQL Editor (Project: lepeniecsgsxvezaljcc)
-- Works with server-side Phone + Password authentication (no email confirmation required).

create table if not exists public.maxpay_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone text unique not null,
  agent_id text unique not null,
  upi_id text not null default '',
  invite_code text unique not null,
  invited_by text not null default '',
  balance numeric(12, 2) not null default 0,
  today_profit numeric(12, 2) not null default 0,
  total_profit numeric(12, 2) not null default 0,
  base_reward_pct numeric(5, 2) not null default 3.5,
  auto_selling boolean not null default false,
  sell_faster_enabled boolean not null default false,
  min_order_size integer not null default 100,
  max_order_size integer not null default 100000,
  spent_total numeric(12, 2) not null default 0,
  bonus_total numeric(12, 2) not null default 0,
  daily_buy_progress numeric(12, 2) not null default 0,
  team_count integer not null default 0,
  total_team_commission numeric(12, 2) not null default 0,
  today_direct_buy numeric(12, 2) not null default 0,
  today_direct_usdt numeric(12, 2) not null default 0,
  yesterday_team_commission numeric(12, 2) not null default 0,
  today_team_commission numeric(12, 2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.maxpay_orders (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  agent_id text not null,
  type text not null check (type in ('buy', 'sell', 'transfer')),
  channel text not null,
  amount numeric(12, 2) not null check (amount > 0),
  reward_pct numeric(5, 2) not null default 0,
  bonus_earned numeric(12, 2) not null default 0,
  status text not null check (status in ('Completed', 'Pending', 'Cancelled')),
  date_time text not null,
  upi_id text,
  target_agent_id text,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.maxpay_linked_upis (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  agent_id text not null,
  upi_id text not null,
  channel_type text not null check (channel_type in ('buy', 'sell')),
  label text not null,
  partner_id text,
  active boolean not null default true,
  added_at text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.maxpay_team_members (
  id text primary key,
  referrer_user_id uuid not null references auth.users(id) on delete cascade,
  referred_user_id uuid references auth.users(id) on delete set null,
  agent_id text not null,
  phone_masked text not null,
  joined_at text not null,
  today_buy numeric(12, 2) not null default 0,
  commission_earned numeric(12, 2) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_maxpay_orders_user_id on public.maxpay_orders(user_id, created_at desc);
create index if not exists idx_maxpay_linked_upis_user_id on public.maxpay_linked_upis(user_id, created_at desc);
create index if not exists idx_maxpay_team_referrer on public.maxpay_team_members(referrer_user_id, created_at desc);

-- Enable Row Level Security (Strict Per-User Isolation)
alter table public.maxpay_accounts enable row level security;
alter table public.maxpay_orders enable row level security;
alter table public.maxpay_linked_upis enable row level security;
alter table public.maxpay_team_members enable row level security;

-- Drop any legacy permissive policies if previously applied
drop policy if exists "Allow maxpay_accounts access" on public.maxpay_accounts;
drop policy if exists "Allow maxpay_orders access" on public.maxpay_orders;
drop policy if exists "Allow maxpay_linked_upis access" on public.maxpay_linked_upis;
drop policy if exists "Allow maxpay_team_members access" on public.maxpay_team_members;

-- Per-user policies for maxpay_accounts
drop policy if exists "Users select own account" on public.maxpay_accounts;
create policy "Users select own account"
  on public.maxpay_accounts for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users insert own account" on public.maxpay_accounts;
create policy "Users insert own account"
  on public.maxpay_accounts for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users update own account" on public.maxpay_accounts;
create policy "Users update own account"
  on public.maxpay_accounts for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Per-user policies for maxpay_orders
drop policy if exists "Users select own orders" on public.maxpay_orders;
create policy "Users select own orders"
  on public.maxpay_orders for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users insert own orders" on public.maxpay_orders;
create policy "Users insert own orders"
  on public.maxpay_orders for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users update own orders" on public.maxpay_orders;
create policy "Users update own orders"
  on public.maxpay_orders for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own orders" on public.maxpay_orders;
create policy "Users delete own orders"
  on public.maxpay_orders for delete to authenticated
  using (auth.uid() = user_id);

-- Per-user policies for maxpay_linked_upis
drop policy if exists "Users select own upis" on public.maxpay_linked_upis;
create policy "Users select own upis"
  on public.maxpay_linked_upis for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users insert own upis" on public.maxpay_linked_upis;
create policy "Users insert own upis"
  on public.maxpay_linked_upis for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users update own upis" on public.maxpay_linked_upis;
create policy "Users update own upis"
  on public.maxpay_linked_upis for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own upis" on public.maxpay_linked_upis;
create policy "Users delete own upis"
  on public.maxpay_linked_upis for delete to authenticated
  using (auth.uid() = user_id);

-- Per-user policies for maxpay_team_members
drop policy if exists "Referrers select own team" on public.maxpay_team_members;
create policy "Referrers select own team"
  on public.maxpay_team_members for select to authenticated
  using (auth.uid() = referrer_user_id);

drop policy if exists "Referrers insert own team" on public.maxpay_team_members;
create policy "Referrers insert own team"
  on public.maxpay_team_members for insert to authenticated
  with check (auth.uid() = referrer_user_id);

drop policy if exists "Referrers delete own team" on public.maxpay_team_members;
create policy "Referrers delete own team"
  on public.maxpay_team_members for delete to authenticated
  using (auth.uid() = referrer_user_id);

-- Secure RPC to record a real referral when a new user signs up with an invite code
create or replace function public.register_referral(
  p_invite_code text,
  p_new_agent_id text,
  p_new_phone text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_referrer_id uuid;
  v_masked text;
begin
  if auth.uid() is null or coalesce(trim(p_invite_code), '') = '' then
    return;
  end if;

  select user_id into v_referrer_id
  from public.maxpay_accounts
  where invite_code = trim(p_invite_code)
    and user_id <> auth.uid()
  limit 1;

  if v_referrer_id is null then
    return;
  end if;

  v_masked := left(p_new_phone, 2) || '****' || right(p_new_phone, 4);

  insert into public.maxpay_team_members (
    id,
    referrer_user_id,
    referred_user_id,
    agent_id,
    phone_masked,
    joined_at,
    today_buy,
    commission_earned
  )
  values (
    'TM-' || extract(epoch from now())::bigint::text || '-' || substr(auth.uid()::text, 1, 4),
    v_referrer_id,
    auth.uid(),
    p_new_agent_id,
    v_masked,
    to_char(now(), 'YYYY-MM-DD'),
    0,
    0
  )
  on conflict (id) do nothing;

  update public.maxpay_accounts
  set team_count = team_count + 1,
      updated_at = now()
  where user_id = v_referrer_id;
end;
$$;

revoke all on function public.register_referral(text, text, text) from public;
grant execute on function public.register_referral(text, text, text) to authenticated;
