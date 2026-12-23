import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { bedNameAt, fdate, load, stayOf, type Tenant } from "@/lib/data";
import { istStart } from "@/lib/names";
import { inr, PLANS } from "@/lib/rent";
import { settle } from "@/lib/settle";
import Shell from "../../../Shell";
import SettleForm from "./SettleForm";

export default async function Settle({ params, searchParams }: PageProps<"/tenants/[id]/settle">) {
  const { id } = await params;
  const { leave, redo, ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const [d, tq, pq, sq] = await Promise.all([
    load(db, pg.id),
    db.from("tenants").select("*").eq("id", id).eq("pg_id", pg.id).maybeSingle(),
    db.from("payments").select("tenant_id,month,amount,settlement_id").eq("tenant_id", id),
    db.from("settlements").select("id,leave_date,waived,deductions,deduction_note,refund_method,refunded_on").eq("tenant_id", id).maybeSingle(),
  ]);
  const t = tq.data as Tenant | null;
  if (!t) notFound();
  // Already settled: show the receipt, unless the owner is settling again with another leaving date
  const old = sq.data;
  if (old && redo !== "1") redirect(`/settlements/${old.id}`);
  const lv = typeof leave === "string" && /^\d{4}-\d{2}-\d{2}$/.test(leave) && leave > t.join_date ? leave : old && d.today > t.join_date ? d.today : t.leave_date ?? d.today;
  const pays = (pq.data ?? []).filter(p => !old || p.settlement_id !== old.id).map(p => ({ tenantId: p.tenant_id as string, month: p.month as string, amount: p.amount as number }));
  const s = settle({ ...stayOf(t), deposit: t.deposit }, lv, pays, d.today);
  return (
    <Shell pgName={pg.name} tab="tenants" pending={d.waiting} openTickets={d.openTickets} ok={ok as string} error={(error as string) || tq.error?.message || pq.error?.message}>
      <div className="list narrow">
        <Link href="/tenants" className="note">‹ Tenants</Link>
        <div className="card">
          <h2>Settle and move out: {t.name}</h2>
          <p className="note" style={{ margin: 0 }}>{bedNameAt(d, t.bed_id, t.leave_date && t.leave_date <= d.today ? istStart(t.leave_date) : undefined)} · joined {fdate(t.join_date)} · {PLANS[t.plan]}</p>
          {old && <p className="note" style={{ margin: 0 }}>Already settled for {fdate(old.leave_date)}. Saving below replaces that settlement and its receipt.</p>}
          <form className="row" method="get">
            {old && <input type="hidden" name="redo" value="1" />}
            <label style={{ flex: "0 1 220px" }}>Leaving date<input type="date" name="leave" defaultValue={lv} min={t.join_date} /></label>
            <button className="q" style={{ alignSelf: "end" }}>Work out dues</button>
          </form>
          {lv > d.today && <p style={{ margin: 0, color: "var(--warn)" }}>{t.name} will stay in the bed until {fdate(lv)}.
            {d.today > t.join_date && <> Leaving now? <Link href={`/tenants/${t.id}/settle?leave=${d.today}${old ? "&redo=1" : ""}`}>Use today&apos;s date</Link>.</>}</p>}
          <div className="kv">
            <div><span>Rent up to {fdate(lv)}</span>{inr(s.charged)}</div>
            <div><span>Paid so far</span>{inr(s.paid)}</div>
            <div><span>{s.ahead ? "Paid ahead" : "Rent owed"}</span>{inr(s.ahead || s.owed)}</div>
            <div><span>Deposit held</span>{inr(t.deposit)}</div>
          </div>
          <p className="note" style={{ margin: 0 }}>The leaving day itself is not charged. Change the date and press Work out dues to see the effect of notice days.</p>
        </div>
        <SettleForm key={lv} id={t.id} leave={lv} today={d.today} deposit={t.deposit} owed={s.owed} ahead={s.ahead} old={old} />
      </div>
    </Shell>
  );
}
