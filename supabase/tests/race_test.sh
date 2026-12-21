#!/usr/bin/env bash
# Two owners' browser tabs approve two different requests for the SAME bed at the same moment.
# Exactly one must win; the other must get "already occupied" or "already decided".
# Usage: PSQL="psql -h HOST -p PORT -U postgres -d DB" supabase/tests/race_test.sh  (after signup_test.sql)
set -euo pipefail
: "${PSQL:?set PSQL}"
$PSQL -q -v ON_ERROR_STOP=1 <<'SQL'
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into rooms (pg_id, name, rent) select id, '303', 6000 from pgs;
insert into beds (room_id, label) select id, 'A' from rooms where name = '303';
reset role;
SQL
TOK=$($PSQL -tA -c "select b.signup_token from beds b join rooms r on r.id=b.room_id where r.name='303'")
for n in Priya Divya; do
  $PSQL -q -c "set role anon; select submit_signup('$TOK','$n','9876543210',null,'PAN','ABCD','Student',null,'x','E','9123456780',current_date,'long',null)" >/dev/null
done
approve() { $PSQL -tA -c "set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
  begin; select approve_signup((select id from signup_requests where name='$1'),'cycle',6000,0,0); select pg_sleep(1); commit;" 2>&1 | tail -1; }
approve Priya > /tmp/race1 & approve Divya > /tmp/race2 & wait
WON=$($PSQL -tA -c "select count(*) from tenants t join beds b on b.id=t.bed_id join rooms r on r.id=b.room_id where r.name='303'")
echo "Priya: $(cat /tmp/race1)"; echo "Divya: $(cat /tmp/race2)"
[ "$WON" = "1" ] && echo "RACE TEST PASSED: one tenant in the bed" || { echo "RACE TEST FAILED: $WON tenants in the bed"; exit 1; }
