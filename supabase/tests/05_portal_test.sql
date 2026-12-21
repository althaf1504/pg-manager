-- Tenant portal. Run after the earlier tests. Any failed check raises.
\set ON_ERROR_STOP 1
create temp table pp as select
  (select pay_token from tenants where name = 'Leela') leela, (select pay_token from tenants where name = 'Asha') asha;
grant select on pp to anon;
set role anon;
do $$ declare j jsonb := get_pay_info((select leela from pp)); begin
  -- Leela was settled in 04 with 6000 paid ahead of 4000 charged
  if (j->'settlement'->>'refund')::int <> 12000 or (j->>'deposit')::int <> 10000 then raise exception 'settlement missing: %', j; end if;
  if jsonb_array_length(j->'payments') <> 1 or j->'payments'->0->>'method' <> 'cash' or j->'payments'->0->>'paid_on' is null then raise exception 'history wrong: %', j->'payments'; end if;
  if (j->>'due_day')::int <> 5 then raise exception 'due day missing'; end if;
end $$;
-- Asha sees only her own payments and no settlement
do $$ declare j jsonb := get_pay_info((select asha from pp)); begin
  if j->'settlement' <> 'null'::jsonb then raise exception 'Asha got a settlement'; end if;
  if exists (select 1 from jsonb_array_elements(j->'payments') e where (e->>'amount')::int = 6000 and e->>'method' = 'cash') then raise exception 'Asha sees Leela''s payment'; end if;
end $$;
reset role;
select 'ALL PORTAL TESTS PASSED';
