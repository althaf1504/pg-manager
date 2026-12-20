import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { bedName, fdate, load } from "@/lib/data";
import { firstPayment, inr, PLANS } from "@/lib/rent";
import Shell from "../Shell";
import { moveOut } from "../actions";

export default async function Tenants({ searchParams }: PageProps<"/tenants">) {
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const d = await load(db);
  return (
    <Shell pgName={pg.name} tab="tenants" pending={d.pending.length} figs={d.figs} ok={ok as string} error={(error as string) || d.error}>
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
