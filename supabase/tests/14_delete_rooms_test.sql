-- An empty room can be deleted; everyone who ever stayed keeps the room and bed they had. Any failed check raises.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-000000000141');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000141';
insert into pgs (name) values ('Delete PG');
insert into rooms (pg_id, name, rent) select id, n, 7000 from pgs, unnest(array['101','102']) n where pgs.name = 'Delete PG';
insert into beds (room_id, label) select r.id, l from rooms r join pgs p on p.id = r.pg_id, unnest(array['A','B']) l where p.name = 'Delete PG';
create temp table d as select p.id pg, (select id from rooms where pg_id = p.id and name = '101') r1,
  (select b.id from beds b join rooms r on r.id = b.room_id where r.pg_id = p.id and r.name = '101' and label = 'A') a1,
  (select b.id from beds b join rooms r on r.id = b.room_id where r.pg_id = p.id and r.name = '101' and label = 'B') b1,
  (select b.id from beds b join rooms r on r.id = b.room_id where r.pg_id = p.id and r.name = '102' and label = 'A') a2
  from pgs p where p.name = 'Delete PG';
insert into tenants (pg_id, bed_id, name, phone, join_date, leave_date, rent) select pg, a1, 'Old Ravi', '9876500141', today_ist() - 90, today_ist() - 30, 7000 from d;
insert into tenants (pg_id, bed_id, name, phone, join_date, rent) select pg, a1, 'New Mina', '9876500142', today_ist() - 20, 7000 from d;
insert into tickets (pg_id, room_id, category, description) select pg, r1, 'plumbing', 'tap leaks' from d;
reset role;
-- 101 was called "Front" until 25 days ago: after Ravi left, before Mina joined
update rooms set name = 'Front' where id = (select r1 from d); update rooms set name = '101' where id = (select r1 from d);
delete from name_changes where old_name = '101' and room_id = (select r1 from d);
update name_changes set changed_at = now() - interval '25 days' where room_id = (select r1 from d);
grant select on d to authenticated;
set role authenticated;

-- someone is staying: neither the room nor their bed can go
do $$ begin
  begin delete from rooms where id = (select r1 from d); raise exception 'deleted an occupied room' using errcode = 'XX000'; exception when sqlstate 'P0001' then null; end;
  begin delete from beds where id = (select a1 from d); raise exception 'deleted an occupied bed' using errcode = 'XX000'; exception when sqlstate 'P0001' then null; end;
end $$;
select move_tenant((select id from tenants where name = 'New Mina'), a2) from d;
-- a waiting request also stops it
reset role;
insert into signup_requests (pg_id, bed_id, name, phone, id_type, id_last4, occupation, address, emergency_name, emergency_phone, join_date, stay)
  select pg, b1, 'Waiting', '9876500143', 'PAN', '1234', 'Working', 'x', 'y', '9876500144', today_ist(), 'long' from d;
set role authenticated;
do $$ begin begin delete from rooms where id = (select r1 from d); raise exception 'deleted with a request waiting' using errcode = 'XX000'; exception when sqlstate 'P0001' then null; end; end $$;
update signup_requests set status = 'rejected', decided_at = now() where name = 'Waiting';
delete from rooms where id = (select r1 from d);
do $$ begin
  if exists (select 1 from rooms where id = (select r1 from d)) then raise exception 'room not deleted'; end if;
  -- Ravi: Front until the rename, then 101. Mina: 101 before her move
  if (select string_agg((e->>'room') || (e->>'bed'), ',' order by e->>'until') from tenants, jsonb_array_elements(past_places) e where name = 'Old Ravi') <> 'FrontA,101A' then raise exception 'Ravi lost his room'; end if;
  if (select past_places->-1->>'room' from tenants where name = 'New Mina') <> '101' then raise exception 'Mina lost her old room'; end if;
  if (select get_pay_info(pay_token)->>'room' from tenants where name = 'Old Ravi') <> 'Front' then raise exception 'wrong room on the past tenant''s page'; end if;
  if (select get_pay_info(pay_token)->>'room' from tenants where name = 'New Mina') <> '102' then raise exception 'wrong room on the current tenant''s page'; end if;
  if (select room_name from tickets where description = 'tap leaks' and pg_id = (select pg from d)) <> '101' then raise exception 'complaint lost its room'; end if;
end $$;
-- the number can be used again, and doesn't touch the old records
insert into rooms (pg_id, name) select pg, '101' from d;
-- deleting a whole PG still works, tenants and all
delete from pgs where name = 'Delete PG';
do $$ begin if exists (select 1 from tenants where name in ('Old Ravi','New Mina')) then raise exception 'PG not fully deleted'; end if; end $$;
reset role; reset request.jwt.claim.sub;
