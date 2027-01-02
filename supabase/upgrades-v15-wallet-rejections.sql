-- Chopify SQL Upgrade v15: Customer Chopify Wallet, Partner Rejection Reasons & Vendor Branding Columns
-- Safe & idempotent: can be run multiple times in the Supabase SQL Editor.
-- Note: Never renames or reorders existing view columns.

-- 1. Customer Chopify Wallets (integer pesewas)
create table if not exists public.customer_wallets (
  account_id text primary key,
  balance_pesewas integer not null default 0 check (balance_pesewas >= 0),
  updated_at timestamptz not null default now()
);

-- 2. Customer Chopify Wallet Transaction Ledger (idempotent by account_id + type + reference)
create table if not exists public.customer_wallet_transactions (
  id text primary key,
  account_id text not null,
  type text not null check (type in ('deposit', 'withdrawal', 'order_payment', 'dispatch_payment', 'refund', 'adjustment')),
  amount_pesewas integer not null,
  balance_after_pesewas integer not null check (balance_after_pesewas >= 0),
  reference text not null,
  description text not null default '',
  created_at timestamptz not null default now()
);

do $$
begin
  alter table public.customer_wallet_transactions
    drop constraint if exists customer_wallet_transactions_type_check;
  alter table public.customer_wallet_transactions
    add constraint customer_wallet_transactions_type_check
    check (type in ('deposit', 'withdrawal', 'order_payment', 'dispatch_payment', 'refund', 'adjustment')) not valid;
end $$;

create unique index if not exists idx_customer_wallet_tx_idempotent
  on public.customer_wallet_transactions (account_id, type, reference);

create index if not exists idx_customer_wallet_tx_account_created
  on public.customer_wallet_transactions (account_id, created_at desc);

alter table public.customer_wallets enable row level security;
alter table public.customer_wallet_transactions enable row level security;

drop policy if exists "Customers can view own wallet" on public.customer_wallets;
create policy "Customers can view own wallet"
  on public.customer_wallets
  for select
  using (auth.uid()::text = account_id);

drop policy if exists "Customers can view own wallet transactions" on public.customer_wallet_transactions;
create policy "Customers can view own wallet transactions"
  on public.customer_wallet_transactions
  for select
  using (auth.uid()::text = account_id);

-- 3. Allow 'customer_wallet' purpose in Moolre's payment intents ledger table (legacy table name preserved to keep existing payment history)
do $$
declare
  v_con record;
begin
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public' and table_name = 'korapay_payment_intents'
  ) then
    for v_con in
      select conname
      from pg_constraint
      where conrelid = 'public.korapay_payment_intents'::regclass
        and contype = 'c'
        and (
          conname in ('korapay_payment_intents_purpose_check', 'korapay_payment_intents_scope_check')
          or pg_get_constraintdef(oid) ilike '%purpose%'
        )
    loop
      execute format(
        'alter table public.korapay_payment_intents drop constraint if exists %I',
        v_con.conname
      );
    end loop;

    alter table public.korapay_payment_intents
      add constraint korapay_payment_intents_purpose_check
      check (
        purpose in (
          'vendor_commission',
          'courier_bond',
          'courier_credit_topup',
          'courier_credit',
          'customer_order',
          'courier_tip',
          'blue_gate_fee',
          'customer_wallet'
        )
      ) not valid;

    alter table public.korapay_payment_intents
      add constraint korapay_payment_intents_scope_check
      check (
        (purpose = 'vendor_commission' and vendor_id is not null and period_start is not null and order_id is null)
        or (purpose in ('customer_order', 'courier_tip', 'blue_gate_fee') and order_id is not null and period_start is null)
        or (purpose in ('courier_bond', 'courier_credit_topup', 'courier_credit', 'customer_wallet') and vendor_id is null and period_start is null and order_id is null)
      ) not valid;
  end if;
end $$;

-- 4. Add rejection_reason, banner_url, logo_url columns safely if partner tables exist
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'vendors'
  ) then
    alter table public.vendors add column if not exists rejection_reason text;
    alter table public.vendors add column if not exists banner_url text;
    alter table public.vendors add column if not exists logo_url text;
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'couriers'
  ) then
    alter table public.couriers add column if not exists rejection_reason text;
  end if;
end $$;
