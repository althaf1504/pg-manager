"use client";
import { useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { ID_TYPES } from "@/lib/ids";
import { sendSignup, type SignupState } from "./actions";
import IdPhoto, { type Picked } from "./IdPhoto";
import StayFields from "./StayFields";

const RELATIONS = ["Father", "Mother", "Brother", "Sister", "Husband", "Wife", "Relative", "Friend", "Other"];

/* The tenant's details, shared by the bed QR form and the PG QR form. Sent from code rather than a plain
   form post, so an error leaves everything the tenant typed in place. */
export default function SignupForm({ token, kind, today, children }: { token: string; kind: "bed" | "pg"; today: string; children: ReactNode }) {
  const [state, setState] = useState<SignupState | null>(null);
  const [idType, setIdType] = useState("Aadhaar");
  const [busy, startSending] = useTransition();
  const front = useRef<(() => Promise<Picked>) | null>(null), back = useRef<(() => Promise<Picked>) | null>(null);
  const aadhaar = idType === "Aadhaar", retry = !!state?.files;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    startSending(async () => {
      const a = await front.current!(), b = await back.current!();
      const problem = a.error || b.error;
      if (problem) return setState(p => ({ ...p, error: problem }));
      if (a.file) f.set("front", a.file, "front");
      if (b.file) f.set("back", b.file, "back");
      f.set("masked", "yes");   // IdPhoto refused above if an Aadhaar number was still showing
      state?.files?.forEach(p => f.append("files", p));
      try { setState(await sendSignup(f) ?? null); }
      catch (err) {
        // a redirect to the "Request sent" page arrives as a throw that Next.js must see
        if (String((err as { digest?: string })?.digest).startsWith("NEXT_REDIRECT")) throw err;
        setState(p => ({ ...p, error: "That didn't go through. Check your internet and press the button again." }));
      }
    });
  }

  return (
    <form onSubmit={submit} className="card">
      {children}
      <input type="hidden" name="token" value={token} /><input type="hidden" name="kind" value={kind} />

      <h2>About you</h2>
      <label>Full name, as on your ID<input name="name" required maxLength={100} autoComplete="name" /></label>
      <div className="grid">
        <label>Date of birth<input name="dob" type="date" required min="1900-01-01" max={today} autoComplete="bday" /></label>
        <label>Gender<select name="gender" required defaultValue=""><option value="" disabled>Choose</option>{["Male", "Female", "Other"].map(o => <option key={o}>{o}</option>)}</select></label>
        <label>Mobile number<input name="phone" required inputMode="tel" pattern="[0-9+ ]{10,15}" autoComplete="tel" /></label>
        <label>Email (optional)<input name="email" type="email" maxLength={120} autoComplete="email" /></label>
      </div>
      <label>Father, mother or guardian&apos;s name<input name="guardian_name" required maxLength={100} /></label>
      <label>Permanent home address, with PIN code<textarea name="address" rows={2} required maxLength={400} /></label>
      <div className="grid">
        <label>Occupation<select name="occupation">{["Working", "Student", "Other"].map(o => <option key={o}>{o}</option>)}</select></label>
        <label>Company or college<input name="org" maxLength={100} /></label>
        <label>Vehicle number (optional)<input name="vehicle_no" maxLength={20} autoCapitalize="characters" /></label>
      </div>

      <h2>Emergency contact</h2>
      <div className="grid">
        <label>Name<input name="emergency_name" required maxLength={100} /></label>
        <label>Phone<input name="emergency_phone" required inputMode="tel" pattern="[0-9+ ]{10,15}" /></label>
        <label>Related to you as<select name="emergency_relation" required defaultValue=""><option value="" disabled>Choose</option>{RELATIONS.map(o => <option key={o}>{o}</option>)}</select></label>
      </div>

      <h2>Government ID</h2>
      <div className="grid">
        <label>Type<select name="id_type" value={idType} onChange={e => setIdType(e.target.value)}>{ID_TYPES.map(o => <option key={o}>{o}</option>)}</select></label>
        <label>Last 4 {aadhaar ? "digits" : "characters"} only<input key={String(aadhaar)} name="id_last4" required minLength={4} maxLength={4} autoComplete="off"
          pattern={aadhaar ? "[0-9]{4}" : "[A-Za-z0-9]{4}"} inputMode={aadhaar ? "numeric" : "text"} /></label>
      </div>
      <IdPhoto label="Front side" required aadhaar={aadhaar} getRef={front} />
      <IdPhoto label="Back side (optional)" aadhaar={aadhaar} getRef={back} />

      <h2>Your stay</h2>
      <StayFields today={today} />

      <label className="row" style={{ color: "var(--ink)", flexWrap: "nowrap", alignItems: "start" }}><input type="checkbox" required style={{ width: 24, minHeight: 24, marginTop: 0, flex: "none" }} />
        <span>These details are correct, and I agree to the PG owner keeping them and my ID photo to verify me and manage my stay.</span></label>
      <p className="note" style={{ margin: 0 }}>Only the PG owner can open your ID photo. We never store your full ID number as text. If the owner turns down your request, the photo is deleted. You can ask the owner to delete it at any time.</p>
      {state && <p className="err" style={{ margin: 0 }} role="alert">{state.error}</p>}
      <button className="p" disabled={busy} style={{ justifyContent: "center" }}>{busy ? "Sending…" : retry ? "Send the ID photo again" : "Send to owner"}</button>
    </form>
  );
}
