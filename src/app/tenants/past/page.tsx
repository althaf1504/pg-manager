import Link from "next/link";
import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { fdate, load, type Tenant } from "@/lib/data";
import { pastFilter } from "@/lib/past";
import { inr, PLANS } from "@/lib/rent";
import Shell from "../../Shell";

type Settled = { id: string; refund: number; refunded_on: string | null; deductions: number; deduction_note: string | null };
type Row = Tenant & {
  beds: { label: string; rooms: { name: string } | null } | null;
  payments: { amount: number; method: string | null }[];
  settlements: Settled | Settled[] | null;
};
const PAGE = 50;

/* The record of everyone who has moved out. Tenants are never deleted by the app, so this goes back to the first one. */
export default async function PastTenants({ searchParams }: PageProps<"/tenants/past">) {
  const sp = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const q = (typeof sp.q === "string" ? sp.q : "").trim().slice(0, 60), filter = pastFilter(q);
  const page = Math.max(1, Math.min(1000, Math.floor(Number(sp.page)) || 1));
  const d = await load(db, pg.id);
  let query = db.from("tenants").select("*, beds(label, rooms(name)), payments(amount, method), settlements(id, refund, refunded_on, deductions, deduction_note)")
    .eq("pg_id", pg.id).lte("leave_date", d.today);
  if (filter) query = query.or(filter);
  // one extra row tells whether there is a next page
  const { data, error } = await query.order("leave_date", { ascending: false }).order("id").range((page - 1) * PAGE, page * PAGE);
  const all = (data ?? []) as Row[], rows = all.slice(0, PAGE);
  const link = (p: number) => `/tenants/past?${new URLSearchParams({ ...(q && { q }), page: String(p) })}`;
  return (
    <Shell pgName={pg.name} tab="tenants" pending={d.waiting} openTickets={d.openTickets} error={d.error || error?.message}>
      <div className="list">
        <Link href="/tenants" className="note">‹ Tenants</Link>
        <h2>Past tenants</h2>
        <form className="row" method="get">
          <label style={{ flex: "1 1 240px" }}>Search by name or phone<input name="q" type="search" defaultValue={q} /></label>
          <button className="q" style={{ alignSelf: "end" }}>Search</button>
        </form>
        {!rows.length && <div className="empty"><p>{q ? `No past tenant matches "${q}".` : "Tenants appear here once they have moved out."}</p></div>}
        {rows.map(t => {
          const s = Array.isArray(t.settlements) ? t.settlements[0] : t.settlements;
          // deposit and waived entries only balance the ledger; they are not money received
          const received = t.payments.filter(p => p.method !== "deposit" && p.method !== "waived").reduce((a, p) => a + p.amount, 0);
          return (
            <div className="card" key={t.id}>
              <div className="row between"><h3>{t.name}</h3><span className="note">{t.beds ? `Room ${t.beds.rooms?.name}, bed ${t.beds.label}` : "Removed bed"}</span></div>
              <div className="kv">
                <div><span>Stay</span>{fdate(t.join_date)} to {fdate(t.leave_date)}</div>
                <div><span>Phone</span>{t.phone}</div>
                <div><span>Rent</span>{t.plan === "daily" ? `${inr(t.rate)}/day` : `${inr(t.rent)}/month`} · {PLANS[t.plan]}</div>
                <div><span>Rent received</span>{inr(received)}</div>
                <div><span>Deposit</span>{inr(t.deposit)}</div>
                <div><span>Settlement</span>{!s ? "Not settled" : s.refund > 0 ? `Refund ${inr(s.refund)}, ${s.refunded_on ? `paid ${fdate(s.refunded_on)}` : "not paid yet"}` : s.refund < 0 ? `Owes ${inr(-s.refund)}` : "Settled"}</div>
              </div>
              <details>
                <summary className="note">More details</summary>
                <div className="kv">
                  <div><span>ID proof</span>{t.id_type ? `${t.id_type} ending ${t.id_last4}` : "—"}</div>
                  <div><span>Emergency contact</span>{t.emergency_name ? `${t.emergency_name} · ${t.emergency_phone}` : "—"}</div>
                  <div><span>Email</span>{t.email || "—"}</div>
                  <div><span>Work or study</span>{[t.occupation, t.org].filter(Boolean).join(", ") || "—"}</div>
                  <div><span>Address</span>{t.address || "—"}</div>
                  <div><span>Deductions</span>{s?.deductions ? `${inr(s.deductions)}${s.deduction_note ? ` (${s.deduction_note})` : ""}` : "—"}</div>
                </div>
              </details>
              <div className="row">{s ? <Link className="btn" href={`/settlements/${s.id}`}>Receipt</Link> : <Link className="btn p" href={`/tenants/${t.id}/settle`}>Settle deposit</Link>}<Link className="btn" href={`/tenants/${t.id}`}>All details and ID photo</Link></div>
            </div>
          );
        })}
        {(page > 1 || all.length > PAGE) && (
          <div className="row between">
            {page > 1 ? <Link className="btn" href={link(page - 1)}>Newer</Link> : <span />}
            {all.length > PAGE && <Link className="btn" href={link(page + 1)}>Older</Link>}
          </div>
        )}
      </div>
    </Shell>
  );
}
