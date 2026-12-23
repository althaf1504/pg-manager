import Link from "next/link";
import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { bedName, fdate, load } from "@/lib/data";
import { firstPayment, inr, PLANS, todayIST } from "@/lib/rent";
import Shell from "../Shell";
import { moveOut } from "../actions";
import { clearTenantPin, moveTenant, newPayLink, setTenantPin } from "../owner-actions";
import { randomInt } from "node:crypto";
import { origin } from "@/lib/origin";
import { isLang, LANGS } from "@/lib/reminders";
import { saveLanguage } from "../reminder-actions";
import TenantSearch from "./TenantSearch";

export default async function Tenants({ searchParams }: PageProps<"/tenants">) {
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const [d, past, settled, logins] = await Promise.all([
    load(db, pg.id),
    // the latest tenants who have left, with their settlement if there is one; /tenants/past has them all
    db.from("tenants").select("id,name,leave_date,settlements(id,refund,refunded_on)").eq("pg_id", pg.id)
      .lte("leave_date", todayIST()).order("leave_date", { ascending: false }).limit(10),
    // settled ahead of a leaving date that hasn't come yet: still in the bed
    db.from("tenants").select("id,settlements!inner(id)").eq("pg_id", pg.id).gt("leave_date", todayIST()),
    // which tenants have a login PIN (RLS: only this owner's tenants; the PIN hash itself can't be read)
    db.from("tenant_logins").select("tenant_id,failed,locked_until,updated_at,tenants!inner(pg_id)").eq("tenants.pg_id", pg.id),
  ]);
  const loginOf = new Map(((logins.data ?? []) as { tenant_id: string; failed: number; locked_until: string | null; updated_at: string }[]).map(l => [l.tenant_id, l]));
  type One = { id: string };
  const settledAs = new Map(((settled.data ?? []) as { id: string; settlements: One | One[] }[])
    .map(t => [t.id, Array.isArray(t.settlements) ? t.settlements[0]?.id : t.settlements.id]));
  type Past = { id: string; name: string; leave_date: string; settlements: { id: string; refund: number; refunded_on: string | null } | { id: string; refund: number; refunded_on: string | null }[] | null };
  const pastList = ((past.data ?? []) as Past[]).map(p => ({ ...p, s: Array.isArray(p.settlements) ? p.settlements[0] : p.settlements }));
  const base = await origin();
  const vacant = d.rooms.flatMap(r => r.beds.filter(b => !d.tenantOn.has(b.id)).map(b => ({ id: b.id, label: `Room ${r.name}, bed ${b.label} (${inr(r.rent)}/mo)` })));
  return (
    <Shell pgName={pg.name} tab="tenants" pending={d.waiting} openTickets={d.openTickets} figs={d.figs} ok={ok as string} error={(error as string) || d.error}>
      {!d.current.length ? (
        <div className="empty"><h2 style={{ color: "var(--ink)" }}>No tenants yet</h2><p>Approved tenants appear here with their bed and rent plan.</p></div>
      ) : (
        <TenantSearch people={d.current.map(t => ({ id: t.id, name: t.name, phone: t.phone }))}>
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
              <div className="row"><Link className="btn" href={`/tenants/${t.id}`}>All details and ID photo</Link></div>
              <PayLink t={t} base={base} pg={pg.name} hasPin={loginOf.has(t.id)} />
              <TenantPin t={t} login={loginOf.get(t.id)} base={base} available={!logins.error} />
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
              {settledAs.has(t.id) ? (
                <div className="row">
                  <span style={{ flex: "1 1 240px", color: "var(--warn)" }}>Settled, but keeps the bed until {fdate(t.leave_date)}</span>
                  <Link className="btn" href={`/settlements/${settledAs.get(t.id)}`}>Receipt</Link>
                  <Link className="btn p" href={`/tenants/${t.id}/settle?redo=1`}>Move out now</Link>
                </div>
              ) : <form action={moveOut} className="row">
                <input type="hidden" name="id" value={t.id} />
                <label style={{ flex: "0 1 200px" }}>Leaving date<input type="date" name="leave" defaultValue={t.leave_date ?? d.today} /></label>
                <button className="q" style={{ alignSelf: "end" }}>Set leaving date</button>
                <Link className="btn" href={`/tenants/${t.id}/settle`} style={{ alignSelf: "end" }}>Settle deposit and move out</Link>
              </form>}
            </div>
          ))}
        </TenantSearch>
      )}
      {pastList.length > 0 && (
        <div className="list" style={{ marginTop: 24 }}>
          <div className="row between"><h2>Moved out</h2><Link className="btn" href="/tenants/past">All past tenants</Link></div>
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

function PayLink({ t, base, pg, hasPin }: { t: { id: string; name: string; phone: string; pay_token: string | null }; base: string; pg: string; hasPin: boolean }) {
  if (!t.pay_token) return null;
  const url = `${base}/pay/${t.pay_token}`;
  const digits = t.phone.replace(/\D/g, "");
  const login = hasPin ? ` You can also log in at ${base}/tenant with this phone number and the PIN I gave you.` : "";
  const wa = `https://wa.me/${digits.length === 10 ? "91" + digits : digits}?text=${encodeURIComponent(`Hi ${t.name}, here is your page for ${pg}. See your rent, pay by UPI and check your payments here: ${url}${login}`)}`;
  return (
    <div className="row">
      <span className="note" style={{ overflowWrap: "anywhere", flex: "1 1 260px" }}>Tenant page (rent, payments): {url}</span>
      <a className="btn" href={wa} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>
      <form action={newPayLink}><input type="hidden" name="id" value={t.id} /><button className="q">New link</button></form>
    </div>
  );
}

/* A 6-digit suggestion that the database won't reject as too easy (no repeats like 111111, no runs like 123456). */
function suggestPin() {
  for (;;) {
    const p = String(randomInt(0, 1_000_000)).padStart(6, "0");
    if (!/^(\d)\1{5}$/.test(p) && !"0123456789".includes(p) && !"9876543210".includes(p)) return p;
  }
}

// locked_until is "infinity" after 20 wrong PINs (Date can't parse that, so go by the count)
function pinStatus(login?: { failed: number; locked_until: string | null }) {
  if (!login) return "No PIN yet";
  if (login.failed >= 20) return "Locked: too many wrong PINs. Set a new PIN to unlock.";
  if (login.locked_until && new Date(login.locked_until).getTime() > Date.now()) return "Locked for 15 minutes after 5 wrong PINs";
  return "set";
}

type Login = { failed: number; locked_until: string | null; updated_at: string };

/* No PIN yet: one form to set it. PIN set: a status line, with changing or removing it tucked away
   behind "Change or remove PIN", and removing needs a tick, so it can't be pressed by mistake. */
function TenantPin({ t, login, base, available }: { t: { id: string; name: string }; login?: Login; base: string; available: boolean }) {
  if (!available) return null;   // migration 0011 not applied yet
  const where = <>They log in at <strong style={{ color: "var(--ink)" }}>{base}/tenant</strong> with their phone number and PIN.</>;
  const setForm = (
    <form action={setTenantPin} className="row">
      <input type="hidden" name="id" value={t.id} /><input type="hidden" name="name" value={t.name} />
      <label style={{ flex: "0 1 200px" }}>{login ? "New PIN" : "Login PIN"}
        <input name="pin" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="off" defaultValue={suggestPin()} />
      </label>
      <button className={login ? "q" : "p"} style={{ alignSelf: "end" }}>{login ? "Save new PIN" : "Set PIN"}</button>
      <span className="note" style={{ flex: "1 1 100%" }}>Tell {t.name} this PIN before you save it; it isn&apos;t shown again. {where}</span>
    </form>
  );
  if (!login) return setForm;
  return (
    <div className="list" style={{ gap: 8 }}>
      <p className="note" style={{ margin: 0 }}>Login PIN: <strong style={{ color: "var(--ink)" }}>{pinStatus(login)}</strong> (saved {fdate(login.updated_at.slice(0, 10))}). {where}</p>
      <details>
        <summary className="note" style={{ cursor: "pointer" }}>Change or remove PIN</summary>
        <div className="list" style={{ gap: 8, marginTop: 8 }}>
          {setForm}
          <form action={clearTenantPin} className="row">
            <input type="hidden" name="id" value={t.id} /><input type="hidden" name="name" value={t.name} />
            <label className="row" style={{ flex: "1 1 240px", gap: 6 }}><input type="checkbox" name="sure" required style={{ width: "auto" }} /> Yes, stop {t.name} logging in with a PIN</label>
            <button className="q" style={{ alignSelf: "end" }}>Remove PIN</button>
          </form>
        </div>
      </details>
    </div>
  );
}
