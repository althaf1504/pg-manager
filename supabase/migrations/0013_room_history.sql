-- Renamed rooms and changed rents apply from a date; earlier records keep what was true then.
--
-- * name_changes keeps the old name each time a room or bed is renamed. A record from before the
--   rename (a past tenant, a receipt, an earlier month) shows the name it had at that time.
-- * tenants.past_rents keeps the rent a tenant paid before each change: [{"before":"2026-12","rent":7000}]
--   means 7000 for every month before December 2026. tenants.rent is the rent after the last change.
--   src/lib/rent.ts (rentFor) reads both, so dues, reminders and settlements all agree.
--
-- Only adds things: the app version from before this migration keeps working.

-- ---------- names ----------
create table name_changes (
  id bigint generated always as identity primary key,
  pg_id uuid not null references pgs(id) on delete cascade,
  room_id uuid references rooms(id) on delete cascade,
  bed_id uuid references beds(id) on delete cascade,
  old_name text not null,
  changed_at timestamptz not null default now(),
  check (num_nonnulls(room_id, bed_id) = 1)
);
create index on name_changes (pg_id);
create index on name_changes (room_id, changed_at);
create index on name_changes (bed_id, changed_at);

-- written only by the triggers below; the owner can read them
alter table name_changes enable row level security;
revoke all on name_changes from anon, authenticated;
grant select on name_changes to authenticated;
create policy own_read on name_changes for select to authenticated using (owns_pg(pg_id));

create function keep_old_room_name() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into name_changes (pg_id, room_id, old_name) values (old.pg_id, old.id, old.name);
  return null;
end $$;
create trigger keep_old_name after update of name on rooms
  for each row when (old.name is distinct from new.name) execute function keep_old_room_name();

create function keep_old_bed_name() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into name_changes (pg_id, bed_id, old_name) select r.pg_id, old.id, old.label from rooms r where r.id = old.room_id;
  return null;
end $$;
create trigger keep_old_name after update of label on beds
  for each row when (old.label is distinct from new.label) execute function keep_old_bed_name();

revoke all on function keep_old_room_name(), keep_old_bed_name() from public, anon, authenticated;

-- ---------- rents ----------
alter table tenants add column past_rents jsonb not null default '[]' check (jsonb_typeof(past_rents) = 'array');

-- Set a room's rent, and the rent of the tenants the owner picked, from this month or the next one.
-- Runs as the owner, so row level security still limits it to their own rooms and tenants.
create function change_room_rent(p_room uuid, p_rent int, p_from text, p_tenants uuid[]) returns int
language plpgsql security invoker set search_path = public as $$
declare t tenants; v_old int; v_kept jsonb; v_seen int := 0; v_count int := 0;
begin
  if p_rent is null or p_rent < 0 then raise exception 'Enter the monthly rent' using errcode = 'P0001'; end if;
  if p_from is null or p_from not in (to_char(today_ist(), 'YYYY-MM'), to_char(today_ist() + interval '1 month', 'YYYY-MM')) then
    raise exception 'The new rent can start this month or next month' using errcode = 'P0001';
  end if;
  update rooms set rent = p_rent where id = p_room;
  if not found then raise exception 'Room not found' using errcode = 'P0001'; end if;

  for t in
    select x.* from tenants x join beds b on b.id = x.bed_id
    where b.room_id = p_room and x.id = any (coalesce(p_tenants, '{}')) and x.plan <> 'daily'
      and (x.leave_date is null or x.leave_date > today_ist())
      and not exists (select 1 from settlements s where s.tenant_id = x.id)   -- a receipt's figures are final
    order by x.id for update of x
  loop
    v_seen := v_seen + 1;
    if t.leave_date <= (p_from || '-01')::date then continue; end if;   -- gone before the new rent starts
    -- what they were due to pay in the month before the new rent starts
    select coalesce((select (e->>'rent')::int from jsonb_array_elements(t.past_rents) e
                     where e->>'before' >= p_from order by e->>'before' limit 1), t.rent) into v_old;
    select coalesce(jsonb_agg(e order by e->>'before'), '[]') into v_kept
      from jsonb_array_elements(t.past_rents) e where e->>'before' < p_from;
    if v_old <> p_rent then v_kept := v_kept || jsonb_build_object('before', p_from, 'rent', v_old); end if;
    update tenants set rent = p_rent, past_rents = v_kept where id = t.id;
    v_count := v_count + 1;
  end loop;
  -- somebody moved or was settled since the page was opened: change nothing rather than some of it
  if v_seen <> cardinality(coalesce(p_tenants, '{}')) then
    raise exception 'The tenants in this room have changed. Check the list and save again.' using errcode = 'P0001';
  end if;
  return v_count;
end $$;
revoke all on function change_room_rent(uuid,int,text,uuid[]) from public, anon;
grant execute on function change_room_rent(uuid,int,text,uuid[]) to authenticated;

-- ---------- the tenant's own page: past rents, and the room's name when they left ----------
create or replace function get_pay_info(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', t.name, 'pg_name', p.name, 'upi_id', p.upi_id, 'due_day', p.due_day,
    'room', coalesce((select n.old_name from name_changes n where n.room_id = r.id and n.changed_at > w.seen order by n.changed_at limit 1), r.name),
    'bed', coalesce((select n.old_name from name_changes n where n.bed_id = b.id and n.changed_at > w.seen order by n.changed_at limit 1), b.label),
    'join', t.join_date, 'leave', t.leave_date, 'plan', t.plan, 'rent', t.rent, 'rate', t.rate, 'deposit', t.deposit,
    'past_rents', t.past_rents,
    'payments', coalesce((select jsonb_agg(jsonb_build_object('month', y.month, 'amount', y.amount, 'method', y.method, 'paid_on', y.paid_on)
                          order by y.paid_on desc, y.created_at desc) from payments y where y.tenant_id = t.id), '[]'),
    'pending', coalesce((select jsonb_agg(jsonb_build_object('month', c.month, 'amount', c.amount, 'utr', c.utr) order by c.created_at)
                         from payment_claims c where c.tenant_id = t.id and c.status = 'pending'), '[]'),
    'rejected', coalesce((select jsonb_agg(jsonb_build_object('month', c.month, 'amount', c.amount, 'utr', c.utr) order by c.created_at desc)
                          from payment_claims c where c.tenant_id = t.id and c.status = 'rejected' and c.decided_at > now() - interval '30 days'), '[]'),
    'settlement', (select jsonb_build_object('leave', s.leave_date, 'deposit', s.deposit, 'rent_charged', s.rent_charged, 'rent_paid', s.rent_paid,
                     'waived', s.waived, 'deductions', s.deductions, 'note', s.deduction_note, 'refund', s.refund,
                     'refund_method', s.refund_method, 'refunded_on', s.refunded_on)
                   from settlements s where s.tenant_id = t.id))
  from tenants t join pgs p on p.id = t.pg_id
  left join beds b on b.id = t.bed_id left join rooms r on r.id = b.room_id
  -- names as they were on the leaving day, or as they are now for someone still staying
  cross join lateral (select case when t.leave_date <= today_ist() then t.leave_date::timestamp at time zone 'Asia/Kolkata' else now() end as seen) w
  where p_token is not null and t.pay_token = p_token
    and (t.leave_date is null or t.leave_date > current_date - 60)
$$;
