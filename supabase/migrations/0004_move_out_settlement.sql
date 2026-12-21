-- Move-out settlement: when a tenant leaves, the owner settles the deposit against unpaid rent
-- and any deductions, and gets a refund receipt.
--
--   rent owed  = rent charged up to the leaving date (worked out by src/lib/rent.ts) - all payments
--   rent dues  = rent owed - anything the owner waives
--   refund     = deposit + rent paid ahead - rent dues - deductions   (negative: the tenant still owes)
--
-- Settling writes the part of the dues covered by the deposit (method 'deposit') and the waived part
-- (method 'waived') as payments, so the rent ledger shows the tenant as settled. Deleting a settlement
-- removes those payments again. Every row carries pg_id, so an owner with several PGs keeps them apart.

alter table payments drop constraint payments_method_check;
alter table payments add constraint payments_method_check check (method in ('upi','cash','bank','other','deposit','waived'));

create table settlements (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references pgs(id) on delete cascade,
  tenant_id uuid not null unique references tenants(id) on delete cascade,
  leave_date date not null,
  deposit int not null check (deposit >= 0),
  rent_charged int not null check (rent_charged >= 0),   -- snapshot for the receipt
  rent_paid int not null check (rent_paid >= 0),         -- payments before settling
  waived int not null default 0 check (waived >= 0),
  deductions int not null default 0 check (deductions >= 0),
  deduction_note text check (deduction_note is null or char_length(deduction_note) <= 300),
  refund int not null,
  refund_method text check (refund_method in ('upi','cash','bank','other')),
  refunded_on date,
  created_at timestamptz not null default now()
);
create index on settlements (pg_id, created_at);

alter table payments add column settlement_id uuid references settlements(id) on delete cascade;

-- Owners write payments only through these columns, so they can't attach a payment to a settlement.
revoke insert, update on payments from anon, authenticated;
grant insert (tenant_id, month, amount, method, paid_on, utr) on payments to authenticated;
grant update (month, amount, method, paid_on) on payments to authenticated;

alter table settlements enable row level security;
revoke all on settlements from anon, authenticated;
grant select, delete on settlements to authenticated;
grant update (refund_method, refunded_on) on settlements to authenticated;
create policy own_read on settlements for select to authenticated using (owns_pg(pg_id));
create policy own_delete on settlements for delete to authenticated using (owns_pg(pg_id));
create policy own_refund on settlements for update to authenticated using (owns_pg(pg_id)) with check (owns_pg(pg_id));

-- Today in India. current_date on Supabase is UTC, which is still "yesterday" until 5:30 am IST.
create function today_ist() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create function settle_move_out(p_tenant uuid, p_leave date, p_charged int, p_waived int, p_deductions int,
  p_note text, p_method text, p_refunded_on date) returns uuid
language plpgsql security definer set search_path = public as $$
declare t tenants; v_paid int; v_dues int; v_ahead int; v_refund int; v_id uuid; v_month text; v_from_deposit int;
begin
  select * into t from tenants where id = p_tenant for update;
  if t.id is null or not owns_pg(t.pg_id) then raise exception 'Tenant not found' using errcode = 'P0001'; end if;
  if exists (select 1 from settlements where tenant_id = t.id) then raise exception 'This tenant is already settled' using errcode = 'P0001'; end if;
  if p_leave is null or p_leave <= t.join_date then raise exception 'Leaving date must be after the joining date' using errcode = 'P0001'; end if;
  if p_leave > today_ist() + 60 then raise exception 'Leaving date must be within the next 60 days' using errcode = 'P0001'; end if;
  if coalesce(p_charged, -1) < 0 or coalesce(p_waived, 0) < 0 or coalesce(p_deductions, 0) < 0 then
    raise exception 'Amounts cannot be negative' using errcode = 'P0001';
  end if;
  if p_method is not null and p_method not in ('upi','cash','bank','other') then raise exception 'Unknown refund method' using errcode = 'P0001'; end if;

  select coalesce(sum(amount), 0) into v_paid from payments where tenant_id = t.id;
  v_dues := greatest(0, p_charged - v_paid);
  if coalesce(p_waived, 0) > v_dues then raise exception 'You can waive at most the rent still owed' using errcode = 'P0001'; end if;
  v_dues := v_dues - coalesce(p_waived, 0);
  v_ahead := greatest(0, v_paid - p_charged);
  v_refund := t.deposit + v_ahead - v_dues - coalesce(p_deductions, 0);

  insert into settlements (pg_id, tenant_id, leave_date, deposit, rent_charged, rent_paid, waived, deductions, deduction_note,
    refund, refund_method, refunded_on)
  values (t.pg_id, t.id, p_leave, t.deposit, p_charged, v_paid, coalesce(p_waived, 0), coalesce(p_deductions, 0),
    nullif(trim(p_note), ''), v_refund, p_method, case when p_method is not null then coalesce(p_refunded_on, today_ist()) end)
  returning id into v_id;

  -- the last month stayed (the leaving day itself is not charged)
  v_month := to_char(p_leave - 1, 'YYYY-MM');
  v_from_deposit := least(t.deposit, v_dues);
  if v_from_deposit > 0 then
    insert into payments (tenant_id, month, amount, method, paid_on, settlement_id) values (t.id, v_month, v_from_deposit, 'deposit', today_ist(), v_id);
  end if;
  if coalesce(p_waived, 0) > 0 then
    insert into payments (tenant_id, month, amount, method, paid_on, settlement_id) values (t.id, v_month, p_waived, 'waived', today_ist(), v_id);
  end if;

  update tenants set leave_date = p_leave where id = t.id;
  if t.bed_id is not null then
    update beds set signup_token = encode(extensions.gen_random_bytes(12), 'hex') where id = t.bed_id;
  end if;
  return v_id;
end $$;

revoke all on function settle_move_out(uuid,date,int,int,int,text,text,date) from public, anon;
grant execute on function settle_move_out(uuid,date,int,int,int,text,text,date) to authenticated;
grant execute on function today_ist() to anon, authenticated;
