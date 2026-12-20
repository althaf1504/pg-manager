-- PG manager: rooms, beds, tenants, rent payments and QR sign-up requests.
-- Every table is owned through pgs.owner_id. Tenants (the public) never read tables:
-- they only call get_signup_bed and submit_signup, which check the bed's QR token.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table pgs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  due_day int not null default 5 check (due_day between 1 and 28),
  created_at timestamptz not null default now()
);

create table rooms (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references pgs(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  rent int not null default 0 check (rent >= 0),
  created_at timestamptz not null default now(),
  unique (pg_id, name)
);

create table beds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 10),
  -- the secret in the bed's QR link; replaced whenever the bed is filled or vacated
  signup_token text unique default encode(extensions.gen_random_bytes(12), 'hex'),
  unique (room_id, label)
);

-- Rent plans, matching src/lib/rent.ts:
--   monthly  full rent for every calendar month the stay touches
--   cycle    full rent due on the join day each month
--   prorated first and last month charged by nights
--   daily    rate x nights
create table tenants (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references pgs(id) on delete cascade,
  bed_id uuid references beds(id) on delete set null,
  name text not null,
  phone text not null,
  email text,
  id_type text,
  id_last4 text check (id_last4 is null or char_length(id_last4) <= 4),
  occupation text,
  org text,
  address text,
  emergency_name text,
  emergency_phone text,
  join_date date not null,
  leave_date date,
  plan text not null default 'cycle' check (plan in ('monthly','cycle','prorated','daily')),
  rent int not null default 0 check (rent >= 0),
  rate int not null default 0 check (rate >= 0),
  deposit int not null default 0 check (deposit >= 0),
  notes text,
  created_at timestamptz not null default now(),
  check (leave_date is null or leave_date > join_date)
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  amount int not null check (amount > 0),
  method text check (method in ('upi','cash','bank','other')),
  paid_on date not null default current_date,
  created_at timestamptz not null default now()
);

