import Link from "next/link";
import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { bedNameAt, fdate, load, stayOf, type Tenant } from "@/lib/data";
import { istStart } from "@/lib/names";
import { addM, inr, PLANS, type Payment } from "@/lib/rent";
import { dues, monthLabel, ordinal, reminder, remindLinks } from "@/lib/dues";
import { reminderDue } from "@/lib/reminders";
import Shell from "../Shell";
import { deletePayment, recordPayment } from "../actions";

type Pay = { id: string; tenant_id: string; month: string; amount: number; method: string | null; paid_on: string };
const METHODS: Record<string, string> = { upi: "UPI", cash: "Cash", bank: "Bank transfer", other: "Other", deposit: "From deposit", waived: "Waived at move-out" };

export default async function Rent({ searchParams }: PageProps<"/rent">) {
  const { ok, error, m } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const d = await load(db, pg.id);
  const month = typeof m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : d.today.slice(0, 7);
  const [tq, pq] = await Promise.all([
    db.from("tenants").select("*").eq("pg_id", pg.id).order("name"),
    db.from("payments").select("id,tenant_id,month,amount,method,paid_on,tenants!inner(pg_id)").eq("tenants.pg_id", pg.id).order("paid_on", { ascending: false }),
  ]);
  const tenants = (tq.data ?? []) as Tenant[], pays = (pq.data ?? []) as unknown as Pay[];
  const ledgerPays: Payment[] = pays.map(p => ({ tenantId: p.tenant_id, month: p.month, amount: p.amount }));
  const rows = tenants.map(t => {
    const stay = stayOf(t);
    return { t, r: dues(stay, month, ledgerPays, d.today, pg.due_day ?? 5), list: pays.filter(p => p.tenant_id === t.id) };
  }).filter(x => x.r.due || x.r.paid || x.r.balance)
    .sort((a, b) => b.r.balance - a.r.balance || a.t.name.localeCompare(b.t.name));
  const total = rows.reduce((s, x) => ({ due: s.due + x.r.due, paid: s.paid + x.r.paid, owed: s.owed + Math.max(0, x.r.balance) }), { due: 0, paid: 0, owed: 0 });
  // an earlier month shows the room and bed names of that time
  const at = month < d.today.slice(0, 7) ? istStart(addM(month, 1) + "-01") - 1 : undefined;
  const isNow = month === d.today.slice(0, 7);
  const toRemind = d.current.filter(t => reminderDue(stayOf(t),
    ledgerPays, d.today, pg.due_day ?? 5, pg.remind_days_before ?? 3)).length;

  return (
    <Shell pgName={pg.name} tab="rent" pending={d.waiting} openTickets={d.openTickets} figs={d.figs} ok={ok as string} error={(error as string) || d.error || tq.error?.message || pq.error?.message}>
      <div className="row between">
        <div className="row">
          <Link className="btn" href={`/rent?m=${addM(month, -1)}`} aria-label="Previous month">‹</Link>
          <h2 style={{ minWidth: "9em", textAlign: "center" }}>{monthLabel(month)}</h2>
          <Link className="btn" href={`/rent?m=${addM(month, 1)}`} aria-label="Next month">›</Link>
        </div>
        <div className="row">
          {!isNow && <Link className="btn" href="/rent">This month</Link>}
          <Link className="btn p" href="/rent/reminders">Today&apos;s reminders{toRemind > 0 && ` (${toRemind})`}</Link>
        </div>
      </div>
      <div className="figs" style={{ margin: "20px 0" }}>
        <div className="fig"><b>{inr(total.due)}</b><span>Rent for the month</span></div>
        <div className="fig"><b>{inr(total.paid)}</b><span>Collected</span></div>
        <div className="fig v"><b>{inr(total.owed)}</b><span>Still to collect, with earlier dues</span></div>
      </div>
      {!rows.length ? (
        <div className="empty"><h2 style={{ color: "var(--ink)" }}>No rent for {monthLabel(month)}</h2><p>Tenants show up here for every month they stay.</p></div>
      ) : (
        <div className="list">
          {rows.map(({ t, r, list }) => {
            const text = reminder(t.name, pg.name, r.balance, month, r.day, r.earlier > 0), links = remindLinks(t.phone, text);
            const left = t.leave_date && t.leave_date <= d.today;
            return (
              <div className="card" key={t.id}>
                <div className="row between">
                  <h3>{t.name} {r.late && <span className="pill">Late</span>}</h3>
                  <span className="note">{left ? "Moved out" : bedNameAt(d, t.bed_id, at)} · {PLANS[t.plan]}</span>
                </div>
                <div className="kv">
                  <div><span>This month</span>{inr(r.due)}{t.plan !== "daily" && r.due > 0 && <> · due the {ordinal(r.day)}</>}</div>
                  <div><span>Earlier dues</span>{r.earlier > 0 ? inr(r.earlier) : r.earlier < 0 ? `${inr(-r.earlier)} paid ahead` : "None"}</div>
                  <div><span>Paid this month</span>{inr(r.paid)}</div>
                  <div><span>Balance</span><strong className={r.balance > 0 ? "" : "ok"}>{r.balance > 0 ? inr(r.balance) : r.balance < 0 ? `${inr(-r.balance)} ahead` : "Paid up"}</strong></div>
                </div>
                <div className="row">
                  {r.balance > 0 && <>
                    <a className="btn" href={links.whatsapp} target="_blank" rel="noopener noreferrer">Remind on WhatsApp</a>
                    <a className="btn q" href={links.sms}>SMS</a>
                  </>}
                </div>
                <details>
                  <summary>Record a payment</summary>
                  <form action={recordPayment} className="grid">
                    <input type="hidden" name="tenant" value={t.id} />
                    <input type="hidden" name="month" value={month} />
                    <input type="hidden" name="name" value={t.name} />
                    <label>Amount (₹)<input name="amount" type="number" min={1} required defaultValue={r.balance > 0 ? r.balance : undefined} /></label>
                    <label>Paid by<select name="method" defaultValue="upi">{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                    <label>Paid on<input name="paid_on" type="date" required defaultValue={d.today} /></label>
                    <button className="p" style={{ alignSelf: "end" }}>Save payment</button>
                  </form>
                  <p className="note">Counts toward {monthLabel(month)}.</p>
                </details>
                {list.length > 0 && (
                  <details>
                    <summary>All payments ({list.length})</summary>
                    <div className="list">
                      {list.map(p => (
                        <form key={p.id} action={deletePayment} className="row between">
                          <input type="hidden" name="id" value={p.id} />
                          <input type="hidden" name="month" value={month} />
                          <span>{inr(p.amount)} · {METHODS[p.method ?? "other"] ?? p.method} · {fdate(p.paid_on)} · for {monthLabel(p.month)}</span>
                          {p.method === "deposit" || p.method === "waived" ? <span className="note">Undo from the settlement receipt</span> : <button className="q">Remove</button>}
                        </form>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="card" style={{ marginTop: 20 }}>
        <h3>How rent is worked out</h3>
        <ul className="note" style={{ margin: 0, paddingLeft: 20 }}>
          <li>Monthly, due on join day: full rent on the date they joined, every month (the last day in shorter months).</li>
          <li>Monthly, by calendar month: full rent for every month they stay any part of, due on the {ordinal(pg.due_day ?? 5)}.</li>
          <li>Prorated: first and last month charged only for nights stayed.</li>
          <li>Per day: rate × nights. The leaving day is never charged.</li>
          <li>Earlier dues are unpaid amounts from past months. A payment counts toward the month you record it in.</li>
        </ul>
      </div>
    </Shell>
  );
}
