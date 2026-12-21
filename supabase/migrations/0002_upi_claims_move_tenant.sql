-- UPI payments confirmed by reference number, and moving a tenant between beds.
--
-- Tenants pay the owner's UPI ID directly (no gateway, no fee), then enter the 12-digit
-- UPI reference (UTR) on their private pay link. The owner confirms each claim with one tap,
-- which records the payment. Nothing counts as paid until the owner confirms.

alter table pgs add column upi_id text check (upi_id is null or upi_id ~ '^[A-Za-z0-9._-]{2,200}@[A-Za-z0-9.-]{2,64}$');

-- each tenant's private pay link; replaced by the owner if it leaks
alter table tenants add column pay_token text unique default encode(extensions.gen_random_bytes(12), 'hex');
update tenants set pay_token = encode(extensions.gen_random_bytes(12), 'hex') where pay_token is null;

alter table payments add column utr text check (utr is null or utr ~ '^\d{12}$');
create unique index payments_utr_once on payments (utr) where utr is not null;

create table payment_claims (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references pgs(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  amount int not null check (amount between 1 and 1000000),
  utr text not null check (utr ~ '^\d{12}$'),
  paid_on date not null,
  status text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  payment_id uuid references payments(id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
-- the same UTR can't be claimed twice (unless the owner rejected the earlier claim)
create unique index payment_claims_utr_once on payment_claims (utr) where status <> 'rejected';
create index on payment_claims (pg_id, status);

alter table payment_claims enable row level security;
create policy own_read on payment_claims for select to authenticated using (owns_pg(pg_id));
create policy own_update on payment_claims for update to authenticated using (owns_pg(pg_id)) with check (owns_pg(pg_id));

-- ---------- tenant pay link (public, token-checked) ----------
-- What the pay page needs to work out dues with src/lib/rent.ts. Nothing for an unknown token
-- or for a tenant who left more than 60 days ago.
create function get_pay_info(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', t.name, 'pg_name', p.name, 'upi_id', p.upi_id,
    'room', r.name, 'bed', b.label,
    'join', t.join_date, 'leave', t.leave_date, 'plan', t.plan, 'rent', t.rent, 'rate', t.rate,
    'payments', coalesce((select jsonb_agg(jsonb_build_object('month', y.month, 'amount', y.amount)) from payments y where y.tenant_id = t.id), '[]'),
    'pending', coalesce((select jsonb_agg(jsonb_build_object('month', c.month, 'amount', c.amount, 'utr', c.utr) order by c.created_at)
                         from payment_claims c where c.tenant_id = t.id and c.status = 'pending'), '[]'))
  from tenants t join pgs p on p.id = t.pg_id
  left join beds b on b.id = t.bed_id left join rooms r on r.id = b.room_id
  where p_token is not null and t.pay_token = p_token
    and (t.leave_date is null or t.leave_date > current_date - 60)
$$;

create function submit_payment_claim(p_token text, p_month text, p_amount int, p_utr text, p_paid_on date)
returns void
language plpgsql security definer set search_path = public as $$
declare t tenants;
begin
  select * into t from tenants where p_token is not null and pay_token = p_token for update;
  if t.id is null or (t.leave_date is not null and t.leave_date <= current_date - 60) then
    raise exception 'This payment link is not active' using errcode = 'P0001';
  end if;
  if (select count(*) from payment_claims where tenant_id = t.id and status = 'pending') >= 5 then
    raise exception 'You have 5 payments waiting for the owner. Please wait for them to be confirmed.' using errcode = 'P0001';
  end if;
  if p_paid_on > current_date + 1 or p_paid_on < current_date - 90 then
    raise exception 'Payment date must be within the last 90 days' using errcode = 'P0001';
  end if;
  if exists (select 1 from payment_claims where utr = p_utr and status <> 'rejected')
     or exists (select 1 from payments where utr = p_utr) then
    raise exception 'This UPI reference number was already used' using errcode = 'P0001';
  end if;
  insert into payment_claims (pg_id, tenant_id, month, amount, utr, paid_on)
  values (t.pg_id, t.id, p_month, p_amount, p_utr, p_paid_on);
end $$;

-- ---------- owner actions ----------
create function confirm_payment_claim(p_claim uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare c payment_claims; v_pay uuid;
begin
  select * into c from payment_claims where id = p_claim for update;
  if c.id is null or not owns_pg(c.pg_id) then raise exception 'Payment not found' using errcode = 'P0001'; end if;
  if c.status <> 'pending' then raise exception 'This payment was already handled' using errcode = 'P0001'; end if;
  insert into payments (tenant_id, month, amount, method, paid_on, utr)
  values (c.tenant_id, c.month, c.amount, 'upi', c.paid_on, c.utr) returning id into v_pay;
  update payment_claims set status = 'confirmed', payment_id = v_pay, decided_at = now() where id = c.id;
  return v_pay;
end $$;

-- Move a current tenant to another vacant bed of the same PG (any room).
-- Both beds are locked in a fixed order so two moves at once can't fill one bed twice.
-- Rent and plan stay as they are; the owner edits them separately if the new bed costs more.
create function move_tenant(p_tenant uuid, p_bed uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tenants;
begin
  select * into t from tenants where id = p_tenant for update;
  if t.id is null or not owns_pg(t.pg_id) then raise exception 'Tenant not found' using errcode = 'P0001'; end if;
  if t.leave_date is not null and t.leave_date <= current_date then raise exception 'This tenant has left' using errcode = 'P0001'; end if;
  if bed_pg(p_bed) is distinct from t.pg_id then raise exception 'That bed is not in your PG' using errcode = 'P0001'; end if;
  if t.bed_id = p_bed then raise exception 'The tenant is already in that bed' using errcode = 'P0001'; end if;
  perform 1 from beds where id in (p_bed, t.bed_id) order by id for update;
  if bed_occupied(p_bed) then raise exception 'That bed is already occupied' using errcode = 'P0001'; end if;
  update tenants set bed_id = p_bed where id = t.id;
  -- the old bed is free now and the new one is taken: both get fresh sign-up QRs
  update beds set signup_token = encode(extensions.gen_random_bytes(12), 'hex') where id in (p_bed, t.bed_id);
  -- sign-up requests waiting on the new bed can no longer be approved
  update signup_requests set status = 'rejected', decided_at = now() where bed_id = p_bed and status = 'pending';
end $$;

revoke all on function get_pay_info(text), submit_payment_claim(text,text,int,text,date) from public;
grant execute on function get_pay_info(text), submit_payment_claim(text,text,int,text,date) to anon, authenticated;
revoke all on function confirm_payment_claim(uuid), move_tenant(uuid,uuid) from public, anon;
grant execute on function confirm_payment_claim(uuid), move_tenant(uuid,uuid) to authenticated;
