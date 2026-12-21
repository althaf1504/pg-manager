-- Complaint tickets. Run after the earlier tests. Any failed check raises.
\set ON_ERROR_STOP 1
create temp table kt as select (select pay_token from tenants where name = 'Asha') asha, (select pay_token from tenants where name = 'Leela') leela,
  (select pay_token from tenants where name = 'BT') bt,
  (select r.id from rooms r where r.name = '101') a_room, (select r.id from rooms r where r.name = 'B1') b_room;
grant select on kt to anon, authenticated;

set role anon;
select submit_ticket((select asha from kt), 'plumbing', '  Tap leaking in bathroom  ');
do $$ begin perform submit_ticket((select asha from kt), 'magic', 'x x x'); raise exception 'bad category'; exception when check_violation then null; end $$;
do $$ begin perform submit_ticket('nope', 'wifi', 'slow wifi'); raise exception 'bad token'; exception when sqlstate 'P0001' then null; end $$;
-- Leela left (settled in 04), so she can't raise one
do $$ begin perform submit_ticket((select leela from kt), 'wifi', 'slow wifi'); raise exception 'former tenant raised'; exception when sqlstate 'P0001' then null; end $$;
do $$ begin perform count(*) from tickets; raise exception 'anon reads tickets'; exception when insufficient_privilege then null; end $$;
do $$ declare j jsonb := get_my_tickets((select asha from kt)); begin
  if jsonb_array_length(j) <> 1 or j->0->>'description' <> 'Tap leaking in bathroom' or j->0->>'status' <> 'open' then raise exception 'my tickets wrong: %', j; end if;
  if jsonb_array_length(get_my_tickets((select bt from kt))) <> 0 then raise exception 'BT sees Asha''s ticket'; end if;
end $$;
-- flood guard: at most 5 open
select submit_ticket((select asha from kt), 'wifi', 'wifi ' || g) from generate_series(1, 4) g;
do $$ begin perform submit_ticket((select asha from kt), 'wifi', 'one more'); raise exception 'flood guard'; exception when sqlstate 'P0001' then null; end $$;
reset role;
do $$ begin if (select room_id from tickets where category = 'plumbing') is distinct from (select b.room_id from tenants t join beds b on b.id = t.bed_id where t.name = 'Asha') then raise exception 'room not set from bed'; end if; end $$;

-- B: can't see, update or delete A's tickets, can't log one against A's room or name a tenant
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin if exists (select 1 from tickets) then raise exception 'B sees A''s tickets'; end if; end $$;
update tickets set status = 'resolved'; delete from tickets;
do $$ begin insert into tickets (pg_id, room_id, category, description) select id, (select a_room from kt), 'other', 'spam' from pgs;
  raise exception 'B logged on A''s room'; exception when insufficient_privilege then null; end $$;
do $$ begin insert into tickets (pg_id, room_id, category, description) select (select pg_id from rooms where id = (select b_room from kt)), (select b_room from kt), 'other', 'B own room ok'; end $$;
do $$ begin insert into tickets (pg_id, tenant_id, category, description) select id, (select id from tenants limit 1), 'other', 'spam' from pgs;
  raise exception 'B named a tenant'; exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin if (select count(*) from tickets where status = 'open' and tenant_id is not null) <> 5 then raise exception 'B changed A''s tickets'; end if; end $$;

-- A works the ticket; the tenant sees the progress
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update tickets set status = 'resolved', owner_note = 'Plumber fixed it', resolved_at = now(), updated_at = now() where category = 'plumbing';
do $$ begin update tickets set description = 'changed'; raise exception 'owner rewrote description'; exception when insufficient_privilege then null; end $$;
insert into tickets (pg_id, room_id, category, description) select id, null, 'cleaning', 'Common area deep clean' from pgs;
reset role;
set role anon;
do $$ declare j jsonb := get_my_tickets((select asha from kt)); begin
  if not exists (select 1 from jsonb_array_elements(j) e where e->>'status' = 'resolved' and e->>'owner_note' = 'Plumber fixed it') then raise exception 'progress not shown'; end if;
end $$;
-- one resolved frees a slot
select submit_ticket((select asha from kt), 'electrical', 'Fan not working');
reset role;
select 'ALL TICKET TESTS PASSED';
