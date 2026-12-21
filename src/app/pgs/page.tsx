import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { load } from "@/lib/data";
import { addM, inr, todayIST } from "@/lib/rent";
import { monthLabel } from "@/lib/dues";
import Shell from "../Shell";
import { addPg, savePgSettings, switchPg } from "../pg-actions";
import { saveReminderSettings } from "../reminder-actions";

/* All of the owner's PGs side by side, PG settings, and adding another PG. */
export default async function Pgs({ searchParams }: PageProps<"/pgs">) {
  const { ok, error } = await searchParams;
  const { db, user, pg, pgs } = await ownerContext();
  if (!user || !pg) redirect("/");
  const today = todayIST(), ym = today.slice(0, 7), from = ym + "-01", to = addM(ym, 1) + "-01";
  // no pg filter here on purpose: row level security already limits every query to this owner's PGs
  const [d, rq, tq, sq, kq, pq, eq] = await Promise.all([
    load(db, pg.id),
    db.from("rooms").select("pg_id,beds(id)"),
    db.from("tenants").select("pg_id,bed_id").or(`leave_date.is.null,leave_date.gt.${today}`),
    db.from("signup_requests").select("pg_id").eq("status", "pending"),
    db.from("tickets").select("pg_id").neq("status", "resolved"),
    db.from("payments").select("amount,method,tenants!inner(pg_id)").gte("paid_on", from).lt("paid_on", to).neq("method", "waived"),
    db.from("expenses").select("pg_id,amount").gte("spent_on", from).lt("spent_on", to),
  ]);
  const count = <T extends { pg_id: string }>(rows: T[] | null, id: string) => (rows ?? []).filter(r => r.pg_id === id).length;
  const rows = pgs.map(p => {
    const beds = (rq.data ?? []).filter(r => r.pg_id === p.id).reduce((s, r) => s + ((r.beds as unknown[]) ?? []).length, 0);
    const occupied = new Set((tq.data ?? []).filter(t => t.pg_id === p.id && t.bed_id).map(t => t.bed_id)).size;
    const income = ((pq.data ?? []) as unknown as { amount: number; tenants: { pg_id: string } }[]).filter(x => x.tenants.pg_id === p.id).reduce((s, x) => s + x.amount, 0);
    const spent = (eq.data ?? []).filter(x => x.pg_id === p.id).reduce((s, x) => s + (x.amount as number), 0);
    return { p, beds, vacant: beds - occupied, tenants: count(tq.data, p.id), requests: count(sq.data, p.id), open: count(kq.data, p.id), income, spent };
  });
  const total = rows.reduce((s, r) => ({ beds: s.beds + r.beds, vacant: s.vacant + r.vacant, income: s.income + r.income, spent: s.spent + r.spent }),
    { beds: 0, vacant: 0, income: 0, spent: 0 });
  const err = (error as string) || rq.error?.message || tq.error?.message || pq.error?.message || eq.error?.message;

  return (
    <Shell pgName={pg.name} tab="pgs" pending={d.waiting} openTickets={d.openTickets} ok={ok as string} error={err}>
      {pgs.length > 1 && (
        <>
          <div className="figs" style={{ marginBottom: 20 }}>
            <div className="fig"><b>{pgs.length}</b><span>PGs</span></div>
            <div className="fig"><b>{total.beds}</b><span>Beds</span></div>
            <div className="fig v"><b>{total.vacant}</b><span>Vacant</span></div>
            <div className="fig"><b>{inr(total.income - total.spent)}</b><span>Profit in {monthLabel(ym)}</span></div>
          </div>
          <div className="rooms">
            {rows.map(r => (
              <form action={switchPg} className={"card" + (r.p.id === pg.id ? " cur" : "")} key={r.p.id}>
                <input type="hidden" name="pg" value={r.p.id} /><input type="hidden" name="back" value="/" />
                <div className="row between"><h3>{r.p.name}</h3>{r.p.id === pg.id && <span className="note">Open now</span>}</div>
                <div className="kv">
                  <div><span>Beds</span>{r.beds} · {r.vacant} vacant</div>
                  <div><span>Tenants</span>{r.tenants}</div>
                  <div><span>Waiting for you</span>{r.requests} requests · {r.open} complaints</div>
                  <div><span>{monthLabel(ym)}</span>{inr(r.income)} in · {inr(r.spent)} out</div>
                </div>
                <button className={r.p.id === pg.id ? "q" : "p"}>Open {r.p.name}</button>
              </form>
            ))}
          </div>
        </>
      )}
      <div className="rooms" style={{ marginTop: 20 }}>
        <form action={savePgSettings} className="card">
          <h3>{pg.name} settings</h3>
          <label>PG name<input name="name" required maxLength={80} defaultValue={pg.name} /></label>
          <label>Rent due day for calendar-month plans (1 to 28)<input name="due_day" type="number" min={1} max={28} required defaultValue={pg.due_day} /></label>
          <p className="note" style={{ margin: 0 }}>Tenants on &quot;due on join day&quot; pay on their own join date instead. The UPI ID is on the Beds tab.</p>
          <button className="p">Save</button>
        </form>
        <form action={saveReminderSettings} className="card">
          <h3>Rent reminders</h3>
          <label>Late fee mentioned in reminders (₹, 0 for none)<input name="late_fee" type="number" min={0} max={100000} required defaultValue={pg.late_fee ?? 0} /></label>
          <label>Heads-up this many days before rent is due (0 to 10)<input name="remind_days_before" type="number" min={0} max={10} required defaultValue={pg.remind_days_before ?? 3} /></label>
          <p className="note" style={{ margin: 0 }}>The late fee only appears in the message. It isn&apos;t added to the tenant&apos;s rent; record it as a payment if you collect it.</p>
          <button className="p">Save</button>
        </form>
        <form action={addPg} className="card">
          <h3>Add another PG</h3>
          <p className="note" style={{ margin: 0 }}>Each PG has its own rooms, tenants, rent, expenses and complaints. You switch between them from the name at the top.</p>
          <label>PG name<input name="name" required maxLength={80} placeholder="e.g. Sai Comfort PG, Block B" /></label>
          <button className="p">Add PG</button>
        </form>
      </div>
    </Shell>
  );
}
