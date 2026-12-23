-- Government ID photos and fuller details at check-in.
--
-- * The ID photo goes in a PRIVATE storage bucket. Only the owner of that PG can open or delete it.
--   The tenant (anon) can add a file only at a path their own fresh request names, once, within
--   30 minutes. They can never list, read, replace or delete files.
-- * The full Aadhaar number is never stored: only its last 4 digits, and the form makes the tenant
--   hide the first 8 digits on the photo before it leaves their phone.
-- * Older sign-up functions keep their arguments, so the app version from before this migration
--   keeps working until the new one is deployed.

-- ---------- columns ----------
alter table signup_requests
  add column dob date,
  add column gender text check (gender in ('Male','Female','Other')),
  add column guardian_name text check (char_length(guardian_name) between 1 and 100),
  add column emergency_relation text check (char_length(emergency_relation) between 1 and 40),
  add column vehicle_no text check (char_length(vehicle_no) between 1 and 20),
  -- paths in the private "tenant-ids" bucket: <pg id>/<request id>/front or /back
  add column id_files text[] not null default '{}';

alter table tenants
  add column dob date,
  add column gender text check (gender in ('Male','Female','Other')),
  add column guardian_name text check (char_length(guardian_name) between 1 and 100),
  add column emergency_relation text check (char_length(emergency_relation) between 1 and 40),
  add column vehicle_no text check (char_length(vehicle_no) between 1 and 20),
  -- paths in the private "tenant-ids" bucket: <pg id>/<request id>/front or /back
  add column id_files text[] not null default '{}';

alter table signup_requests drop constraint signup_requests_id_type_check;
alter table signup_requests add constraint signup_requests_id_type_check
  check (id_type in ('Aadhaar','PAN','Driving licence','Voter ID','Passport','College / office ID'));

-- ---------- sign-up: same as before, but they now return the new request's id ----------
drop function submit_pg_signup(text,uuid,text,text,text,text,text,text,text,text,text,text,date,text,int);
drop function submit_signup(text,text,text,text,text,text,text,text,text,text,text,date,text,int);

