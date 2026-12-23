import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { fdate, load, placeOf } from "@/lib/data";
import { istStart, type PastPlace } from "@/lib/names";
import { inr, todayIST } from "@/lib/rent";
import { markRefunded, undoSettlement } from "../../settle-actions";
import PrintButton from "./PrintButton";

type Row = { id: string; tenant_id: string; leave_date: string; deposit: number; rent_charged: number; rent_paid: number; waived: number;
  deductions: number; deduction_note: string | null; refund: number; refund_method: string | null; refunded_on: string | null; created_at: string;
  tenants: { name: string; phone: string; join_date: string; bed_id: string | null; past_places: PastPlace[] } | null };
const METHODS: Record<string, string> = { upi: "UPI", cash: "Cash", bank: "Bank transfer", other: "Other" };

/* Refund receipt. Printable on its own: the browser's print dialog can save it as a PDF. */
export default async function Receipt({ params, searchParams }: PageProps<"/settlements/[id]">) {
  const { id } = await params;
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const [d, { data }] = await Promise.all([load(db, pg.id), db.from("settlements").select("*, tenants(name, phone, join_date, bed_id, past_places)")
    .eq("id", id).eq("pg_id", pg.id).maybeSingle()]);
  const s = data as Row | null;
  if (!s) notFound();
  const t = s.tenants, ahead = Math.max(0, s.rent_paid - s.rent_charged), dues = Math.max(0, s.rent_charged - s.rent_paid) - s.waived;
  const today = todayIST();
  // the receipt keeps the names from when it was made, or from the leaving day if that was earlier
  const place = t ? placeOf(d, t, Math.min(Date.parse(s.created_at), istStart(s.leave_date))) : "—";
  return (
    <main className="narrow">
      <div className="row between noprint" style={{ marginBottom: 16 }}>
        <Link href="/tenants" className="note">‹ Tenants</Link>
        <PrintButton />
      </div>
      {error && <p className="err noprint" role="alert">{String(error)}</p>}
      {ok && <p className="ok noprint" role="status">{String(ok)}</p>}
      {s.leave_date > today && (
        <div className="card noprint" style={{ marginBottom: 16 }}>
          <p style={{ margin: 0, color: "var(--warn)" }}>{t?.name} is settled but not moved out yet. They keep the bed until {fdate(s.leave_date)}.</p>
          <Link className="btn p" style={{ justifySelf: "start" }} href={`/tenants/${s.tenant_id}/settle?redo=1`}>Leaving earlier? Move out now</Link>
        </div>
      )}
      <div className="card receipt">
        <div><h2>{pg.name}</h2><p className="sub" style={{ margin: 0 }}>Move-out settlement and deposit refund</p></div>
        <div className="kv">
          <div><span>Tenant</span>{t?.name}</div>
          <div><span>Phone</span>{t?.phone}</div>
          <div><span>Room and bed</span>{place}</div>
          <div><span>Stay</span>{fdate(t?.join_date)} to {fdate(s.leave_date)}</div>
          <div><span>Settled on</span>{fdate(s.created_at.slice(0, 10))}</div>
          <div><span>Receipt no.</span>{s.id.slice(0, 8).toUpperCase()}</div>
        </div>
        <table className="sum">
          <tbody>
            <tr><td>Deposit held</td><td>{inr(s.deposit)}</td></tr>
            <tr><td>Rent for the stay</td><td>{inr(s.rent_charged)}</td></tr>
            <tr><td>Rent paid</td><td>{inr(s.rent_paid)}</td></tr>
            {ahead > 0 && <tr><td>Rent paid ahead, returned</td><td>+ {inr(ahead)}</td></tr>}
            {s.waived > 0 && <tr><td>Rent waived by owner</td><td>{inr(s.waived)}</td></tr>}
            <tr><td>Rent dues taken from deposit</td><td>− {inr(Math.max(0, dues))}</td></tr>
            <tr><td>Deductions{s.deduction_note ? `: ${s.deduction_note}` : ""}</td><td>− {inr(s.deductions)}</td></tr>
            <tr className="total"><td>{s.refund >= 0 ? "Refund to tenant" : "Balance owed by tenant"}</td><td>{inr(Math.abs(s.refund))}</td></tr>
          </tbody>
        </table>
        {s.refund > 0 && <p style={{ margin: 0 }}>{s.refunded_on ? `Refund paid by ${METHODS[s.refund_method ?? "other"]} on ${fdate(s.refunded_on)}.` : "Refund not paid yet."}</p>}
        <div className="sign"><span>Owner</span><span>Tenant</span></div>
      </div>
      {s.refund > 0 && !s.refunded_on && (
        <form action={markRefunded} className="card noprint" style={{ marginTop: 16 }}>
          <input type="hidden" name="id" value={s.id} />
          <h3>Mark the refund as paid</h3>
          <div className="grid">
            <label>Paid by<select name="method" defaultValue="upi">{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Paid on<input name="refunded_on" type="date" defaultValue={today} max={today} /></label>
          </div>
          <button className="p">Mark as paid</button>
        </form>
      )}
      <details className="noprint" style={{ marginTop: 16 }}>
        <summary>Made a mistake? Undo this settlement</summary>
        <form action={undoSettlement} className="card">
          <input type="hidden" name="id" value={s.id} /><input type="hidden" name="tenant" value={s.tenant_id} />
          <p className="note" style={{ margin: 0 }}>This deletes the receipt and the deposit and waiver entries it added to the rent ledger. You can settle again after.</p>
          <button className="q">Undo settlement</button>
        </form>
      </details>
    </main>
  );
}
