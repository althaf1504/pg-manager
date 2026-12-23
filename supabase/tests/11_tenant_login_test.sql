-- Tenant login with phone + PIN. Run after the earlier tests. Any failed check raises.
-- Fixtures from earlier tests: owner A's Asha (Sunrise PG) and owner C's Asha (Lotus PG) share phone 9000000001.
\set ON_ERROR_STOP 1
create temp table tl as select
  (select t.id from tenants t join pgs p on p.id = t.pg_id where t.name = 'Asha' and p.owner_id = '00000000-0000-0000-0000-00000000000a') asha_a,
  (select t.id from tenants t join pgs p on p.id = t.pg_id where t.name = 'Asha' and p.owner_id = '00000000-0000-0000-0000-00000000000c') asha_c,
  (select t.pay_token from tenants t join pgs p on p.id = t.pg_id where t.name = 'Asha' and p.owner_id = '00000000-0000-0000-0000-00000000000a') tok_a,
  (select t.pay_token from tenants t join pgs p on p.id = t.pg_id where t.name = 'Asha' and p.owner_id = '00000000-0000-0000-0000-00000000000c') tok_c;
grant select on tl to anon, authenticated;

-- owner A sets a PIN for their Asha; bad and easy PINs are refused
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select set_tenant_pin((select asha_a from tl), '482915');
do $$ begin perform set_tenant_pin((select asha_a from tl), '1234'); raise exception 'short PIN accepted';
  exception when sqlstate 'P0001' then null; end $$;
do $$ begin perform set_tenant_pin((select asha_a from tl), '111111'); raise exception 'easy PIN accepted';
  exception when sqlstate 'P0001' then null; end $$;
-- owner A can see the PIN is set, but not its hash
do $$ begin if (select count(*) from tenant_logins) <> 1 then raise exception 'owner can''t see own login row'; end if; end $$;
do $$ begin perform pin_hash from tenant_logins; raise exception 'owner read pin_hash';
  exception when insufficient_privilege then null; end $$;
-- owner A can't set or clear a PIN for owner C's tenant
do $$ begin perform set_tenant_pin((select asha_c from tl), '482915'); raise exception 'A set C''s tenant PIN';
  exception when sqlstate 'P0001' then null; end $$;
reset role;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin if (select count(*) from tenant_logins) <> 0 then raise exception 'C sees A''s login rows'; end if; end $$;
do $$ begin perform clear_tenant_pin((select asha_a from tl)); raise exception 'C cleared A''s tenant PIN';
  exception when sqlstate 'P0001' then null; end $$;
select set_tenant_pin((select asha_c from tl), '730264');   -- same phone, different PIN
reset role;

-- anon: can't touch the table or the owner functions
set role anon;
do $$ begin perform 1 from tenant_logins; raise exception 'anon read tenant_logins';
  exception when insufficient_privilege then null; end $$;
do $$ begin perform set_tenant_pin((select asha_a from tl), '999888'); raise exception 'anon set a PIN';
  exception when insufficient_privilege then null; end $$;

-- right PIN, any phone format, gets the right tenant's token; the other Asha's PIN gets hers
do $$ begin
  if tenant_login('+91 90000 00001', '482915')->>'token' <> (select tok_a from tl) then raise exception 'A login failed'; end if;
  if tenant_login('9000000001', '730264')->>'token' <> (select tok_c from tl) then raise exception 'C login failed'; end if;
  if tenant_login('9000000002', '482915') ? 'token' then raise exception 'wrong phone logged in'; end if;
  if tenant_login('9000000001', 'abc') ? 'token' then raise exception 'junk PIN logged in'; end if;
end $$;
reset role;

-- lockout: wrong PIN counts per login; the 5th wrong try locks both Ashas for 15 minutes
set role anon;
do $$ declare j jsonb; begin
  for i in 1..4 loop j := tenant_login('9000000001', '000001'); if j ? 'token' or j ? 'locked' then raise exception 'try %: %', i, j; end if; end loop;
  j := tenant_login('9000000001', '000001');
  if not (j ? 'locked') then raise exception '5th wrong try did not lock: %', j; end if;
  -- even the right PIN is refused while locked
  if tenant_login('9000000001', '482915') ? 'token' then raise exception 'locked login let the right PIN in'; end if;
end $$;
reset role;
do $$ begin if (select failed from tenant_logins where tenant_id = (select asha_a from tl)) <> 5 then raise exception 'failed count wrong'; end if; end $$;

-- after the 15 minutes, the right PIN works and resets the count
update tenant_logins set locked_until = now() - interval '1 second';
set role anon;
do $$ begin if tenant_login('9000000001', '482915')->>'token' <> (select tok_a from tl) then raise exception 'unlock failed'; end if; end $$;
reset role;
do $$ begin if (select failed from tenant_logins where tenant_id = (select asha_a from tl)) <> 0 then raise exception 'count not reset'; end if; end $$;

-- 20 wrong in total locks until the owner sets a new PIN
update tenant_logins set failed = 19, locked_until = null where tenant_id = (select asha_a from tl);
set role anon;
do $$ begin perform tenant_login('9000000001', '000001'); end $$;
reset role;
do $$ begin if (select locked_until from tenant_logins where tenant_id = (select asha_a from tl)) <> 'infinity' then raise exception 'not locked for good'; end if; end $$;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select set_tenant_pin((select asha_a from tl), '590317');
reset role;
set role anon;
do $$ begin if tenant_login('9000000001', '590317')->>'token' <> (select tok_a from tl) then raise exception 'owner reset did not unlock'; end if; end $$;
reset role;

-- the owner's "New link" changes pay_token, so the old token (kept in a tenant's cookie) stops working
update tenants set pay_token = 'feedfacefeedfacefeedface' where id = (select asha_a from tl);
set role anon;
do $$ begin
  if get_pay_info((select tok_a from tl)) is not null then raise exception 'old token still works'; end if;
  if tenant_login('9000000001', '590317')->>'token' <> 'feedfacefeedfacefeedface' then raise exception 'login did not give new token'; end if;
end $$;
reset role;
update tenants set pay_token = (select tok_a from tl) where id = (select asha_a from tl);

-- owner clears the PIN: no more login
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select clear_tenant_pin((select asha_a from tl));
reset role;
set role anon;
do $$ begin if tenant_login('9000000001', '590317') ? 'token' then raise exception 'cleared PIN still works'; end if; end $$;
reset role;
delete from tenant_logins;
select 'ALL TENANT LOGIN TESTS PASSED';
