-- Reminder fields: defaults, checks, and owner B still can't touch owner A's tenants. Any failed check raises.
\set ON_ERROR_STOP 1
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin if (select language from tenants where name = 'Asha') <> 'en' then raise exception 'default language not en'; end if; end $$;
do $$ begin if (select remind_days_before from pgs where name = 'Sunrise PG') <> 3 then raise exception 'default heads-up not 3 days'; end if; end $$;
update tenants set language = 'te', last_reminded_on = current_date where name = 'Asha';
update pgs set late_fee = 200, remind_days_before = 2 where name = 'Sunrise PG';
do $$ begin update tenants set language = 'fr' where name = 'Asha'; raise exception 'bad language accepted';
  exception when check_violation then null; end $$;
do $$ begin update pgs set late_fee = -5 where name = 'Sunrise PG'; raise exception 'negative late fee accepted';
  exception when check_violation then null; end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
update tenants set language = 'hi' where name = 'Asha';   -- RLS: matches no rows for B
reset role;
do $$ begin if (select language from tenants where name = 'Asha') <> 'te' then raise exception 'B changed A''s tenant'; end if; end $$;
