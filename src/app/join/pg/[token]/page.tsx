import type { Metadata } from "next";
import { supabase } from "@/lib/supabase/server";
import { inr } from "@/lib/rent";
import { submitPgSignup } from "./actions";
import SignupFields from "../../SignupFields";
import { isToken } from "../../signup-args";

export const metadata: Metadata = { title: "Join PG", robots: { index: false } };

type PgSignup = { pg_name: string; beds: { bed_id: string; room_name: string; bed_label: string; rent: number }[] };

/* The PG's single sign-up QR: the tenant picks one of the vacant beds. Only room, bed and rent are shown. */
export default async function JoinPg({ params, searchParams }: PageProps<"/join/pg/[token]">) {
  const { token } = await params;
  const { sent, error } = await searchParams;
  if (sent) return (
    <main className="narrow"><div className="card"><h1>Request sent</h1>
      <p className="ok">Thanks. The owner will review your details and confirm your bed.</p><p className="note">You can close this page.</p></div></main>
  );
  const db = await supabase();
  const { data } = isToken(token) ? await db.rpc("get_pg_signup", { p_token: token }) : { data: null };
  const pg = data as PgSignup | null;
  if (!pg) return (
    <main className="narrow"><div className="card"><h1>This QR is not active</h1>
      <p className="sub">The code was replaced. Ask the PG owner for the new QR.</p></div></main>
  );
  if (!pg.beds.length) return (
    <main className="narrow"><div className="card"><h1>{pg.pg_name} is full</h1>
      <p className="sub">There are no vacant beds right now. Please check with the owner.</p></div></main>
  );
  const rooms = [...new Set(pg.beds.map(b => b.room_name))];
  return (
    <main className="narrow">
      <form action={submitPgSignup} className="card">
        <div><h1>Join {pg.pg_name}</h1><p className="sub">{pg.beds.length} bed{pg.beds.length > 1 ? "s" : ""} free. Pick one, then fill in your details.</p></div>
        {error && <p className="err" role="alert">{String(error)}</p>}
        <input type="hidden" name="token" value={token} />
        <label>Bed
          <select name="bed" required defaultValue="">
            <option value="" disabled>Choose a vacant bed</option>
            {rooms.map(r => (
              <optgroup key={r} label={`Room ${r}`}>
                {pg.beds.filter(b => b.room_name === r).map(b => (
                  <option key={b.bed_id} value={b.bed_id}>Room {r}, bed {b.bed_label} · {inr(b.rent)} a month</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <SignupFields />
      </form>
    </main>
  );
}
