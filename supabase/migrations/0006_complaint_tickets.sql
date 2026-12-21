-- Maintenance and complaint tickets, per room.
-- Tenants raise them from their private link (submit_ticket); owners also log their own.
-- Owners see and update only their PG's tickets; a tenant sees only the tickets they raised.

create table tickets (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references pgs(id) on delete cascade,
  room_id uuid references rooms(id) on delete set null,          -- null: common area or the whole PG
  tenant_id uuid references tenants(id) on delete set null,      -- who raised it; null when the owner logged it
  category text not null check (category in ('electrical','plumbing','cleaning','wifi','furniture','appliance','other')),
  description text not null check (char_length(description) between 3 and 1000),
  status text not null default 'open' check (status in ('open','in_progress','resolved')),
  owner_note text check (owner_note is null or char_length(owner_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index on tickets (pg_id, status, created_at);
create index on tickets (room_id);
create index on tickets (tenant_id);

alter table tickets enable row level security;
revoke all on tickets from anon, authenticated;
grant select, delete on tickets to authenticated;
-- owners log tickets for a room of their own PG; they can't put a tenant's name on one
grant insert (pg_id, room_id, category, description, status, owner_note) on tickets to authenticated;
grant update (status, owner_note, updated_at, resolved_at) on tickets to authenticated;
create policy own_read on tickets for select to authenticated using (owns_pg(pg_id));
create policy own_delete on tickets for delete to authenticated using (owns_pg(pg_id));
create policy own_insert on tickets for insert to authenticated
  with check (owns_pg(pg_id) and (room_id is null or (select r.pg_id from rooms r where r.id = room_id) = pg_id));
create policy own_update on tickets for update to authenticated using (owns_pg(pg_id)) with check (owns_pg(pg_id));

-- ---------- tenant side (public, token-checked) ----------
create function submit_ticket(p_token text, p_category text, p_description text) returns void
language plpgsql security definer set search_path = public as $$
declare t tenants; v_room uuid;
begin
  select * into t from tenants where p_token is not null and pay_token = p_token for update;
  if t.id is null or (t.leave_date is not null and t.leave_date <= today_ist()) then
    raise exception 'Only current tenants can raise a complaint' using errcode = 'P0001';
  end if;
  if (select count(*) from tickets where tenant_id = t.id and status <> 'resolved') >= 5 then
    raise exception 'You have 5 open complaints. Please wait for the owner to fix them first.' using errcode = 'P0001';
  end if;
  if (select count(*) from tickets where tenant_id = t.id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Too many complaints today. Please talk to the owner.' using errcode = 'P0001';
  end if;
  select room_id into v_room from beds where id = t.bed_id;
  insert into tickets (pg_id, room_id, tenant_id, category, description)
  values (t.pg_id, v_room, t.id, p_category, trim(p_description));
end $$;

-- the tenant's own tickets: open ones, and those closed in the last 60 days
create function get_my_tickets(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('category', k.category, 'description', k.description, 'status', k.status,
           'owner_note', k.owner_note, 'created_at', k.created_at, 'resolved_at', k.resolved_at) order by k.created_at desc), '[]')
  from tenants t join tickets k on k.tenant_id = t.id
  where p_token is not null and t.pay_token = p_token
    and (k.status <> 'resolved' or k.resolved_at > now() - interval '60 days')
$$;

revoke all on function submit_ticket(text,text,text), get_my_tickets(text) from public;
grant execute on function submit_ticket(text,text,text), get_my_tickets(text) to anon, authenticated;
