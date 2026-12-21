-- Tenant login: phone number + a 6-digit PIN that the owner sets. Free (no SMS, no email).
-- The PIN is stored only as a bcrypt hash in a table nobody can read directly. Logging in hands back the
-- tenant's existing pay_token, which the app keeps in an http-only cookie, so every tenant-side RPC
-- (get_pay_info, submit_payment_claim, submit_ticket, get_my_tickets) keeps working unchanged and a tenant
-- still sees only their own data. The owner's "New link" button changes pay_token, which also signs the
-- tenant out of every device.
--
-- Guessing limits, kept in the database so calling the RPC directly can't skip them:
--   every 5 wrong PINs  -> that tenant's login is locked for 15 minutes
--   20 wrong PINs total -> locked until the owner sets a new PIN
-- With 6 digits (1,000,000 PINs) and at most 20 guesses, a guesser's chance is 0.002%.

create table tenant_logins (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  pin_hash text not null,
  failed int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table tenant_logins enable row level security;
revoke all on tenant_logins from anon, authenticated;
-- the owner can see whether a PIN is set and whether it's locked, never the hash
grant select (tenant_id, failed, locked_until, updated_at) on tenant_logins to authenticated;
create policy own_read on tenant_logins for select to authenticated
  using (exists (select 1 from tenants t where t.id = tenant_id and owns_pg(t.pg_id)));

-- last 10 digits, so "+91 98765 43210", "098765-43210" and "9876543210" all match
create function phone10(p text) returns text language sql immutable set search_path = pg_catalog as $$
  select right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 10)
$$;
create index tenants_phone10 on tenants (phone10(phone));

-- ---------- owner side ----------
create function set_tenant_pin(p_tenant uuid, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare t tenants;
begin
  select * into t from tenants where id = p_tenant;
  if t.id is null or not owns_pg(t.pg_id) then raise exception 'Tenant not found' using errcode = 'P0001'; end if;
  if p_pin is null or p_pin !~ '^\d{6}$' then raise exception 'The PIN must be exactly 6 digits' using errcode = 'P0001'; end if;
  if p_pin ~ '^(\d)\1{5}$' or p_pin in ('123456', '654321', '012345', '543210', '234567', '345678', '456789', '987654', '876543', '765432') then
    raise exception 'That PIN is too easy to guess. Pick another.' using errcode = 'P0001';
  end if;
  if length(phone10(t.phone)) <> 10 then
    raise exception 'This tenant''s phone number needs 10 digits before they can log in' using errcode = 'P0001';
  end if;
  insert into tenant_logins (tenant_id, pin_hash) values (t.id, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
  on conflict (tenant_id) do update set pin_hash = excluded.pin_hash, failed = 0, locked_until = null, updated_at = now();
end $$;

create function clear_tenant_pin(p_tenant uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from tenants where id = p_tenant and owns_pg(pg_id)) then
    raise exception 'Tenant not found' using errcode = 'P0001';
  end if;
  delete from tenant_logins where tenant_id = p_tenant;
end $$;

-- ---------- tenant side (public) ----------
-- Returns {"token": pay_token} on success, {"locked": true} when a matching login is (or just became)
-- locked, otherwise {"ok": false}. Wrong phone and wrong PIN give the same answer.
-- The same phone can belong to more than one tenant record (moved PGs, came back): each one with a
-- PIN is tried, newest stay first, and each keeps its own wrong-PIN count.
create function tenant_login(p_phone text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_phone text := phone10(p_phone); r record; v_locked boolean := false; v_tried boolean := false;
begin
  if length(v_phone) <> 10 or p_pin is null or p_pin !~ '^\d{6}$' then return jsonb_build_object('ok', false); end if;
  for r in
    select l.tenant_id, l.pin_hash, l.failed, l.locked_until, t.pay_token
    from tenant_logins l join tenants t on t.id = l.tenant_id
    where phone10(t.phone) = v_phone
    order by t.join_date desc
    for update of l
  loop
    if r.locked_until is not null and r.locked_until > now() then v_locked := true; continue; end if;
    v_tried := true;
    if r.pin_hash = extensions.crypt(p_pin, r.pin_hash) then
      update tenant_logins set failed = 0, locked_until = null where tenant_id = r.tenant_id;
      return jsonb_build_object('token', r.pay_token);
    end if;
    update tenant_logins set failed = r.failed + 1,
      locked_until = case when r.failed + 1 >= 20 then 'infinity'::timestamptz
                          when (r.failed + 1) % 5 = 0 then now() + interval '15 minutes' end
    where tenant_id = r.tenant_id;
    if r.failed + 1 >= 20 or (r.failed + 1) % 5 = 0 then v_locked := true; end if;
  end loop;
  -- spend the same bcrypt time when nothing matched, so response time doesn't reveal which phones exist
  if not v_tried then perform extensions.crypt(p_pin, '$2a$08$abcdefghijklmnopqrstuu'); end if;
  if v_locked then return jsonb_build_object('locked', true); end if;
  return jsonb_build_object('ok', false);
end $$;

revoke all on function phone10(text) from public;
grant execute on function phone10(text) to anon, authenticated;
revoke all on function set_tenant_pin(uuid, text), clear_tenant_pin(uuid) from public, anon;
grant execute on function set_tenant_pin(uuid, text), clear_tenant_pin(uuid) to authenticated;
revoke all on function tenant_login(text, text) from public;
grant execute on function tenant_login(text, text) to anon, authenticated;
