import type { Metadata } from "next";
import { supabase } from "@/lib/supabase/server";
import { addM, inr, ledger, todayIST, type Plan } from "@/lib/rent";
import { submitClaim } from "./actions";

export const metadata: Metadata = { title: "Pay rent", robots: { index: false } };

type Info = { name: string; pg_name: string; upi_id: string | null; room: string | null; bed: string | null; join: string; leave: string | null;
  plan: Plan; rent: number; rate: number; payments: { month: string; amount: number }[]; pending: { month: string; amount: number; utr: string }[] };

const monthName = (ym: string) => new Date(ym + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function Pay({ params, searchParams }: PageProps<"/pay/[token]">) {
  const { token } = await params;
  const { sent, error } = await searchParams;
  const db = await supabase();
  const { data } = /^[0-9a-f]{24}$/.test(token) ? await db.rpc("get_pay_info", { p_token: token }) : { data: null };
  const t = data as Info | null;
  if (!t) return <main className="narrow"><div className="card"><h1>This payment link is not active</h1><p className="sub">Ask your PG owner for a new link.</p></div></main>;

  const today = todayIST(), ym = today.slice(0, 7);
  const stay = { id: "me", join: t.join, leave: t.leave, plan: t.plan, rent: t.rent, rate: t.rate };
  const pays = t.payments.map(p => ({ tenantId: "me", ...p }));
  const l = ledger(stay, ym, pays, today);
  const waiting = t.pending.reduce((a, p) => a + p.amount, 0);
  const toPay = Math.max(0, l.balance - waiting);
  const months: string[] = [];
  for (let m = t.join.slice(0, 7), i = 0; m <= ym && i < 24; m = addM(m, 1), i++) months.unshift(m);
  const upiLink = t.upi_id && toPay > 0
    ? `upi://pay?pa=${encodeURIComponent(t.upi_id)}&pn=${encodeURIComponent(t.pg_name)}&am=${toPay}&cu=INR&tn=${encodeURIComponent("Rent " + monthName(ym))}` : null;

  return (
    <main className="narrow">
      <div className="card">
        <div><h1>Pay rent</h1><p className="sub">{t.name} · {t.pg_name}{t.room ? ` · Room ${t.room}, bed ${t.bed}` : ""}</p></div>
        {sent && <p className="ok" role="status">Sent. The owner will confirm it after checking their UPI app.</p>}
        {error && <p className="err" role="alert">{String(error)}</p>}
        <div className="kv">
          <div><span>Due for {monthName(ym)}</span>{inr(l.due)}</div>
          <div><span>From earlier months</span>{inr(l.earlier)}</div>
          <div><span>Paid this month</span>{inr(l.paid)}</div>
          <div><span>Waiting for owner to confirm</span>{inr(waiting)}</div>
        </div>
        <p style={{ fontSize: 22, margin: 0 }}>To pay now: <strong style={{ color: "var(--rose)" }}>{inr(toPay)}</strong></p>
        {t.upi_id ? (
          <>
            <p className="note" style={{ margin: 0 }}>Pay to UPI ID <strong style={{ color: "var(--ink)" }}>{t.upi_id}</strong> from any UPI app.</p>
            {upiLink && <a className="btn p" href={upiLink} style={{ justifyContent: "center" }}>Open UPI app to pay {inr(toPay)}</a>}
          </>
        ) : <p className="note">Your owner hasn&apos;t added a UPI ID yet. Pay them the way you usually do, then enter the reference below.</p>}
      </div>

      <form action={submitClaim} className="card" style={{ marginTop: 16 }}>
        <h2>Already paid? Tell the owner</h2>
        <input type="hidden" name="token" value={token} />
        <label>UPI reference number (12 digits, called UTR or UPI Ref No. in your app)
          <input name="utr" required inputMode="numeric" pattern="[0-9 ]{12,14}" maxLength={14} autoComplete="off" />
        </label>
        <div className="grid">
          <label>Amount paid (₹)<input name="amount" type="number" min={1} required defaultValue={toPay || undefined} /></label>
          <label>Paid on<input name="paid_on" type="date" required defaultValue={today} max={today} /></label>
          <label>For the month<select name="month" defaultValue={ym}>{months.map(m => <option key={m} value={m}>{monthName(m)}</option>)}</select></label>
        </div>
        <button className="p">Send to owner</button>
        <p className="note" style={{ margin: 0 }}>It counts as paid once the owner confirms the money reached them.</p>
        {t.pending.length > 0 && <p className="note" style={{ margin: 0 }}>Waiting: {t.pending.map(p => `${inr(p.amount)} (ref ending ${p.utr.slice(-4)})`).join(", ")}</p>}
      </form>
    </main>
  );
}
