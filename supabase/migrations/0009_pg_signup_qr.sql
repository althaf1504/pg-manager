-- One sign-up QR for the whole PG. The tenant opens it, sees only the vacant beds (room, bed and
-- rent, never who lives where), picks one and sends the same request as a bed QR would. The owner
-- approves under Requests as before: approve_signup puts the tenant in and rejects the other
-- requests for that bed. Per-bed QRs keep working unchanged.

alter table pgs add column signup_token text unique default encode(extensions.gen_random_bytes(12), 'hex');
-- ADD COLUMN with a volatile default fills every existing PG with its own token
alter table pgs alter column signup_token set not null;

-- What the PG form shows: the PG's name and its vacant beds. Null for an unknown token.
create function get_pg_signup(p_token text)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'pg_name', p.name,
    'beds', coalesce((
      select jsonb_agg(jsonb_build_object('bed_id', b.id, 'room_name', r.name, 'bed_label', b.label, 'rent', r.rent)
                       order by r.name, b.label)
      from rooms r join beds b on b.room_id = r.id
      where r.pg_id = p.id and not bed_occupied(b.id)
    ), '[]'::jsonb))
  from pgs p
  where p_token is not null and p.signup_token = p_token
$$;

-- Send a request for one bed of the PG. The bed must belong to the PG behind the token and be
-- vacant; then it is exactly a bed-QR sign-up, with the same checks and flood limits.
create function submit_pg_signup(
  p_token text, p_bed uuid, p_name text, p_phone text, p_email text, p_id_type text, p_id_last4 text,
  p_occupation text, p_org text, p_address text, p_emergency_name text, p_emergency_phone text,
  p_join_date date, p_stay text, p_days int
) returns void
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
  perform submit_signup(v_bed_token, p_name, p_phone, p_email, p_id_type, p_id_last4, p_occupation, p_org,
    p_address, p_emergency_name, p_emergency_phone, p_join_date, p_stay, p_days);
end $$;

revoke all on function get_pg_signup(text),
  submit_pg_signup(text,uuid,text,text,text,text,text,text,text,text,text,text,date,text,int) from public;
grant execute on function get_pg_signup(text),
  submit_pg_signup(text,uuid,text,text,text,text,text,text,text,text,text,text,date,text,int) to anon, authenticated;
