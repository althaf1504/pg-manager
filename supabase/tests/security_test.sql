-- Run after stub_auth.sql, all migrations, signup_test.sql and payments_move_test.sql.
-- Owner B tries to reach owner A's beds and tenants through B's own rows. Any failed check raises.
\set ON_ERROR_STOP 1
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into rooms (pg_id, name, rent) select id, '909', 5000 from pgs;
insert into beds (room_id, label) select id, 'A' from rooms where name = '909';
reset role;
create temp table a as select
  (select b.id from beds b join rooms r on r.id = b.room_id where r.name = '909') bed,
  (select id from tenants where name = 'Asha') asha;
grant select on a to anon, authenticated;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into pgs (name) values ('B PG');
insert into rooms (pg_id, name, rent) select id, 'B1', 1 from pgs;
insert into beds (room_id, label) select id, 'X' from rooms;
reset role;
create temp table b as select b.signup_token tok from beds b join rooms r on r.id = b.room_id where r.name = 'B1';
grant select on b to anon, authenticated;
set role anon;
select submit_signup((select tok from b), 'Fake', '9999999999', null, 'PAN', 'ABCD', 'Other', null, 'x', 'E', '9999999999', current_date, 'long', null);
reset role;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
-- B cannot repoint the request at A's bed
do $$ begin update signup_requests set bed_id = (select bed from a) where name = 'Fake';
  raise exception 'B changed bed_id'; exception when insufficient_privilege then null; end $$;
-- B cannot approve through a direct status change
do $$ declare n int; begin update signup_requests set status = 'approved' where name = 'Fake';
  raise exception 'B set status approved'; exception when check_violation or insufficient_privilege then null; end $$;
-- B can still reject, and only once
update signup_requests set status = 'rejected', decided_at = now() where name = 'Fake' and status = 'pending';
do $$ begin if (select status from signup_requests where name = 'Fake') <> 'rejected' then raise exception 'reject failed'; end if; end $$;
do $$ begin update signup_requests set status = 'pending' where name = 'Fake';
  if (select status from signup_requests where name = 'Fake') <> 'rejected' then raise exception 'B reopened a request'; end if; end $$;
reset role;

-- even if a row is corrupted behind the grants, approve_signup refuses a bed from another PG
set role anon;
select submit_signup((select tok from b), 'Fake2', '9999999999', null, 'PAN', 'ABCD', 'Other', null, 'x', 'E', '9999999999', current_date, 'long', null);
reset role;
update signup_requests set bed_id = (select bed from a) where name = 'Fake2';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin perform approve_signup((select id from signup_requests where name = 'Fake2'), 'cycle', 1, 0, 0);
  raise exception 'B filled A''s bed'; exception when sqlstate 'P0001' then null; end $$;
reset role;
do $$ begin if bed_occupied((select bed from a)) then raise exception 'A''s bed was filled'; end if; end $$;

-- payment claims: B cannot repoint a claim at A's tenant, and confirm refuses one that was
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into tenants (pg_id, name, phone, join_date) select id, 'BT', '9000000009', current_date from pgs;
reset role;
create temp table bt as select pay_token t from tenants where name = 'BT';
grant select on bt to anon;
set role anon;
select submit_payment_claim((select t from bt), to_char(current_date, 'YYYY-MM'), 1, '999999999999', current_date);
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin update payment_claims set tenant_id = (select asha from a) where utr = '999999999999';
  raise exception 'B changed tenant_id'; exception when insufficient_privilege then null; end $$;
do $$ begin update payment_claims set status = 'confirmed' where utr = '999999999999';
  raise exception 'B confirmed without a payment'; exception when check_violation or insufficient_privilege then null; end $$;
reset role;
update payment_claims set tenant_id = (select asha from a) where utr = '999999999999';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin perform confirm_payment_claim((select id from payment_claims where utr = '999999999999'));
  raise exception 'B paid into A''s tenant'; exception when sqlstate 'P0001' then null; end $$;
reset role;
do $$ begin if exists (select 1 from payments where utr = '999999999999') then raise exception 'payment written'; end if; end $$;
select 'ALL SECURITY TESTS PASSED';
