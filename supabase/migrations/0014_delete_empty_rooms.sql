-- A room or bed can be deleted once nobody is staying in it, even if past tenants lived there.
-- Every record keeps the room and bed it had.
--
-- tenants.past_places lists the places a tenant no longer has, oldest first:
--   [{"until": "2026-12-23T10:00:00+00:00", "room": "101", "bed": "A"}]
-- means room 101, bed A at any moment before "until" (and after the entry before it). It is written when a tenant
-- moves to another bed and when their old bed is deleted. A rename during the stay becomes an entry of its own,
-- because the bed's saved names (name_changes) are deleted with the bed.
--
-- Only adds things: the app version from before this migration keeps working.

alter table tenants add column past_places jsonb not null default '[]' check (jsonb_typeof(past_places) = 'array');
alter table tickets add column room_name text;   -- the deleted room a complaint was about

-- ---------- a tenant leaves a bed: by moving, or because the bed is about to be deleted ----------
create function keep_past_place() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_since timestamptz; v_new jsonb;
begin
  select max((e->>'until')::timestamptz) into v_since from jsonb_array_elements(old.past_places) e;
  with bed as (select b.id bed_id, b.label, r.id room_id, r.name from beds b join rooms r on r.id = b.room_id where b.id = old.bed_id),
  ends as (   -- each rename while they had this bed, and now
    select n.changed_at as until from name_changes n, bed where (n.room_id = bed.room_id or n.bed_id = bed.bed_id)
      and n.changed_at > coalesce(v_since, '-infinity') and n.changed_at < now()
    union select now())
  select jsonb_agg(jsonb_build_object('until', ends.until,
      'room', coalesce((select n.old_name from name_changes n where n.room_id = bed.room_id and n.changed_at >= ends.until order by n.changed_at, n.id limit 1), bed.name),
      'bed', coalesce((select n.old_name from name_changes n where n.bed_id = bed.bed_id and n.changed_at >= ends.until order by n.changed_at, n.id limit 1), bed.label))
    order by ends.until) into v_new from ends, bed;
  new.past_places := old.past_places || coalesce(v_new, '[]');
  return new;
end $$;
create trigger keep_past_place before update of bed_id on tenants
  for each row when (old.bed_id is not null and old.bed_id is distinct from new.bed_id) execute function keep_past_place();

-- ---------- deleting ----------
-- Refuses while someone is staying (or due to join) or a sign-up request is waiting. The bed is locked first, the
-- same lock approve_signup and submit_signup take, so nobody can be put in it halfway through.
create function free_bed(p_bed uuid, p_what text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from beds where id = p_bed for update;
  if exists (select 1 from tenants where bed_id = p_bed and (leave_date is null or leave_date > today_ist())) then
    raise exception 'Someone is staying in this %. Move them to another bed first, then delete it.', p_what using errcode = 'P0001';
  end if;
  if exists (select 1 from signup_requests where bed_id = p_bed and status = 'pending') then
    raise exception 'This % has a sign-up request waiting. Approve or reject it under Requests first.', p_what using errcode = 'P0001';
  end if;
  update tenants set bed_id = null where bed_id = p_bed;   -- keep_past_place saves the room and bed
end $$;

create function before_bed_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- when the whole room goes, before_room_delete has done this already
  if exists (select 1 from rooms where id = old.room_id) then perform free_bed(old.id, 'bed'); end if;
  return old;
end $$;
create trigger before_delete before delete on beds for each row execute function before_bed_delete();

create function before_room_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- when the whole PG goes, its tenants go too and there is nothing to keep
  if exists (select 1 from pgs where id = old.pg_id) then
    perform free_bed(b.id, 'room') from (select id from beds where room_id = old.id order by id) b;
    update tickets k set room_name = coalesce((select n.old_name from name_changes n where n.room_id = old.id and n.changed_at > k.created_at
      order by n.changed_at, n.id limit 1), old.name) where k.room_id = old.id;
  end if;
  return old;
end $$;
create trigger before_delete before delete on rooms for each row execute function before_room_delete();

revoke all on function keep_past_place(), free_bed(uuid, text), before_bed_delete(), before_room_delete() from public, anon, authenticated;

-- ---------- the tenant's own page: also after their bed was deleted ----------
create or replace function get_pay_info(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', t.name, 'pg_name', p.name, 'upi_id', p.upi_id, 'due_day', p.due_day,
    'room', coalesce(l.place->>'room', (select n.old_name from name_changes n where n.room_id = r.id and n.changed_at > w.seen order by n.changed_at limit 1), r.name),
    'bed', coalesce(l.place->>'bed', (select n.old_name from name_changes n where n.bed_id = b.id and n.changed_at > w.seen order by n.changed_at limit 1), b.label),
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
  left join lateral (select e as place from jsonb_array_elements(t.past_places) e where (e->>'until')::timestamptz > w.seen
                     order by (e->>'until')::timestamptz limit 1) l on true
  where p_token is not null and t.pay_token = p_token
    and (t.leave_date is null or t.leave_date > current_date - 60)
$$;
