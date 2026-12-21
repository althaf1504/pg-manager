import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { bedName, fdate, load } from "@/lib/data";
import { firstPayment, inr, PLANS } from "@/lib/rent";
import Shell from "../Shell";
import { moveOut } from "../actions";
import { moveTenant, newPayLink } from "../owner-actions";
import { origin } from "@/lib/origin";

export default async function Tenants({ searchParams }: PageProps<"/tenants">) {
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const d = await load(db);
  const base = await origin();
  const vacant = d.rooms.flatMap(r => r.beds.filter(b => !d.tenantOn.has(b.id)).map(b => ({ id: b.id, label: `Room ${r.name}, bed ${b.label} (${inr(r.rent)}/mo)` })));
  return (
    <Shell pgName={pg.name} tab="tenants" pending={d.waiting} figs={d.figs} ok={ok as string} error={(error as string) || d.error}>
      {!d.current.length ? (
        <div className="empty"><h2 style={{ color: "var(--ink)" }}>No tenants yet</h2><p>Approved tenants appear here with their bed and rent plan.</p></div>
      ) : (
        <div className="list">
          {d.current.map(t => (
            <div className="card" key={t.id}>
              <div className="row between"><h3>{t.name}</h3><span className="note">{bedName(t.bed_id ? d.bedIndex.get(t.bed_id) : undefined)}</span></div>
              <div className="kv">
                <div><span>Phone</span>{t.phone}</div>
                <div><span>Joined</span>{fdate(t.join_date)}</div>
                <div><span>Rent plan</span>{PLANS[t.plan]}</div>
                <div><span>Rent</span>{t.plan === "daily" ? `${inr(t.rate)}/day` : `${inr(t.rent)}/month`}</div>
                <div><span>First payment</span>{inr(firstPayment({ join: t.join_date, leave: t.leave_date, plan: t.plan, rent: t.rent, rate: t.rate }, d.today))}</div>
                <div><span>Deposit</span>{inr(t.deposit)}</div>
                <div><span>ID proof</span>{t.id_type ? `${t.id_type} ending ${t.id_last4}` : "—"}</div>
                <div><span>Emergency contact</span>{t.emergency_name ? `${t.emergency_name} · ${t.emergency_phone}` : "—"}</div>
                {t.leave_date && <div><span>Leaving</span>{fdate(t.leave_date)}</div>}
              </div>
              <PayLink t={t} base={base} pg={pg.name} />
              <form action={moveTenant} className="row">
                <input type="hidden" name="id" value={t.id} /><input type="hidden" name="name" value={t.name} />
                <label style={{ flex: "1 1 240px" }}>Move to another bed
                  <select name="bed" defaultValue="" disabled={!vacant.length}>
                    <option value="" disabled>{vacant.length ? "Pick a vacant bed" : "No vacant beds"}</option>
                    {vacant.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
                  </select>
                </label>
                <button className="q" style={{ alignSelf: "end" }} disabled={!vacant.length}>Move</button>
              </form>
              <form action={moveOut} className="row">
                <input type="hidden" name="id" value={t.id} />
                <label style={{ flex: "0 1 200px" }}>Leaving date<input type="date" name="leave" defaultValue={t.leave_date ?? d.today} /></label>
                <button className="q" style={{ alignSelf: "end" }}>Set leaving date</button>
              </form>
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}

function PayLink({ t, base, pg }: { t: { id: string; name: string; phone: string; pay_token: string | null }; base: string; pg: string }) {
  if (!t.pay_token) return null;
  const url = `${base}/pay/${t.pay_token}`;
  const digits = t.phone.replace(/\D/g, "");
  const wa = `https://wa.me/${digits.length === 10 ? "91" + digits : digits}?text=${encodeURIComponent(`Hi ${t.name}, here is your rent link for ${pg}. Pay by UPI and enter the reference number there: ${url}`)}`;
  return (
    <div className="row">
      <span className="note" style={{ overflowWrap: "anywhere", flex: "1 1 260px" }}>Pay link: {url}</span>
      <a className="btn" href={wa} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>
      <form action={newPayLink}><input type="hidden" name="id" value={t.id} /><button className="q">New link</button></form>
    </div>
  );
}