create table signup_requests (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references pgs(id) on delete cascade,
  bed_id uuid not null references beds(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  phone text not null check (phone ~ '^[0-9+ ]{10,15}$'),
  email text check (email is null or char_length(email) <= 120),
  id_type text not null check (id_type in ('Aadhaar','PAN','Driving licence','Passport','College / office ID')),
  id_last4 text not null check (char_length(id_last4) = 4),
  occupation text not null check (occupation in ('Working','Student','Other')),
  org text check (org is null or char_length(org) <= 100),
  address text not null check (char_length(address) between 1 and 400),
  emergency_name text not null check (char_length(emergency_name) between 1 and 100),
  emergency_phone text not null check (emergency_phone ~ '^[0-9+ ]{10,15}$'),
  join_date date not null,
  stay text not null check (stay in ('long','short')),
  days int check (days is null or days between 1 and 60),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  tenant_id uuid references tenants(id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create index on rooms (pg_id);
create index on beds (room_id);
create index on tenants (pg_id);
create index on tenants (bed_id);
create index on payments (tenant_id, month);
create index on signup_requests (pg_id, status);
create index on signup_requests (bed_id, status);

-- ---------- helpers ----------
create function owns_pg(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from pgs where id = p and owner_id = auth.uid())
$$;

create function bed_pg(b uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select r.pg_id from beds bd join rooms r on r.id = bd.room_id where bd.id = b
$$;

-- a bed is occupied when a tenant is on it and has not left by today
create function bed_occupied(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tenants t where t.bed_id = b and (t.leave_date is null or t.leave_date > current_date))
$$;

-- ---------- row level security: the owner sees only their own PG ----------
alter table pgs enable row level security;
alter table rooms enable row level security;
alter table beds enable row level security;
alter table tenants enable row level security;
alter table payments enable row level security;
alter table signup_requests enable row level security;

create policy own on pgs for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy own on rooms for all to authenticated using (owns_pg(pg_id)) with check (owns_pg(pg_id));
create policy own on beds for all to authenticated
  using (owns_pg((select pg_id from rooms where id = room_id))) with check (owns_pg((select pg_id from rooms where id = room_id)));
create policy own on tenants for all to authenticated using (owns_pg(pg_id)) with check (owns_pg(pg_id) and (bed_id is null or bed_pg(bed_id) = pg_id));
create policy own on payments for all to authenticated
  using (owns_pg((select pg_id from tenants where id = tenant_id))) with check (owns_pg((select pg_id from tenants where id = tenant_id)));
-- requests are created only through submit_signup; the owner reads and rejects them
create policy own_read on signup_requests for select to authenticated using (owns_pg(pg_id));
create policy own_update on signup_requests for update to authenticated using (owns_pg(pg_id)) with check (owns_pg(pg_id));
create policy own_delete on signup_requests for delete to authenticated using (owns_pg(pg_id));

-- ---------- public sign-up (anyone with the QR link) ----------
-- What the form shows. Nothing is returned for an unknown token or an occupied bed.
create function get_signup_bed(p_token text)
returns table (pg_name text, room_name text, bed_label text, rent int)
language sql stable security definer set search_path = public as $$
  select p.name, r.name, b.label, r.rent
  from beds b join rooms r on r.id = b.room_id join pgs p on p.id = r.pg_id
  where p_token is not null and b.signup_token = p_token and not bed_occupied(b.id)
$$;

create function submit_signup(
  p_token text, p_name text, p_phone text, p_email text, p_id_type text, p_id_last4 text,
  p_occupation text, p_org text, p_address text, p_emergency_name text, p_emergency_phone text,
  p_join_date date, p_stay text, p_days int
) returns void
language plpgsql security definer set search_path = public as $$
declare v_bed uuid; v_pg uuid;
begin
  select b.id, r.pg_id into v_bed, v_pg
  from beds b join rooms r on r.id = b.room_id
  where p_token is not null and b.signup_token = p_token
  for update of b;
  if v_bed is null or bed_occupied(v_bed) then
    raise exception 'This QR code is not active' using errcode = 'P0001';
  end if;
  -- simple flood guard: a bed holds at most 5 pending requests, a PG at most 50
  if (select count(*) from signup_requests where bed_id = v_bed and status = 'pending') >= 5
     or (select count(*) from signup_requests where pg_id = v_pg and status = 'pending') >= 50 then
    raise exception 'Too many pending requests for this bed. Please ask the owner.' using errcode = 'P0001';
  end if;
  if p_join_date < current_date - 7 or p_join_date > current_date + 120 then
    raise exception 'Joining date must be within the next 4 months' using errcode = 'P0001';
  end if;
  insert into signup_requests (pg_id, bed_id, name, phone, email, id_type, id_last4, occupation, org, address,
    emergency_name, emergency_phone, join_date, stay, days)
  values (v_pg, v_bed, trim(p_name), trim(p_phone), nullif(trim(p_email), ''), p_id_type, trim(p_id_last4), p_occupation,
    nullif(trim(p_org), ''), trim(p_address), trim(p_emergency_name), trim(p_emergency_phone), p_join_date, p_stay,
    case when p_stay = 'short' then p_days end);
end $$;

-- ---------- owner actions ----------
-- Approve: create the tenant in the bed, reject other pending requests for it, replace the QR.
create function approve_signup(p_request uuid, p_plan text, p_rent int, p_rate int, p_deposit int)
returns uuid
language plpgsql security definer set search_path = public as $$
declare r signup_requests; v_tenant uuid; v_leave date;
begin
  select * into r from signup_requests where id = p_request for update;
  if r.id is null or not owns_pg(r.pg_id) then raise exception 'Request not found' using errcode = 'P0001'; end if;
  if r.status <> 'pending' then raise exception 'This request was already decided' using errcode = 'P0001'; end if;
  perform 1 from beds where id = r.bed_id for update;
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

-- Move out: set the leaving date (stay is [join, leave)) and give the bed a fresh QR.
create function move_out(p_tenant uuid, p_leave date) returns void
language plpgsql security definer set search_path = public as $$
declare t tenants;
begin
  select * into t from tenants where id = p_tenant for update;
  if t.id is null or not owns_pg(t.pg_id) then raise exception 'Tenant not found' using errcode = 'P0001'; end if;
  if p_leave <= t.join_date then raise exception 'Leaving date must be after the joining date' using errcode = 'P0001'; end if;
  update tenants set leave_date = p_leave where id = t.id;
  if t.bed_id is not null then
    update beds set signup_token = encode(extensions.gen_random_bytes(12), 'hex') where id = t.bed_id;
  end if;
end $$;

-- ---------- grants ----------
revoke all on function owns_pg(uuid), bed_pg(uuid), bed_occupied(uuid) from public, anon;
grant execute on function owns_pg(uuid), bed_pg(uuid), bed_occupied(uuid) to authenticated;
revoke all on function get_signup_bed(text), submit_signup(text,text,text,text,text,text,text,text,text,text,text,date,text,int) from public;
grant execute on function get_signup_bed(text), submit_signup(text,text,text,text,text,text,text,text,text,text,text,date,text,int) to anon, authenticated;
revoke all on function approve_signup(uuid,text,int,int,int), move_out(uuid,date) from public, anon;
grant execute on function approve_signup(uuid,text,int,int,int), move_out(uuid,date) to authenticated;
