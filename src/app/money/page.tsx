import Link from "next/link";
import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { fdate, load } from "@/lib/data";
import { addM, inr } from "@/lib/rent";
import { monthLabel } from "@/lib/dues";
import { EXPENSE_CATS, istDate, monthSummary, type MoneyExpense, type MoneyPay } from "@/lib/money";
import Shell from "../Shell";
import { addExpense, deleteExpense, repeatLastMonth } from "../expense-actions";

type Expense = MoneyExpense & { id: string; note: string | null };

export default async function Money({ searchParams }: PageProps<"/money">) {
  const { ok, error, m } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const d = await load(db, pg.id);
  const month = typeof m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : d.today.slice(0, 7);
  const first = addM(month, -5), from = first + "-01", to = addM(month, 1) + "-01";
  const [pq, eq, sq] = await Promise.all([
    // payments have no pg_id of their own: filter through the tenant
    db.from("payments").select("amount,method,paid_on,tenants!inner(pg_id)").eq("tenants.pg_id", pg.id).gte("paid_on", from).lt("paid_on", to),
    db.from("expenses").select("id,spent_on,category,amount,note").eq("pg_id", pg.id).gte("spent_on", from).lt("spent_on", to).order("spent_on", { ascending: false }),
    db.from("settlements").select("deductions,created_at").eq("pg_id", pg.id).gt("deductions", 0).gte("created_at", addM(first, -1) + "-28"),
  ]);
  const pays = (pq.data ?? []) as unknown as MoneyPay[], expenses = (eq.data ?? []) as Expense[];
  const kept = (sq.data ?? []).map(x => ({ amount: x.deductions as number, on: istDate(x.created_at as string) }));
  const months = Array.from({ length: 6 }, (_, i) => addM(first, i));
  const trend = months.map(x => ({ m: x, ...monthSummary(x, pays, expenses, kept) }));
  const s = trend[5];
  const list = expenses.filter(e => e.spent_on.startsWith(month));
  const isNow = month === d.today.slice(0, 7);
  const max = Math.max(1, ...trend.map(t => Math.max(t.income, t.expenses)));

  return (
    <Shell pgName={pg.name} tab="money" pending={d.waiting} openTickets={d.openTickets} ok={ok as string}
      error={(error as string) || d.error || pq.error?.message || eq.error?.message || sq.error?.message}>
      <div className="row between">
        <div className="row">
          <Link className="btn" href={`/money?m=${addM(month, -1)}`} aria-label="Previous month">‹</Link>
          <h2 style={{ minWidth: "9em", textAlign: "center" }}>{monthLabel(month)}</h2>
          <Link className="btn" href={`/money?m=${addM(month, 1)}`} aria-label="Next month">›</Link>
        </div>
        {!isNow && <Link className="btn" href="/money">This month</Link>}
      </div>
      <div className="figs" style={{ margin: "20px 0" }}>
        <div className="fig"><b>{inr(s.income)}</b><span>Money in</span></div>
        <div className="fig"><b>{inr(s.expenses)}</b><span>Expenses</span></div>
        <div className={"fig" + (s.profit < 0 ? " v" : "")}><b>{s.profit < 0 ? "−" + inr(-s.profit) : inr(s.profit)}</b><span>{s.profit < 0 ? "Loss" : "Profit"}</span></div>
      </div>
      <div className="rooms">
        <div className="card">
          <h3>Money in</h3>
          <table className="sum"><tbody>
            <tr><td>Rent received</td><td>{inr(s.rent)}</td></tr>
            {s.fromDeposit > 0 && <tr><td>Rent taken from deposits at move-out</td><td>{inr(s.fromDeposit)}</td></tr>}
            {s.kept > 0 && <tr><td>Deposit deductions kept</td><td>{inr(s.kept)}</td></tr>}
            <tr className="total"><td>Total</td><td>{inr(s.income)}</td></tr>
          </tbody></table>
          <p className="note" style={{ margin: 0 }}>Counted on the day it was paid. Unpaid rent is on the <Link href={`/rent?m=${month}`}>Rent tab</Link>.</p>
        </div>
        <div className="card">
          <h3>Expenses</h3>
          {!s.byCat.length ? <p className="note" style={{ margin: 0 }}>None added for {monthLabel(month)}.</p> : (
            <table className="sum"><tbody>
              {s.byCat.map(([k, v]) => <tr key={k}><td>{EXPENSE_CATS[k]}</td><td>{inr(v)}</td></tr>)}
              <tr className="total"><td>Total</td><td>{inr(s.expenses)}</td></tr>
            </tbody></table>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3>Last 6 months</h3>
        <table className="sum trend">
          <thead><tr><td>Month</td><td>Money in</td><td>Expenses</td><td>Profit</td></tr></thead>
          <tbody>
            {trend.map(t => (
              <tr key={t.m} className={t.m === month ? "cur" : ""}>
                <td><Link href={`/money?m=${t.m}`}>{monthLabel(t.m)}</Link>
                  <div className="bar" aria-hidden><i style={{ width: `${(t.income / max) * 100}%` }} /><i className="out" style={{ width: `${(t.expenses / max) * 100}%` }} /></div></td>
                <td>{inr(t.income)}</td><td>{inr(t.expenses)}</td>
                <td className={t.profit < 0 ? "neg" : ""}>{t.profit < 0 ? "−" + inr(-t.profit) : inr(t.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="list" style={{ marginTop: 16 }}>
        <form action={addExpense} className="card">
          <h3>Add an expense</h3>
          <input type="hidden" name="m" value={month} />
          <div className="grid">
            <label>Category<select name="category" defaultValue="electricity">{Object.entries(EXPENSE_CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Amount (₹)<input name="amount" type="number" min={1} required /></label>
            <label>Date<input name="spent_on" type="date" required defaultValue={isNow ? d.today : month + "-01"} /></label>
            <label>Note (optional)<input name="note" maxLength={200} placeholder="e.g. November bill" /></label>
          </div>
          <div className="row"><button className="p">Add expense</button></div>
        </form>
        {!list.length ? (
          <form action={repeatLastMonth} className="row">
            <input type="hidden" name="m" value={month} />
            <button className="q">Copy last month&apos;s expenses into {monthLabel(month)}</button>
          </form>
        ) : (
          <div className="card">
            <h3>Expenses in {monthLabel(month)}</h3>
            {list.map(e => (
              <form key={e.id} action={deleteExpense} className="row between">
                <input type="hidden" name="id" value={e.id} /><input type="hidden" name="m" value={month} />
                <span>{fdate(e.spent_on)} · {EXPENSE_CATS[e.category]} · <strong>{inr(e.amount)}</strong>{e.note ? <span className="note"> · {e.note}</span> : null}</span>
                <button className="q">Remove</button>
              </form>
            ))}
          </div>
        )}
      </div>
    </Shell>
  );
}
