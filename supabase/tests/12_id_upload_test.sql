-- ID photos: only the tenant's own fresh request can add one, only that PG's owner can open it. Any failed check raises.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-000000000121'), ('00000000-0000-0000-0000-000000000122');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000121';
insert into pgs (name) values ('ID PG');
insert into rooms (pg_id, name, rent) select id, '1', 6000 from pgs where name = 'ID PG';
insert into beds (room_id, label) select r.id, l from rooms r join pgs p on p.id = r.pg_id, unnest(array['A','B']) l where p.name = 'ID PG';
reset role; reset request.jwt.claim.sub;
create temp table k as select p.id pg, p.signup_token t, b.id bed, b.signup_token bt,
  '{"name":"Ravi","phone":"9876500012","email":"","id_type":"Aadhaar","id_last4":"4321","occupation":"Working","org":"","address":"Pune","emergency_name":"Ma","emergency_phone":"9123456700","stay":"long","dob":"2000-05-01","gender":"Male","guardian_name":"Suresh","emergency_relation":"Mother","vehicle_no":"ts09ab1234"}'::jsonb
    || jsonb_build_object('join_date', current_date) d
  from pgs p join rooms r on r.pg_id = p.id join beds b on b.room_id = r.id where p.name = 'ID PG' and b.label = 'A';
grant select on k to anon, authenticated;
create temp table f (who text, files text[]); grant all on f to anon, authenticated;

set role anon;
-- a full Aadhaar number, letters in Aadhaar, a missing or silly birth date are refused
do $$ declare bad jsonb; begin
  foreach bad in array array['{"id_last4":"123412341234"}','{"id_last4":"12AB"}','{"dob":null}','{"dob":"2099-01-01"}','{"guardian_name":" "}']::jsonb[] loop
    begin perform submit_signup_full(t, bed, d || bad, false) from k; raise exception 'accepted %', bad using errcode = 'XX000';
    exception when sqlstate 'P0001' then null; end;
  end loop; end $$;
insert into f select 'ravi', submit_signup_full(t, bed, d, true) from k;                                  -- PG QR, front and back
insert into f select 'omar', submit_signup_full(bt, null, d || '{"name":"Omar","id_type":"Voter ID","id_last4":"ab12"}', false) from k;  -- bed QR
do $$ begin if (select cardinality(files) from f where who = 'ravi') <> 2 or (select cardinality(files) from f where who = 'omar') <> 1 then raise exception 'wrong paths'; end if; end $$;
insert into storage.objects (bucket_id, name) select 'tenant-ids', unnest(files) from f;
-- not twice, not a side that wasn't named, not a made-up path
do $$ begin insert into storage.objects (bucket_id, name) select 'tenant-ids', files[1] from f where who = 'ravi'; raise exception 'uploaded twice' using errcode = 'XX000';
  exception when unique_violation then null; end $$;
do $$ declare p text; begin
  foreach p in array array[(select replace(files[1], 'front', 'back') from f where who = 'omar'), 'x/front', (select pg from k) || '/' || gen_random_uuid() || '/front', (select files[1] from f where who = 'omar') || '/../x'] loop
    begin insert into storage.objects (bucket_id, name) values ('tenant-ids', p); raise exception 'uploaded to %', p using errcode = 'XX000';
    exception when insufficient_privilege then null; end;
  end loop; end $$;
-- the public can't see or remove any file, nor read requests
do $$ begin if exists (select 1 from storage.objects) or exists (select 1 from signup_requests) then raise exception 'anon can read'; end if; end $$;
delete from storage.objects;
do $$ begin perform clear_id_files(array['x']); raise exception 'anon cleared' using errcode = 'XX000'; exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin if (select count(*) from storage.objects) <> 3 then raise exception 'anon deleted files'; end if; end $$;

-- another owner sees, deletes and clears nothing
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000122';
insert into pgs (name) values ('Nosy PG');
do $$ begin if exists (select 1 from storage.objects) then raise exception 'other owner can open an ID'; end if; end $$;
delete from storage.objects;
select clear_id_files(files) from f;
reset role;
do $$ begin if (select count(*) from storage.objects) <> 3 or (select count(*) from signup_requests where cardinality(id_files) > 0 and pg_id = (select pg from k)) <> 2 then raise exception 'other owner removed IDs'; end if; end $$;

-- the owner sees all three; approving carries details and photo to the tenant
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000121';
do $$ begin if (select count(*) from storage.objects) <> 3 then raise exception 'owner cannot open IDs'; end if; end $$;
select approve_signup((select id from signup_requests where name = 'Ravi' and id_files = (select files from f where who = 'ravi')), 'cycle', 6000, 0, 6000);
do $$ declare t tenants; begin select * into t from tenants where phone = '9876500012';
  if t.dob <> '2000-05-01' or t.gender <> 'Male' or t.guardian_name <> 'Suresh' or t.emergency_relation <> 'Mother' or t.vehicle_no <> 'TS09AB1234'
     or t.id_last4 <> '4321' or t.id_files <> (select files from f where who = 'ravi') then raise exception 'details lost: %', t; end if; end $$;
-- Omar was rejected with it: the owner clears his photo, Ravi's stays
delete from storage.objects where name = any ((select files from f where who = 'omar')::text[]);
select clear_id_files((select files from f where who = 'omar'));
do $$ begin if (select count(*) from storage.objects) <> 2 or (select cardinality(id_files) from tenants where phone = '9876500012') <> 2
  or (select cardinality(id_files) from signup_requests where name = 'Omar' and pg_id = (select pg from k)) <> 0 then raise exception 'clear went wrong'; end if; end $$;
reset role;
-- once decided, or after 30 minutes, nothing more can be added
delete from storage.objects;
set role anon;
do $$ begin insert into storage.objects (bucket_id, name) select 'tenant-ids', files[1] from f where who = 'ravi'; raise exception 'late upload' using errcode = 'XX000';
  exception when insufficient_privilege then null; end $$;
reset role;
insert into f select 'late', submit_signup_full(signup_token, null, (select d from k) || '{"name":"Late"}', false) from beds where label = 'B' and room_id = (select room_id from beds where id = (select bed from k));
update signup_requests set created_at = now() - interval '31 minutes' where name = 'Late';
do $$ begin if can_upload_id((select files[1] from f where who = 'late')) then raise exception 'stale request can upload'; end if; end $$;
select 'ALL ID UPLOAD TESTS PASSED';
