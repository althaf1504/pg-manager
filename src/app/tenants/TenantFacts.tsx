import type { ReactNode } from "react";
import { fdate, rentText, stayOf, type Tenant } from "@/lib/data";
import { monthLabel, type ToPay } from "@/lib/dues";
import { age } from "@/lib/ids";
import { addM, firstPayment, inr, PLANS } from "@/lib/rent";

type Fact = [string, ReactNode];

/* Everything the owner holds about one tenant, except the ID photo: their room and what they owe first,
   then the rent, personal, work and emergency details. Used on the Tenants list and on the tenant's own page.
   pay is null when the payments couldn't be read: better no amount than a wrong one. */
export default function TenantFacts({ t, today, room, pay, waiting = 0 }: { t: Tenant; today: string; room: string; pay: ToPay | null; waiting?: number }) {
  const left = !!t.leave_date && t.leave_date <= today;
  const groups: [string, Fact[]][] = [
    ["Stay and rent", [
      ["Joined", fdate(t.join_date)],
      ["Leaving date", fdate(t.leave_date)],
      ["Rent", rentText(stayOf(t), today)],
      ["Rent plan", PLANS[t.plan]],
      ["First payment", inr(firstPayment(stayOf(t), today))],
      ["Deposit", inr(t.deposit)],
      ...(t.past_rents?.length ? [["Earlier rent", t.past_rents.map(p => `${inr(p.rent)} until ${monthLabel(addM(p.before, -1))}`).join(", ")] as Fact] : []),
    ]],
    ["Personal", [
      ["Phone", t.phone],
      ["Email", t.email],
      ["Home address", t.address],
      ["Date of birth", t.dob && `${fdate(t.dob)} (${age(t.dob, today)})`],
      ["Gender", t.gender],
      ["Parent or guardian", t.guardian_name],
      ["Vehicle", t.vehicle_no],
      ["ID proof", t.id_type && `${t.id_type} ending ${t.id_last4}`],
    ]],
    ["Work or study", [
      ["Occupation", t.occupation],
      [t.occupation === "Student" ? "College" : t.occupation === "Working" ? "Company" : "Company or college", t.org],
    ]],
    ["Emergency contact", [
      ["Name", t.emergency_name && `${t.emergency_name}${t.emergency_relation ? ` (${t.emergency_relation})` : ""}`],
      ["Phone", t.emergency_phone],
    ]],
  ];
  return (
    <>
      <div className="now">
        <div><span>{left ? "Last room" : "Current room"}</span><b>{room}</b></div>
        <div>
          <span>{pay?.label ?? "To pay now"}</span>
          <b className={pay?.owes ? "owes" : pay ? "ok" : ""}>{pay?.amount ?? "Couldn't load"}{pay?.late && <> <span className="pill">Late</span></>}</b>
          {pay?.note && <small>{pay.note}</small>}
          {waiting > 0 && <small>{inr(waiting)} sent by UPI, waiting for you to confirm under Requests</small>}
        </div>
      </div>
      {groups.map(([title, facts]) => (
        <section key={title} className="facts">
          <h4>{title}</h4>
          <div className="kv">{facts.map(([k, v]) => <div key={k}><span>{k}</span>{v || "—"}</div>)}</div>
        </section>
      ))}
    </>
  );
}