create function submit_signup(
  p_token text, p_name text, p_phone text, p_email text, p_id_type text, p_id_last4 text,
  p_occupation text, p_org text, p_address text, p_emergency_name text, p_emergency_phone text,
  p_join_date date, p_stay text, p_days int
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_bed uuid; v_pg uuid; v_id uuid;
begin
  select b.id, r.pg_id into v_bed, v_pg
  from beds b join rooms r on r.id = b.room_id
  where p_token is not null and b.signup_token = p_token
  for update of b;
  if v_bed is null or bed_occupied(v_bed) then
    raise exception 'This QR code is not active' using errcode = 'P0001';
  end if;
  -- simple flood guard: a bed holds at most 5 pending requests, a PG at most 50
  if (select count(*) from signup_requests where bed_id = v_bed and status = 'pending') >= 5
     or (select count(*) from signup_requests where pg_id = v_pg and status = 'pending') >= 50 then
    raise exception 'Too many pending requests for this bed. Please ask the owner.' using errcode = 'P0001';
  end if;
  if p_join_date < current_date - 7 or p_join_date > current_date + 120 then
    raise exception 'Joining date must be within the next 4 months' using errcode = 'P0001';
  end if;
  insert into signup_requests (pg_id, bed_id, name, phone, email, id_type, id_last4, occupation, org, address,
    emergency_name, emergency_phone, join_date, stay, days)
  values (v_pg, v_bed, trim(p_name), trim(p_phone), nullif(trim(p_email), ''), p_id_type, trim(p_id_last4), p_occupation,
    nullif(trim(p_org), ''), trim(p_address), trim(p_emergency_name), trim(p_emergency_phone), p_join_date, p_stay,
    case when p_stay = 'short' then p_days end)
  returning id into v_id;
  return v_id;
end $$;

create function submit_pg_signup(
  p_token text, p_bed uuid, p_name text, p_phone text, p_email text, p_id_type text, p_id_last4 text,
  p_occupation text, p_org text, p_address text, p_emergency_name text, p_emergency_phone text,
  p_join_date date, p_stay text, p_days int
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_bed_token text;
begin
  if p_token is null or not exists (select 1 from pgs where signup_token = p_token) then
    raise exception 'This QR code is not active' using errcode = 'P0001';
  end if;
  select b.signup_token into v_bed_token
  from beds b join rooms r on r.id = b.room_id join pgs p on p.id = r.pg_id
  where p.signup_token = p_token and b.id = p_bed;
  if v_bed_token is null then
    raise exception 'Please pick a bed from the list' using errcode = 'P0001';
  end if;
  if bed_occupied(p_bed) then
    raise exception 'That bed was just taken. Please pick another one.' using errcode = 'P0001';
  end if;
  return submit_signup(v_bed_token, p_name, p_phone, p_email, p_id_type, p_id_last4, p_occupation, p_org,
    p_address, p_emergency_name, p_emergency_phone, p_join_date, p_stay, p_days);
end $$;

revoke all on function submit_signup(text,text,text,text,text,text,text,text,text,text,text,date,text,int),
  submit_pg_signup(text,uuid,text,text,text,text,text,text,text,text,text,text,date,text,int) from public;
grant execute on function submit_signup(text,text,text,text,text,text,text,text,text,text,text,date,text,int),
  submit_pg_signup(text,uuid,text,text,text,text,text,text,text,text,text,text,date,text,int) to anon, authenticated;

-- The full form. p_bed is null for a bed's own QR, or the picked bed for the PG's QR.
-- p_back says whether a back side will be uploaded too. Returns the paths to upload to.
create function submit_signup_full(p_token text, p_bed uuid, p jsonb, p_back boolean)
returns text[]
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_files text[]; v_dob date := (p->>'dob')::date; v_last4 text := upper(trim(p->>'id_last4'));
begin
  if v_last4 is null or v_last4 !~ '^[A-Z0-9]{4}$' or (p->>'id_type' = 'Aadhaar' and v_last4 !~ '^[0-9]{4}$') then
    raise exception 'Enter only the last 4 characters of the ID (digits for Aadhaar)' using errcode = 'P0001';
  end if;
  if v_dob is null or v_dob > current_date - interval '10 years' or v_dob < date '1900-01-01' then
    raise exception 'Please check the date of birth' using errcode = 'P0001';
  end if;
  if coalesce(p->>'gender', '') = '' or coalesce(trim(p->>'guardian_name'), '') = '' or coalesce(trim(p->>'emergency_relation'), '') = '' then
    raise exception 'Please fill in gender, parent or guardian, and how the emergency contact is related to you' using errcode = 'P0001';
  end if;
  if p_bed is null then
    v_id := submit_signup(p_token, p->>'name', p->>'phone', p->>'email', p->>'id_type', v_last4, p->>'occupation', p->>'org',
      p->>'address', p->>'emergency_name', p->>'emergency_phone', (p->>'join_date')::date, p->>'stay', (p->>'days')::int);
  else
    v_id := submit_pg_signup(p_token, p_bed, p->>'name', p->>'phone', p->>'email', p->>'id_type', v_last4, p->>'occupation', p->>'org',
      p->>'address', p->>'emergency_name', p->>'emergency_phone', (p->>'join_date')::date, p->>'stay', (p->>'days')::int);
  end if;
  update signup_requests set dob = v_dob, gender = p->>'gender', guardian_name = trim(p->>'guardian_name'),
    emergency_relation = trim(p->>'emergency_relation'), vehicle_no = nullif(upper(trim(p->>'vehicle_no')), ''),
    id_files = case when p_back then array[pg_id || '/' || id || '/front', pg_id || '/' || id || '/back']
                    else array[pg_id || '/' || id || '/front'] end
  where id = v_id returning id_files into v_files;
  return v_files;
end $$;

-- ---------- approve: carry the new details and the ID photo over to the tenant ----------
create or replace function approve_signup(p_request uuid, p_plan text, p_rent int, p_rate int, p_deposit int)
returns uuid
language plpgsql security definer set search_path = public as $$
declare r signup_requests; v_bed uuid; v_tenant uuid; v_leave date;
begin
  select bed_id into v_bed from signup_requests where id = p_request;
  if v_bed is null then raise exception 'Request not found' using errcode = 'P0001'; end if;
  perform 1 from beds where id = v_bed for update;          -- lock order: bed, then request
  select * into r from signup_requests where id = p_request for update;
  if r.id is null or not owns_pg(r.pg_id) then raise exception 'Request not found' using errcode = 'P0001'; end if;
  if r.bed_id is distinct from v_bed or bed_pg(r.bed_id) is distinct from r.pg_id then
    raise exception 'Request not found' using errcode = 'P0001';
  end if;
  if r.status <> 'pending' then raise exception 'This request was already decided' using errcode = 'P0001'; end if;
  if bed_occupied(r.bed_id) then raise exception 'That bed is already occupied' using errcode = 'P0001'; end if;
  if p_plan not in ('monthly','cycle','prorated','daily') then raise exception 'Unknown rent plan' using errcode = 'P0001'; end if;
  if r.stay = 'short' and p_plan = 'daily' then v_leave := r.join_date + r.days; end if;

  insert into tenants (pg_id, bed_id, name, phone, email, id_type, id_last4, occupation, org, address,
    emergency_name, emergency_phone, join_date, leave_date, plan, rent, rate, deposit,
    dob, gender, guardian_name, emergency_relation, vehicle_no, id_files)
  values (r.pg_id, r.bed_id, r.name, r.phone, r.email, r.id_type, r.id_last4, r.occupation, r.org, r.address,
    r.emergency_name, r.emergency_phone, r.join_date, v_leave, p_plan,
    greatest(coalesce(p_rent, 0), 0), greatest(coalesce(p_rate, 0), 0), greatest(coalesce(p_deposit, 0), 0),
    r.dob, r.gender, r.guardian_name, r.emergency_relation, r.vehicle_no, r.id_files)
  returning id into v_tenant;

  update signup_requests set status = 'approved', tenant_id = v_tenant, decided_at = now() where id = r.id;
  update signup_requests set status = 'rejected', decided_at = now()
    where bed_id = r.bed_id and status = 'pending' and id <> r.id;
  update beds set signup_token = encode(extensions.gen_random_bytes(12), 'hex') where id = r.bed_id;
  return v_tenant;
end $$;

-- ---------- forget ID photos ----------
-- The app deletes the files from storage first, then calls this to clear the paths. Works on a
-- decided request or a tenant (tenant's own request included) of the caller's PG.
create function clear_id_files(p_files text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  update signup_requests set id_files = '{}' where id_files && p_files and owns_pg(pg_id) and status <> 'pending';
  update tenants set id_files = '{}' where id_files && p_files and owns_pg(pg_id);
end $$;

-- ---------- private storage ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tenant-ids', 'tenant-ids', false, 2097152, array['image/jpeg','image/png','image/webp','application/pdf']);

-- which PG a file belongs to; null for any path that isn't ours
create function id_file_pg(p_name text) returns uuid
language sql immutable set search_path = public as $$
  select case when p_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/(front|back)$'
    then split_part(p_name, '/', 1)::uuid end
$$;

-- a file may be added only at a path named by a pending request made in the last 30 minutes
create function can_upload_id(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select id_file_pg(p_name) is not null and exists (
    select 1 from signup_requests where id = split_part(p_name, '/', 2)::uuid
      and status = 'pending' and created_at > now() - interval '30 minutes' and p_name = any (id_files))
$$;

create policy tenant_ids_upload on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'tenant-ids' and public.can_upload_id(name));
create policy tenant_ids_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'tenant-ids' and public.owns_pg(public.id_file_pg(name)));
create policy tenant_ids_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'tenant-ids' and public.owns_pg(public.id_file_pg(name)));

-- ---------- grants ----------
revoke all on function submit_signup_full(text,uuid,jsonb,boolean), can_upload_id(text) from public;
grant execute on function submit_signup_full(text,uuid,jsonb,boolean), can_upload_id(text) to anon, authenticated;
revoke all on function id_file_pg(text), clear_id_files(text[]) from public, anon;
grant execute on function id_file_pg(text), clear_id_files(text[]) to authenticated;
