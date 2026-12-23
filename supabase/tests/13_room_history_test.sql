-- Renames and rent changes apply from their date; earlier records keep the old values. Any failed check raises.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-000000000131'), ('00000000-0000-0000-0000-000000000132');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000131';
insert into pgs (name) values ('History PG');
insert into rooms (pg_id, name, rent) select id, '1', 7000 from pgs where name = 'History PG';
insert into beds (room_id, label) select r.id, l from rooms r join pgs p on p.id = r.pg_id, unnest(array['A','B','C','D','E']) l where p.name = 'History PG';
insert into tenants (pg_id, bed_id, name, phone, join_date, leave_date, plan, rent, rate)
  select r.pg_id, b.id, x.n, '9876500131', today_ist() - 100, x.l, x.p, x.r, 300
  from (values ('A','Hari',null::date,'cycle',7000), ('B','Tina',null,'cycle',6500), ('C','Dev',null,'daily',0), ('D','Left',today_ist()-10,'cycle',7000), ('E','Sita',today_ist()+20,'cycle',7000)) x(b,n,l,p,r)
  join beds b on b.label = x.b join rooms r on r.id = b.room_id join pgs p on p.id = r.pg_id where p.name = 'History PG';
select settle_move_out(id, leave_date, 0, 0, 0, null, null, null) from tenants where name = 'Sita' and phone = '9876500131';
create temp table h as select r.id room, to_char(today_ist(), 'YYYY-MM') m0, to_char(today_ist() + interval '1 month', 'YYYY-MM') m1,
  (select id from tenants where name = 'Hari' and phone = '9876500131') hari, (select id from tenants where name = 'Tina' and phone = '9876500131') tina,
  (select id from tenants where name = 'Dev' and phone = '9876500131') dev, (select id from tenants where name = 'Left' and phone = '9876500131') gone,
  (select id from tenants where name = 'Sita' and phone = '9876500131') sita
  from rooms r join pgs p on p.id = r.pg_id where p.name = 'History PG';
grant select on h to authenticated;

-- renaming keeps the old names; saving the same name keeps nothing
update rooms set name = '1' where id = (select room from h);
update rooms set name = 'Sky' where id = (select room from h);
update beds set label = 'Window' where label = 'D' and room_id = (select room from h);
do $$ begin
  if (select string_agg(old_name, ',' order by id) from name_changes) <> '1,D' then raise exception 'wrong name history'; end if;
  begin insert into name_changes (pg_id, room_id, old_name) select pg_id, id, 'fake' from rooms limit 1; raise exception 'owner wrote history' using errcode = 'XX000';
  exception when insufficient_privilege then null; end;
end $$;
-- the tenant's page: old name for someone who left before the rename, new name for someone staying
do $$ begin
  if (select get_pay_info(pay_token)->>'room' || (get_pay_info(pay_token)->>'bed') from tenants where id = (select gone from h)) <> '1D' then raise exception 'past tenant shows the new name'; end if;
  if (select get_pay_info(pay_token)->>'room' from tenants where id = (select hari from h)) <> 'Sky' then raise exception 'current tenant shows the old name'; end if;
end $$;

-- only the picked tenant changes, and the old rent is kept
select change_room_rent(room, 7500, m0, array[hari]) from h;
do $$ begin
  if (select rent || past_rents::text from tenants where id = (select hari from h)) <> (select '7500[{"rent": 7000, "before": "' || m0 || '"}]' from h) then raise exception 'wrong rent history'; end if;
  if (select rent from tenants where id = (select tina from h)) <> 6500 then raise exception 'unpicked tenant changed'; end if;
  if (select rent from rooms where id = (select room from h)) <> 7500 then raise exception 'room rent not changed'; end if;
end $$;
-- next month, then a second change this month: months before this one still cost 7000
select change_room_rent(room, 9000, m1, array[hari]) from h;
do $$ begin if (select past_rents->1->>'rent' from tenants where id = (select hari from h)) <> '7500' then raise exception 'this month lost its rent'; end if; end $$;
select change_room_rent(room, 8000, m0, array[hari]) from h;
do $$ begin if (select rent || past_rents::text from tenants where id = (select hari from h)) <> (select '8000[{"rent": 7000, "before": "' || m0 || '"}]' from h) then raise exception 'second change broke the history'; end if; end $$;
-- refused, with nothing changed: past, per-day and settled tenants, an old month, a negative rent
do $$ declare v text; begin
  foreach v in array array['gone','dev','sita'] loop
    begin perform change_room_rent((select room from h), 1, (select m0 from h), array[(select (to_jsonb(h)->>v)::uuid from h)]); raise exception 'changed %', v using errcode = 'XX000';
    exception when sqlstate 'P0001' then null; end;
  end loop;
  begin perform change_room_rent((select room from h), 1, '2020-01', '{}'); raise exception 'old month' using errcode = 'XX000'; exception when sqlstate 'P0001' then null; end;
  begin perform change_room_rent((select room from h), -1, (select m0 from h), '{}'); raise exception 'negative' using errcode = 'XX000'; exception when sqlstate 'P0001' then null; end;
  if (select rent from rooms where id = (select room from h)) <> 8000 then raise exception 'a refused change was saved'; end if;
end $$;
-- another owner can't change or read any of it
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000132';
do $$ begin
  begin perform change_room_rent((select room from h), 1, (select m0 from h), '{}'); raise exception 'other owner changed the rent' using errcode = 'XX000'; exception when sqlstate 'P0001' then null; end;
  if exists (select 1 from name_changes) then raise exception 'other owner reads the names'; end if;
end $$;
-- deleting a room still works after a rename
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000131';
insert into rooms (pg_id, name) select id, 'Oops' from pgs where name = 'History PG';
update rooms set name = 'Oops2' where name = 'Oops'; delete from rooms where name = 'Oops2';
reset role; reset request.jwt.claim.sub;
