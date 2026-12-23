# PG manager

Web app for PG (paying guest) owners: rooms and beds, tenants, rent plans, and QR self sign-up.

## How QR sign-up works
1. The owner adds rooms and beds. Every bed gets a secret link, shown as a QR code on the bed's page.
2. A new tenant scans it and fills in a form (no account needed). Only the last 4 characters of their ID are kept.
3. The request appears under **Requests**. The owner picks the rent plan and approves. The tenant is placed in the bed,
   other requests for that bed are rejected, and the bed gets a new QR so the old one stops working.

**One QR for the whole PG.** Each PG also has a single sign-up QR (Beds tab > "Show QR", page `/qr`). The tenant scans it,
picks one of the currently vacant beds (they see only room, bed and rent, never who lives there), and fills in the same form.
The request lands under Requests on that bed, exactly like a bed QR request. The owner can replace the PG QR at any time.
Public functions: `get_pg_signup` and `submit_pg_signup` (`supabase/migrations/0009_pg_signup_qr.sql`).

Tenants never read the database. They can only call two functions, `get_signup_bed` and `submit_signup`, which check the QR token.
Everything else is locked to the owner by row level security (`supabase/migrations/0001_init.sql`).

## UPI rent payments (no gateway, no fee)
The owner adds their UPI ID. Each tenant gets a private pay link (Tenants page, "Send on WhatsApp") showing what they owe and an
"Open UPI app" button. After paying, the tenant enters the 12-digit UPI reference (UTR). It shows under Requests, and the owner
confirms it after checking their UPI app. Only then is it recorded as a payment. A reference number can't be used twice.

## Tenant login (phone + PIN, free)
The owner sets a 6-digit PIN per tenant on the Tenants page. The tenant logs in at `/tenant` with their phone number and PIN and
lands on the same "My stay" page as the private link, which keeps working. The PIN is stored only as a bcrypt hash that nobody can
read. 5 wrong PINs lock that login for 15 minutes; 20 lock it until the owner sets a new PIN. Logging in stores the tenant's
link token in an http-only cookie for 30 days, so "New link" on the Tenants page also logs the tenant out everywhere.

## Two people, one bed
Several people can ask for the same bed. Requests are listed oldest first ("Asked first of 2"). Approving one locks the bed in the
database, puts that tenant in, and rejects the rest, so two approvals at the same moment can't both win (`supabase/tests/race_test.sh`).

## Editing rooms and beds
"Edit room" on the Beds tab opens `/rooms/<id>`: rename the room, change its rent, add, rename or delete beds, or delete the room.
A bed or room can be deleted once nobody is staying in it and no sign-up request is waiting. Past tenants, receipts and complaints
keep the room and bed they had (`tenants.past_places`, `tickets.room_name`, `supabase/migrations/0014_delete_empty_rooms.sql`).

A rename applies from that day: past tenants, receipts and earlier months keep the old name (`name_changes`). A new rent starts from
each ticked tenant's next unpaid month; earlier months keep the old rent (`tenants.past_rents`, `rentFor` in `src/lib/rent.ts`). Both need `supabase/migrations/0013_room_history.sql`.

## Rent plans (`src/lib/rent.ts`, shared with the dashboard)
- `cycle`: full rent due on the join day each month (last day in shorter months)
- `monthly`: full rent for every calendar month the stay touches
- `prorated`: first and last month charged by nights
- `daily`: rate x nights; the leaving day is never charged

## Set up
1. Create a Supabase project. In the SQL editor, run `supabase/migrations/0001_init.sql`.
2. In Supabase, go to Authentication > URL Configuration. Set the Site URL to your app address, and add `<your app>/auth/confirm` as a redirect URL.
3. Also run the other files in `supabase/migrations/` in order (0002 to 0014).
4. Copy `.env.example` to `.env.local` and fill it in from Supabase Settings > API (the publishable key, never the secret key).
5. Run `npm install` and then `npm run dev`.

## Tests
- `npm test`: rent maths
- Database rules: on an empty Postgres 15+, run `psql -f supabase/tests/stub_auth.sql -f supabase/migrations/0001_init.sql -f supabase/migrations/0002_upi_claims_move_tenant.sql -f supabase/migrations/0003_security_hardening.sql -f supabase/tests/signup_test.sql -f supabase/tests/payments_move_test.sql -f supabase/tests/security_test.sql`, then the remaining migrations (0004 to 0014) and the numbered `supabase/tests/NN_*_test.sql` files in order, then `PSQL="psql ..." supabase/tests/race_test.sh`
