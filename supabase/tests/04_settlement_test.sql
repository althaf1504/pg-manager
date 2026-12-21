-- Move-out settlement. Run after the earlier tests. Any failed check raises.
\set ON_ERROR_STOP 1
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into rooms (pg_id, name, rent) select id, '404', 6000 from pgs;
insert into beds (room_id, label) select id, 'A' from rooms where name = '404';
insert into tenants (pg_id, bed_id, name, phone, join_date, plan, rent, deposit)
  select r.pg_id, b.id, 'Leela', '9000000044', current_date - 50, 'cycle', 6000, 10000 from beds b join rooms r on r.id = b.room_id where r.name = '404';
insert into payments (tenant_id, month, amount, method) select id, to_char(current_date - 50, 'YYYY-MM'), 6000, 'cash' from tenants where name = 'Leela';
-- an owner cannot attach a payment to a settlement by hand
do $$ begin insert into payments (tenant_id, month, amount, settlement_id) select id, '2026-01', 1, gen_random_uuid() from tenants where name = 'Leela';
  raise exception 'owner set settlement_id'; exception when insufficient_privilege then null; end $$;
-- and cannot write settlements directly
do $$ begin insert into settlements (pg_id, tenant_id, leave_date, deposit, rent_charged, rent_paid, refund)
  select pg_id, id, current_date, 0, 0, 0, 999999 from tenants where name = 'Leela';
  raise exception 'owner inserted a settlement'; exception when insufficient_privilege then null; end $$;
reset role;
create temp table lt as select id, bed_id bed, (select signup_token from beds where id = tenants.bed_id) tok from tenants where name = 'Leela';
grant select on lt to anon, authenticated;

-- strangers and other owners cannot settle
set role anon;
do $$ begin perform settle_move_out((select id from lt), current_date, 12000, 0, 0, null, null, null);
  raise exception 'anon settled'; exception when insufficient_privilege then null; end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin perform settle_move_out((select id from lt), current_date, 12000, 0, 0, null, null, null);
  raise exception 'B settled A''s tenant'; exception when sqlstate 'P0001' then null; end $$;
do $$ begin if exists (select 1 from settlements) then raise exception 'B sees settlements'; end if; end $$;
reset role;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
-- bad input
do $$ begin perform settle_move_out((select id from lt), current_date - 60, 12000, 0, 0, null, null, null);
  raise exception 'leave before join accepted'; exception when sqlstate 'P0001' then null; end $$;
do $$ begin perform settle_move_out((select id from lt), current_date, 12000, 7000, 0, null, null, null);
  raise exception 'waived more than owed'; exception when sqlstate 'P0001' then null; end $$;
-- 12000 charged, 6000 paid, 1000 waived: 5000 comes out of the 10000 deposit, 1500 deducted, 3500 back
select settle_move_out((select id from lt), current_date, 12000, 1000, 1500, ' Broken chair ', 'upi', null);
do $$ declare s settlements; begin
  select * into s from settlements;
  if s.refund <> 3500 or s.rent_paid <> 6000 or s.deduction_note <> 'Broken chair' or s.refunded_on is null then raise exception 'settlement wrong: %', s; end if;
  if (select sum(amount) from payments where tenant_id = (select id from lt)) <> 12000 then raise exception 'ledger not settled'; end if;
  if (select amount from payments where settlement_id = s.id and method = 'deposit') <> 5000 then raise exception 'deposit payment wrong'; end if;
  if (select leave_date from tenants where id = (select id from lt)) <> current_date then raise exception 'leave date not set'; end if;
  if (select signup_token from beds where id = (select bed from lt)) = (select tok from lt) then raise exception 'QR not replaced'; end if;
end $$;
do $$ begin perform settle_move_out((select id from lt), current_date, 12000, 0, 0, null, null, null);
  raise exception 'settled twice'; exception when sqlstate 'P0001' then null; end $$;
-- the owner may mark the refund paid later, but not change the amounts
update settlements set refund_method = 'cash', refunded_on = current_date;
do $$ begin update settlements set refund = 999999;
  raise exception 'owner changed the refund'; exception when insufficient_privilege then null; end $$;
reset role;

-- B cannot delete or edit A's settlement
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
delete from settlements; update settlements set refund_method = 'other';
reset role;
do $$ begin if (select count(*) from settlements where refund_method = 'cash') <> 1 then raise exception 'B changed A''s settlement'; end if; end $$;

-- undo: deleting removes the payments it wrote; a paid-ahead tenant gets the advance back
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
delete from settlements;
do $$ begin if (select sum(amount) from payments where tenant_id = (select id from lt)) <> 6000 then raise exception 'undo left payments'; end if; end $$;
select settle_move_out((select id from lt), current_date, 4000, 0, 0, null, null, null);
do $$ begin if (select refund from settlements) <> 12000 or (select refunded_on from settlements) is not null then raise exception 'advance not refunded'; end if; end $$;
reset role;
select 'ALL SETTLEMENT TESTS PASSED';
