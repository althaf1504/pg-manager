-- Run after stub_auth.sql and the migration. Any failed check raises and stops the script.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

-- owner A sets up a PG
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into pgs (name) values ('Sunrise PG');
insert into rooms (pg_id, name, rent) select id, '101', 7000 from pgs;
insert into beds (room_id, label) select id, 'A' from rooms;
insert into beds (room_id, label) select id, 'B' from rooms;
reset role;
create temp table tok as select b.label, b.signup_token t, b.id bed, r.pg_id pg from beds b join rooms r on r.id = b.room_id;
grant select on tok to anon, authenticated;

-- a stranger (anon) cannot read any table
set role anon;
do $$ begin if (select count(*) from tenants) + (select count(*) from signup_requests) + (select count(*) from beds) + (select count(*) from pgs) <> 0
  then raise exception 'anon can read data'; end if; end $$;
do $$ begin insert into signup_requests (pg_id, bed_id, name, phone, id_type, id_last4, occupation, address, emergency_name, emergency_phone, join_date, stay)
  select pg, bed, 'x','9999999999','PAN','1234','Other','a','e','9999999999',current_date,'long' from tok;
  raise exception 'anon inserted a request directly'; exception when insufficient_privilege then null; end $$;
-- a wrong token shows nothing and cannot submit
do $$ begin if exists (select 1 from get_signup_bed('nope')) then raise exception 'bad token showed a bed'; end if; end $$;
do $$ begin perform submit_signup('nope','X','9999999999',null,'Aadhaar','1234','Working',null,'addr','E','8888888888',current_date,'long',null);
  raise exception 'bad token accepted'; exception when sqlstate 'P0001' then null; end $$;
-- the right token works
do $$ begin if (select rent from get_signup_bed((select t from tok where label='A'))) <> 7000 then raise exception 'rent wrong'; end if; end $$;
select submit_signup((select t from tok where label='A'),'Ravi','9876543210','','Aadhaar','1234','Working','Infosys','12 MG Road','Meena','9123456780',current_date,'long',null);
select submit_signup((select t from tok where label='A'),'Kiran','9876500000',null,'PAN','ABCD','Student',null,'Hyd','Ram','9123400000',current_date,'short',5);
-- a bad phone is refused by the table check
do $$ begin perform submit_signup((select t from tok where label='A'),'Z','12',null,'Aadhaar','1234','Working',null,'a','E','8888888888',current_date,'long',null);
  raise exception 'bad phone accepted'; exception when check_violation then null; end $$;
reset role;

-- owner B sees none of it and cannot approve it
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin if (select count(*) from signup_requests) + (select count(*) from beds) <> 0 then raise exception 'B saw A data'; end if; end $$;
do $$ begin perform approve_signup((select id from signup_requests limit 1),'cycle',7000,0,7000); raise exception 'B approved';
  exception when sqlstate 'P0001' then null; end $$;
reset role;

-- owner A approves Ravi
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin if (select count(*) from signup_requests where status='pending') <> 2 then raise exception 'expected 2 pending'; end if; end $$;
select approve_signup((select id from signup_requests where name='Ravi'),'cycle',7000,0,7000);
do $$ begin
  if (select status from signup_requests where name='Kiran') <> 'rejected' then raise exception 'other request not rejected'; end if;
  if (select count(*) from tenants where name='Ravi' and plan='cycle' and bed_id is not null) <> 1 then raise exception 'tenant not created'; end if;
  if not exists (select 1 from beds b join tok on tok.label=b.label where b.label='A' and b.signup_token <> tok.t) then raise exception 'QR not replaced'; end if;
end $$;
-- approving again fails
do $$ begin perform approve_signup((select id from signup_requests where name='Ravi'),'cycle',7000,0,0); raise exception 'double approve';
  exception when sqlstate 'P0001' then null; end $$;
reset role;

-- the old QR for bed A is dead
set role anon;
do $$ begin if exists (select 1 from get_signup_bed((select t from tok where label='A'))) then raise exception 'old QR still live'; end if; end $$;
reset role;

-- move out tomorrow: bed still occupied today; move-out date in the past frees it
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select move_out((select id from tenants where name='Ravi'), current_date + 1);
do $$ begin if not bed_occupied((select bed_id from tenants where name='Ravi')) then raise exception 'bed freed too early'; end if; end $$;
reset role;
update tenants set join_date = current_date - 10, leave_date = current_date where name = 'Ravi';
do $$ begin if bed_occupied((select bed_id from tenants where name='Ravi')) then raise exception 'bed not freed'; end if; end $$;
select 'ALL SIGNUP TESTS PASSED';
