import type { Metadata } from "next";
import { supabase } from "@/lib/supabase/server";
import { inr, todayIST } from "@/lib/rent";
import { submitSignup } from "./actions";
import StayFields from "./StayFields";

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
        <label>Full name<input name="name" required maxLength={100} autoComplete="name" /></label>
        <div className="grid">
          <label>Mobile number<input name="phone" required inputMode="tel" pattern="[0-9+ ]{10,15}" autoComplete="tel" /></label>
          <label>Email (optional)<input name="email" type="email" maxLength={120} autoComplete="email" /></label>
        </div>
        <div className="grid">
          <label>ID proof<select name="id_type">{["Aadhaar", "PAN", "Driving licence", "Passport", "College / office ID"].map(o => <option key={o}>{o}</option>)}</select></label>
          <label>Last 4 characters of the ID<input name="id_last4" required minLength={4} maxLength={4} /></label>
        </div>
        <div className="grid">
          <label>Occupation<select name="occupation">{["Working", "Student", "Other"].map(o => <option key={o}>{o}</option>)}</select></label>
          <label>Company or college<input name="org" maxLength={100} /></label>
        </div>
        <label>Home address<textarea name="address" rows={2} required maxLength={400} /></label>
        <div className="grid">
          <label>Emergency contact name<input name="emergency_name" required maxLength={100} /></label>
          <label>Emergency contact phone<input name="emergency_phone" required inputMode="tel" pattern="[0-9+ ]{10,15}" /></label>
        </div>
        <StayFields today={todayIST()} />
        <label className="row" style={{ color: "var(--ink)" }}><input type="checkbox" required style={{ width: 24, minHeight: 24, marginTop: 0 }} /> I confirm these details are correct</label>
        <button className="p">Send to owner</button>
        <p className="note">Your details go only to the PG owner. We store only the last 4 characters of your ID.</p>
      </form>
    </main>
  );
}
