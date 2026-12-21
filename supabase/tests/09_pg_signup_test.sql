-- One sign-up QR per PG: the tenant sees only vacant beds of that PG and picks one. Any failed check raises.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000c'), ('00000000-0000-0000-0000-00000000000d');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into pgs (name) values ('Lotus PG');
insert into rooms (pg_id, name, rent) select id, '1', 6000 from pgs where name = 'Lotus PG';
insert into rooms (pg_id, name, rent) select id, '2', 8000 from pgs where name = 'Lotus PG';
insert into beds (room_id, label) select r.id, l from rooms r join pgs p on p.id = r.pg_id, unnest(array['A','B']) l where p.name = 'Lotus PG';
-- Asha already lives in room 1 bed A
insert into tenants (pg_id, bed_id, name, phone, join_date)
  select r.pg_id, b.id, 'Asha', '9000000001', current_date - 30 from beds b join rooms r on r.id = b.room_id where r.name = '1' and b.label = 'A'
  and r.pg_id = (select id from pgs where name = 'Lotus PG');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
insert into pgs (name) values ('Other PG');
insert into rooms (pg_id, name, rent) select id, 'X', 5000 from pgs where name = 'Other PG';
insert into beds (room_id, label) select id, 'A' from rooms where name = 'X';
reset role;
create temp table lp as select
  (select signup_token from pgs where name = 'Lotus PG') t,
  (select signup_token from pgs where name = 'Other PG') t_other,
  (select b.id from beds b join rooms r on r.id = b.room_id join pgs p on p.id = r.pg_id where p.name = 'Lotus PG' and r.name = '1' and b.label = 'A') bed_taken,
  (select b.id from beds b join rooms r on r.id = b.room_id join pgs p on p.id = r.pg_id where p.name = 'Lotus PG' and r.name = '2' and b.label = 'B') bed_free,
  (select b.id from beds b join rooms r on r.id = b.room_id where r.name = 'X') bed_other;
grant select on lp to anon, authenticated;

-- every PG got its own token, existing ones included
do $$ begin if exists (select 1 from pgs where signup_token is null or signup_token !~ '^[0-9a-f]{24}$')
  or (select count(distinct signup_token) from pgs) <> (select count(*) from pgs) then raise exception 'PG tokens missing or shared'; end if; end $$;

set role anon;
-- anon still reads no table, so tokens stay secret
do $$ begin if (select count(*) from pgs) <> 0 then raise exception 'anon can read pgs'; end if; end $$;
do $$ begin if get_pg_signup('nope') is not null or get_pg_signup(null) is not null then raise exception 'bad token showed a PG'; end if; end $$;
-- the right token lists the 3 vacant beds, with no tenant details
do $$ declare j jsonb := get_pg_signup((select t from lp)); begin
  if j->>'pg_name' <> 'Lotus PG' then raise exception 'wrong PG name'; end if;
  if jsonb_array_length(j->'beds') <> 3 then raise exception 'expected 3 vacant beds, got %', j->'beds'; end if;
  if exists (select 1 from jsonb_array_elements(j->'beds') e where (e->>'bed_id')::uuid = (select bed_taken from lp)) then raise exception 'occupied bed listed'; end if;
  if j::text ~* 'asha|9000000001' then raise exception 'tenant details leaked'; end if;
  if (select (e->>'rent')::int from jsonb_array_elements(j->'beds') e where (e->>'bed_id')::uuid = (select bed_free from lp)) <> 8000 then raise exception 'rent wrong'; end if;
end $$;
-- can't take an occupied bed, a bed of another PG, a bed of an unknown PG
do $$ begin perform submit_pg_signup((select t from lp),(select bed_taken from lp),'X','9999999999',null,'PAN','1234','Working',null,'a','E','8888888888',current_date,'long',null);
  raise exception 'occupied bed accepted'; exception when sqlstate 'P0001' then null; end $$;
do $$ begin perform submit_pg_signup((select t from lp),(select bed_other from lp),'X','9999999999',null,'PAN','1234','Working',null,'a','E','8888888888',current_date,'long',null);
  raise exception 'other PG bed accepted'; exception when sqlstate 'P0001' then null; end $$;
do $$ begin perform submit_pg_signup('nope',(select bed_free from lp),'X','9999999999',null,'PAN','1234','Working',null,'a','E','8888888888',current_date,'long',null);
  raise exception 'bad token accepted'; exception when sqlstate 'P0001' then null; end $$;
-- two people ask for the same free bed: both become pending requests on that bed
select submit_pg_signup((select t from lp),(select bed_free from lp),'Nikhil','9876543211',null,'Aadhaar','1111','Working',null,'Pune','Ma','9123456781',current_date,'long',null);
select submit_pg_signup((select t from lp),(select bed_free from lp),'Omar','9876543212',null,'PAN','2222','Student',null,'Hyd','Pa','9123456782',current_date + 2,'short',4);
-- the bed QR's own checks still apply (bad phone)
do $$ begin perform submit_pg_signup((select t from lp),(select bed_free from lp),'Z','12',null,'PAN','1234','Working',null,'a','E','8888888888',current_date,'long',null);
  raise exception 'bad phone accepted'; exception when check_violation then null; end $$;
reset role;

-- the owner sees both, approves the oldest; the other is rejected and the bed leaves the PG list
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin if (select count(*) from signup_requests where bed_id = (select bed_free from lp) and status = 'pending') <> 2 then raise exception 'expected 2 pending'; end if; end $$;
select approve_signup((select id from signup_requests where name = 'Nikhil'), 'cycle', 8000, 0, 8000);
do $$ begin if (select status from signup_requests where name = 'Omar') <> 'rejected' then raise exception 'Omar not rejected'; end if; end $$;
-- owner D can't see or change C's PG token
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
update pgs set signup_token = 'hijack' where name = 'Lotus PG';
reset role;
do $$ begin if (select signup_token from pgs where name = 'Lotus PG') <> (select t from lp) then raise exception 'D changed C token'; end if; end $$;
set role anon;
do $$ begin if jsonb_array_length(get_pg_signup((select t from lp))->'beds') <> 2 then raise exception 'filled bed still listed'; end if; end $$;
reset role;
-- the owner replaces the PG QR: the old link stops working
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
update pgs set signup_token = 'aaaaaaaaaaaaaaaaaaaaaaaa' where name = 'Lotus PG';
reset role;
set role anon;
do $$ begin if get_pg_signup((select t from lp)) is not null then raise exception 'old PG QR still live'; end if; end $$;
reset role;
select 'ALL PG SIGNUP TESTS PASSED';
