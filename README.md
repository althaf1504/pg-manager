# PG manager

Web app for PG (paying guest) owners: rooms and beds, tenants, rent plans, and QR self sign-up.

## How QR sign-up works
1. The owner adds rooms and beds. Every bed gets a secret link, shown as a QR code on the bed's page.
2. A new tenant scans it and fills in a form (no account needed). Only the last 4 characters of their ID are kept.
3. The request appears under **Requests**. The owner picks the rent plan and approves. The tenant is placed in the bed,
   other requests for that bed are rejected, and the bed gets a new QR so the old one stops working.

Tenants never read the database. They can only call two functions, `get_signup_bed` and `submit_signup`, which check the QR token.
Everything else is locked to the owner by row level security (`supabase/migrations/0001_init.sql`).

## Rent plans (`src/lib/rent.ts`, shared with the dashboard)
- `cycle`: full rent due on the join day each month (last day in shorter months)
- `monthly`: full rent for every calendar month the stay touches
- `prorated`: first and last month charged by nights
- `daily`: rate x nights; the leaving day is never charged

## Set up
1. Create a Supabase project. In the SQL editor, run `supabase/migrations/0001_init.sql`.
2. In Supabase, go to Authentication > URL Configuration. Set the Site URL to your app address, and add `<your app>/auth/confirm` as a redirect URL.
3. Copy `.env.example` to `.env.local` and fill it in from Supabase Settings > API (the publishable key, never the secret key).
4. Run `npm install` and then `npm run dev`.

## Tests
- `npm test`: rent maths
- Database rules: `psql -f supabase/tests/stub_auth.sql -f supabase/migrations/0001_init.sql -f supabase/tests/signup_test.sql` on an empty Postgres 15+
