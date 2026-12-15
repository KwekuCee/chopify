-- ChopGate production upgrade: apply in Supabase SQL Editor.
-- Lovable does not manage this file; Lovable/database changes must be applied through Lovable's connected database.

create extension if not exists pgcrypto;

create table if not exists public.profile_consents (
  user_id uuid primary key references auth.users(id) on delete cascade,
  policy_version text not null,
  consented_at timestamptz not null default now(),
  drop_point text not null default 'Parliament House · Main gate'
);

create table if not exists public.otp_verifications (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text not null,
  otp_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  locked_until timestamptz,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_label text not null,
  revoked_at timestamptz,
  last_seen_at timestamptz not null default now()
);

create table if not exists public.partner_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_user_id uuid references auth.users(id),
  application_type text not null check (application_type in ('vendor','rider')),
  status text not null default 'submitted' check (status in ('submitted','approved','rejected','suspended')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id)
);

alter table public.vendors add column if not exists hygiene_certificate_url text;
alter table public.vendors add column if not exists hygiene_certificate_expiry date;
alter table public.vendors add column if not exists price_parity_declared_at timestamptz;
alter table public.vendors add column if not exists pause_reason text;
alter table public.vendors add column if not exists paused_until timestamptz;

create table if not exists public.menu_option_groups (
  id uuid primary key default gen_random_uuid(),
  vendor_id text not null references public.vendors(id) on delete cascade,
  menu_item_id text references public.menu_items(id) on delete cascade,
  name text not null,
  required boolean not null default false,
  max_selections integer not null default 1,
  choices jsonb not null default '[]'::jsonb
);

create table if not exists public.delivery_run_offers (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.delivery_runs(id) on delete cascade,
  rider_id uuid not null references public.riders(id) on delete cascade,
  status text not null default 'offered' check (status in ('offered','accepted','declined','expired')),
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz
);

create table if not exists public.rider_strikes (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.riders(id) on delete cascade,
  reason text not null,
  expires_at timestamptz not null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id),
  provider text not null check (provider in ('paystack','hubtel')),
  transaction_type text not null,
  provider_ref text not null,
  idempotency_key text not null unique,
  amount_pesewas integer not null check (amount_pesewas >= 0),
  status text not null default 'initiated',
  webhook_payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  whatsapp boolean not null default true,
  sms boolean not null default true,
  promotions boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.reconciliation_runs (
  id uuid primary key default gen_random_uuid(),
  run_date date not null unique,
  ledger_total_pesewas integer not null,
  settlement_total_pesewas integer not null,
  variance_pesewas integer not null,
  status text not null check (status in ('matched','mismatch','blocked')),
  created_at timestamptz not null default now()
);

create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'requested' check (status in ('requested','processing','completed','rejected')),
  reason text not null default '',
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

alter table public.support_tickets add column if not exists photo_url text;
alter table public.order_ratings add column if not exists photo_url text;

create or replace function public.auto_pause_expired_hygiene()
returns integer language plpgsql security definer set search_path = public as $$
declare changed_count integer;
begin
  update public.vendors
  set billing_status = 'paused',
      pause_reason = 'Hygiene certificate expired',
      paused_until = null
  where hygiene_certificate_expiry is not null
    and hygiene_certificate_expiry < current_date
    and billing_status <> 'paused';
  get diagnostics changed_count = row_count;
  return changed_count;
end;
$$;

alter table public.profile_consents enable row level security;
alter table public.otp_verifications enable row level security;
alter table public.user_devices enable row level security;
alter table public.partner_applications enable row level security;
alter table public.menu_option_groups enable row level security;
alter table public.delivery_run_offers enable row level security;
alter table public.rider_strikes enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.reconciliation_runs enable row level security;
alter table public.account_deletion_requests enable row level security;

drop policy if exists "Own profile consent" on public.profile_consents;
create policy "Own profile consent" on public.profile_consents for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Own devices" on public.user_devices;
create policy "Own devices" on public.user_devices for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Own notification preferences" on public.notification_preferences;
create policy "Own notification preferences" on public.notification_preferences for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Own applications" on public.partner_applications;
create policy "Own applications" on public.partner_applications for select using (applicant_user_id = auth.uid());
create policy "Create applications" on public.partner_applications for insert with check (applicant_user_id = auth.uid());

drop policy if exists "Public menu option groups" on public.menu_option_groups;
create policy "Public menu option groups" on public.menu_option_groups for select using (true);
