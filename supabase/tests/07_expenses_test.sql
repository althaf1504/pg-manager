-- Expenses. Run after the earlier tests. Any failed check raises.
\set ON_ERROR_STOP 1
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into expenses (pg_id, spent_on, category, amount, note) select id, current_date, 'electricity', 4200, 'BESCOM' from pgs;
reset role;
create temp table ex as select (select pg_id from expenses limit 1) a_pg;
grant select on ex to anon, authenticated;
set role anon;
do $$ begin perform count(*) from expenses; raise exception 'anon reads expenses'; exception when insufficient_privilege then null; end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin if exists (select 1 from expenses) then raise exception 'B sees A''s expenses'; end if; end $$;
do $$ begin insert into expenses (pg_id, spent_on, category, amount) values ((select a_pg from ex), current_date, 'other', 1);
  raise exception 'B wrote into A''s PG'; exception when insufficient_privilege then null; end $$;
insert into expenses (pg_id, spent_on, category, amount) select id, current_date, 'water', 500 from pgs;
do $$ begin update expenses set pg_id = (select a_pg from ex);
  raise exception 'B moved an expense into A''s PG'; exception when insufficient_privilege then null; end $$;
update expenses set amount = 1 where pg_id = (select a_pg from ex); delete from expenses where pg_id = (select a_pg from ex);
reset role;
do $$ begin if (select amount from expenses where category = 'electricity') <> 4200 then raise exception 'B changed A''s expense'; end if; end $$;
do $$ begin insert into expenses (pg_id, spent_on, category, amount) values ((select a_pg from ex), current_date, 'other', 0);
  raise exception 'zero amount'; exception when check_violation then null; end $$;
select 'ALL EXPENSE TESTS PASSED';
