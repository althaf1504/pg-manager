import type { Metadata } from "next";
import { supabase } from "@/lib/supabase/server";
import { inr } from "@/lib/rent";
import { submitSignup } from "./actions";
import SignupFields from "../SignupFields";

export const metadata: Metadata = { title: "Join PG", robots: { index: false } };

export default async function Join({ params, searchParams }: PageProps<"/join/[token]">) {
  const { token } = await params;
  const { sent, error } = await searchParams;
  if (sent) return (
    <main className="narrow"><div className="card"><h1>Request sent</h1>
      <p className="ok">Thanks. The owner will review your details and confirm your bed.</p><p className="note">You can close this page.</p></div></main>
  );
  const db = await supabase();
  const { data } = /^[0-9a-f]{24}$/.test(token) ? await db.rpc("get_signup_bed", { p_token: token }) : { data: null };
  const bed = Array.isArray(data) ? data[0] : null;
  if (!bed) return (
    <main className="narrow"><div className="card"><h1>This QR is not active</h1>
      <p className="sub">The bed is already taken or the code was replaced. Ask the PG owner for a new QR.</p></div></main>
  );
  return (
    <main className="narrow">
      <form action={submitSignup} className="card">
        <div><h1>Join {bed.pg_name}</h1><p className="sub">Room {bed.room_name}, bed {bed.bed_label} · {inr(bed.rent)} a month</p></div>
        {error && <p className="err" role="alert">{String(error)}</p>}
        <input type="hidden" name="token" value={token} />
        <SignupFields />
      </form>
    </main>
  );
}
