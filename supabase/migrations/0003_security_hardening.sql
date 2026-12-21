-- Security hardening found in review (2026-12-20).
--
-- 1. Owners could edit ANY column of their own signup_requests and payment_claims rows,
--    including bed_id / tenant_id. approve_signup and confirm_payment_claim run as SECURITY
--    DEFINER (they skip row level security) and trusted those columns, so an owner could point
--    their own request at another owner's bed (filling it and killing its QR) or their own claim
--    at another owner's tenant (writing a payment into that PG). Fix: owners may only change
--    status and decided_at, and only from pending to rejected. The functions also re-check that
--    the bed / tenant belongs to the same PG, so the rule holds even if a grant is loosened later.
--
-- 2. approve_signup locked the request row, then the bed. Two approvals for the same bed could
--    each hold their own request and wait for the other: Postgres broke the deadlock by killing
--    one with "deadlock detected". Fix: lock the bed first, then the request, the same order
--    move_tenant uses. The loser now gets "already decided" or "already occupied".

-- ---------- 1. owners may only reject ----------
revoke update on signup_requests, payment_claims from authenticated, anon;
grant update (status, decided_at) on signup_requests, payment_claims to authenticated;

drop policy own_update on signup_requests;
create policy own_reject on signup_requests for update to authenticated
  using (owns_pg(pg_id) and status = 'pending') with check (owns_pg(pg_id) and status = 'rejected');

drop policy own_update on payment_claims;
create policy own_reject on payment_claims for update to authenticated
  using (owns_pg(pg_id) and status = 'pending') with check (owns_pg(pg_id) and status = 'rejected');

-- ---------- 2. approve_signup: bed lock first, and the bed must be in the request's PG ----------
create or replace function approve_signup(p_request uuid, p_plan text, p_rent int, p_rate int, p_deposit int)
returns uuid
language plpgsql security definer set search_path = public as $$
declare r signup_requests; v_bed uuid; v_tenant uuid; v_leave date;
begin
  select bed_id into v_bed from signup_requests where id = p_request;
  if v_bed is null then raise exception 'Request not found' using errcode = 'P0001'; end if;
  perform 1 from beds where id = v_bed for update;          -- lock order: bed, then request
  select * into r from signup_requests where id = p_request for update;
  if r.id is null or not owns_pg(r.pg_id) then raise exception 'Request not found' using errcode = 'P0001'; end if;
  if r.bed_id is distinct from v_bed or bed_pg(r.bed_id) is distinct from r.pg_id then
    raise exception 'Request not found' using errcode = 'P0001';
  end if;
  if r.status <> 'pending' then raise exception 'This request was already decided' using errcode = 'P0001'; end if;
  if bed_occupied(r.bed_id) then raise exception 'That bed is already occupied' using errcode = 'P0001'; end if;
  if p_plan not in ('monthly','cycle','prorated','daily') then raise exception 'Unknown rent plan' using errcode = 'P0001'; end if;
  if r.stay = 'short' and p_plan = 'daily' then v_leave := r.join_date + r.days; end if;

  insert into tenants (pg_id, bed_id, name, phone, email, id_type, id_last4, occupation, org, address,
    emergency_name, emergency_phone, join_date, leave_date, plan, rent, rate, deposit)
  values (r.pg_id, r.bed_id, r.name, r.phone, r.email, r.id_type, r.id_last4, r.occupation, r.org, r.address,
    r.emergency_name, r.emergency_phone, r.join_date, v_leave, p_plan,
    greatest(coalesce(p_rent, 0), 0), greatest(coalesce(p_rate, 0), 0), greatest(coalesce(p_deposit, 0), 0))
  returning id into v_tenant;

  update signup_requests set status = 'approved', tenant_id = v_tenant, decided_at = now() where id = r.id;
  update signup_requests set status = 'rejected', decided_at = now()
    where bed_id = r.bed_id and status = 'pending' and id <> r.id;
  update beds set signup_token = encode(extensions.gen_random_bytes(12), 'hex') where id = r.bed_id;
  return v_tenant;
end $$;

-- ---------- confirm_payment_claim: the tenant must be in the claim's PG ----------
create or replace function confirm_payment_claim(p_claim uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare c payment_claims; v_pay uuid;
begin
  select * into c from payment_claims where id = p_claim for update;
  if c.id is null or not owns_pg(c.pg_id)
     or not exists (select 1 from tenants where id = c.tenant_id and pg_id = c.pg_id) then
    raise exception 'Payment not found' using errcode = 'P0001';
  end if;
  if c.status <> 'pending' then raise exception 'This payment was already handled' using errcode = 'P0001'; end if;
  insert into payments (tenant_id, month, amount, method, paid_on, utr)
  values (c.tenant_id, c.month, c.amount, 'upi', c.paid_on, c.utr) returning id into v_pay;
  update payment_claims set status = 'confirmed', payment_id = v_pay, decided_at = now() where id = c.id;
  return v_pay;
end $$;

-- create or replace keeps existing grants; restated so this file reads on its own
revoke all on function approve_signup(uuid,text,int,int,int), confirm_payment_claim(uuid) from public, anon;
grant execute on function approve_signup(uuid,text,int,int,int), confirm_payment_claim(uuid) to authenticated;
