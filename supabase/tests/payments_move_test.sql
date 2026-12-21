-- Run after stub_auth.sql, both migrations and signup_test.sql. Any failed check raises.
\set ON_ERROR_STOP 1
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update pgs set upi_id = 'sunrise@okaxis';
insert into rooms (pg_id, name, rent) select id, '202', 8000 from pgs;
insert into beds (room_id, label) select id, 'A' from rooms where name = '202';
insert into tenants (pg_id, bed_id, name, phone, join_date, plan, rent)
  select r.pg_id, b.id, 'Asha', '9000000001', current_date - 40, 'cycle', 7000 from beds b join rooms r on r.id = b.room_id where r.name='101' and b.label='B';
reset role;
create temp table pt as select pay_token t, id from tenants where name = 'Asha';
grant select on pt to anon, authenticated;

-- tenant side: pay info and a claim with the pay link only
set role anon;
do $$ declare j jsonb := get_pay_info((select t from pt)); begin
  if j->>'upi_id' <> 'sunrise@okaxis' or j->>'room' <> '101' or (j->>'rent')::int <> 7000 then raise exception 'pay info wrong: %', j; end if;
  if get_pay_info('nope') is not null then raise exception 'bad token got info'; end if;
end $$;
select submit_payment_claim((select t from pt), to_char(current_date,'YYYY-MM'), 7000, '412345678901', current_date);
do $$ begin perform submit_payment_claim((select t from pt), to_char(current_date,'YYYY-MM'), 7000, '412345678901', current_date);
  raise exception 'same UTR accepted twice'; exception when sqlstate 'P0001' then null; end $$;
do $$ begin perform submit_payment_claim((select t from pt), '2026-12', 7000, '12345', current_date);
  raise exception 'short UTR accepted'; exception when check_violation then null; end $$;
do $$ begin if (select count(*) from payment_claims) + (select count(*) from payments) <> 0 then raise exception 'anon can read money'; end if; end $$;
do $$ begin perform confirm_payment_claim(gen_random_uuid()); raise exception 'anon confirmed';
  exception when insufficient_privilege then null; end $$;
reset role;

-- another owner cannot confirm
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin perform confirm_payment_claim((select id from payment_claims limit 1)); raise exception 'B confirmed';
  exception when sqlstate 'P0001' then null; end $$;
reset role;

-- owner confirms: payment recorded once
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select confirm_payment_claim((select id from payment_claims where utr = '412345678901'));
do $$ begin
  if (select count(*) from payments where utr = '412345678901' and method = 'upi' and amount = 7000) <> 1 then raise exception 'payment not recorded'; end if;
end $$;
do $$ begin perform confirm_payment_claim((select id from payment_claims where utr = '412345678901')); raise exception 'double confirm';
  exception when sqlstate 'P0001' then null; end $$;
reset role;
set role anon;
do $$ begin if jsonb_array_length(get_pay_info((select t from pt))->'payments') <> 1 then raise exception 'tenant does not see payment'; end if; end $$;
reset role;

-- move Asha from 101-B to 202-A
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
create temp table old as select id, signup_token from beds; 
do $$ begin perform move_tenant((select id from tenants where name='Asha'), (select b.id from beds b join rooms r on r.id=b.room_id where r.name='101' and b.label='A'));
  raise exception 'moved into occupied bed'; exception when sqlstate 'P0001' then null; end $$;
select move_tenant((select id from tenants where name='Asha'), (select b.id from beds b join rooms r on r.id=b.room_id where r.name='202'));
do $$ declare b101 uuid := (select b.id from beds b join rooms r on r.id=b.room_id where r.name='101' and b.label='B'); begin
  if (select r.name from tenants t join beds b on b.id=t.bed_id join rooms r on r.id=b.room_id where t.name='Asha') <> '202' then raise exception 'not moved'; end if;
  if bed_occupied(b101) then raise exception 'old bed still occupied'; end if;
  if (select signup_token from beds where id=b101) = (select signup_token from old where id=b101) then raise exception 'old bed QR not refreshed'; end if;
end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin perform move_tenant((select id from tenants limit 1), gen_random_uuid()); raise exception 'B moved';
  exception when sqlstate 'P0001' then null; end $$;
reset role;
select 'ALL PAYMENT AND MOVE TESTS PASSED';
