-- One owner with two PGs: nothing crosses between them, even for the same owner. Any failed check raises.
\set ON_ERROR_STOP 1
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin insert into pgs (name) values ('Sunrise PG'); raise exception 'duplicate PG name'; exception when unique_violation then null; end $$;
insert into pgs (name) values ('Sunrise PG Block B');
insert into rooms (pg_id, name, rent) select id, '101', 5000 from pgs where name = 'Sunrise PG Block B';   -- same room name, other PG: fine
insert into beds (room_id, label) select r.id, 'A' from rooms r join pgs p on p.id = r.pg_id where p.name = 'Sunrise PG Block B';
reset role;
create temp table mp as select
  (select id from pgs where name = 'Sunrise PG') pg1, (select id from pgs where name = 'Sunrise PG Block B') pg2,
  (select b.id from beds b join rooms r on r.id = b.room_id join pgs p on p.id = r.pg_id where p.name = 'Sunrise PG Block B') bed2,
  (select r.id from rooms r join pgs p on p.id = r.pg_id where p.name = 'Sunrise PG Block B') room2,
  (select id from tenants where name = 'Asha') asha;
grant select on mp to authenticated;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
-- a PG-1 tenant can't be put on a PG-2 bed, directly or by moving
do $$ begin update tenants set bed_id = (select bed2 from mp) where id = (select asha from mp);
  raise exception 'tenant put on other PG''s bed'; exception when insufficient_privilege then null; end $$;
do $$ begin perform move_tenant((select asha from mp), (select bed2 from mp));
  raise exception 'moved across PGs'; exception when sqlstate 'P0001' then null; end $$;
-- a PG-1 ticket can't point at a PG-2 room
do $$ begin insert into tickets (pg_id, room_id, category, description) values ((select pg1 from mp), (select room2 from mp), 'other', 'cross');
  raise exception 'ticket across PGs'; exception when insufficient_privilege then null; end $$;
-- both PGs are visible to their owner, still not to B
do $$ begin if (select count(*) from pgs) <> 2 then raise exception 'owner should see 2 PGs'; end if; end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin if exists (select 1 from pgs where name like 'Sunrise%') then raise exception 'B sees A''s PGs'; end if; end $$;
insert into pgs (name) values ('Sunrise PG');   -- another owner may use the same name
reset role;
select 'ALL MULTI-PG TESTS PASSED';
