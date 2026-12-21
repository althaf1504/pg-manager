import Link from "next/link";
import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { bedName, fdate, load } from "@/lib/data";
import { firstPayment, inr, PLANS } from "@/lib/rent";
import Shell from "../Shell";
import { moveOut } from "../actions";
import { moveTenant, newPayLink } from "../owner-actions";
import { origin } from "@/lib/origin";
import { isLang, LANGS } from "@/lib/reminders";
import { saveLanguage } from "../reminder-actions";

export default async function Tenants({ searchParams }: PageProps<"/tenants">) {
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const [d, past] = await Promise.all([
    load(db, pg.id),
    // tenants who have left (or are leaving), newest first, with their settlement if there is one
    db.from("tenants").select("id,name,leave_date,settlements(id,refund,refunded_on)").eq("pg_id", pg.id)
      .not("leave_date", "is", null).order("leave_date", { ascending: false }).limit(40),
  ]);
  type Past = { id: string; name: string; leave_date: string; settlements: { id: string; refund: number; refunded_on: string | null } | { id: string; refund: number; refunded_on: string | null }[] | null };
  const pastList = ((past.data ?? []) as Past[]).map(p => ({ ...p, s: Array.isArray(p.settlements) ? p.settlements[0] : p.settlements }))
    .filter(p => p.leave_date <= d.today || p.s);
  const base = await origin();
  const vacant = d.rooms.flatMap(r => r.beds.filter(b => !d.tenantOn.has(b.id)).map(b => ({ id: b.id, label: `Room ${r.name}, bed ${b.label} (${inr(r.rent)}/mo)` })));
  return (
    <Shell pgName={pg.name} tab="tenants" pending={d.waiting} openTickets={d.openTickets} figs={d.figs} ok={ok as string} error={(error as string) || d.error}>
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
              <form action={saveLanguage} className="row">
                <input type="hidden" name="id" value={t.id} /><input type="hidden" name="name" value={t.name} />
                <label style={{ flex: "0 1 240px" }}>Reminder language
                  <select name="language" defaultValue={isLang(t.language) ? t.language : "en"}>
                    {Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <button className="q" style={{ alignSelf: "end" }}>Save language</button>
              </form>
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
                <Link className="btn" href={`/tenants/${t.id}/settle`} style={{ alignSelf: "end" }}>Settle deposit and move out</Link>
              </form>
            </div>
          ))}
        </div>
      )}
      {pastList.length > 0 && (
        <div className="list" style={{ marginTop: 24 }}>
          <h2>Moved out</h2>
          {pastList.map(p => (
            <div className="card row between" key={p.id}>
              <span><strong>{p.name}</strong> <span className="note">· left {fdate(p.leave_date)}</span></span>
              {p.s ? (
                <Link className="btn" href={`/settlements/${p.s.id}`}>
                  {p.s.refund > 0 ? `Refund ${inr(p.s.refund)}${p.s.refunded_on ? " · paid" : " · not paid yet"}` : p.s.refund < 0 ? `Owes ${inr(-p.s.refund)}` : "Settled"} · receipt
                </Link>
              ) : <Link className="btn p" href={`/tenants/${p.id}/settle`}>Settle deposit</Link>}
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
  const wa = `https://wa.me/${digits.length === 10 ? "91" + digits : digits}?text=${encodeURIComponent(`Hi ${t.name}, here is your page for ${pg}. See your rent, pay by UPI and check your payments here: ${url}`)}`;
  return (
    <div className="row">
      <span className="note" style={{ overflowWrap: "anywhere", flex: "1 1 260px" }}>Tenant page (rent, payments): {url}</span>
      <a className="btn" href={wa} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>
      <form action={newPayLink}><input type="hidden" name="id" value={t.id} /><button className="q">New link</button></form>
    </div>
  );
}
