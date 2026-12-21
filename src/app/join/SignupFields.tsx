import { todayIST } from "@/lib/rent";
import StayFields from "./StayFields";

/* The tenant's details, shared by the bed QR form and the PG QR form. */
export default function SignupFields() {
  return (
    <>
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
    </>
  );
}
