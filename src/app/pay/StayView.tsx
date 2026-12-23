import { supabase } from "@/lib/supabase/server";
import { fdate, rentText } from "@/lib/data";
import { addM, inr, PLANS, todayIST, type PastRent, type Plan } from "@/lib/rent";
import { dues, monthLabel, ordinal } from "@/lib/dues";
import { CATEGORIES, STATUS } from "@/lib/tickets";
import { raiseComplaint, submitClaim } from "./[token]/actions";

type Settlement = { leave: string; deposit: number; rent_charged: number; rent_paid: number; waived: number; deductions: number;
  note: string | null; refund: number; refund_method: string | null; refunded_on: string | null };
type Info = { name: string; pg_name: string; upi_id: string | null; due_day?: number; room: string | null; bed: string | null; join: string; leave: string | null;
  plan: Plan; rent: number; past_rents?: PastRent[]; rate: number; deposit?: number;
  payments: { month: string; amount: number; method?: string | null; paid_on?: string }[];
  pending: { month: string; amount: number; utr: string }[];
  rejected?: { month: string; amount: number; utr: string }[];
  settlement?: Settlement | null };

type MyTicket = { category: string; description: string; status: string; owner_note: string | null; created_at: string };

const METHODS: Record<string, string> = { upi: "UPI", cash: "Cash", bank: "Bank transfer", other: "Other", deposit: "From deposit", waived: "Waived by owner" };

/* The tenant's own page. Two ways in, same page:
   - /pay/<token>: the private link the owner sends (the link is the key; "New link" replaces it if it leaks)
   - /tenant/me:   after logging in with phone + PIN; the token then comes from an http-only cookie
   `home` says which one, so forms come back to the same address. */
export type StayQuery = { sent?: string | string[]; raised?: string | string[]; error?: string | string[] };

export default async function StayView({ token, home, query, signOut }: { token: string; home: "link" | "me"; query: StayQuery; signOut?: React.ReactNode }) {
  const { sent, raised, error } = query;
  const db = await supabase();
  const { data } = /^[0-9a-f]{24}$/.test(token) ? await db.rpc("get_pay_info", { p_token: token }) : { data: null };
  const t = data as Info | null;
  const tickets = t ? (((await db.rpc("get_my_tickets", { p_token: token })).data ?? []) as MyTicket[]) : [];
  if (!t) return (
    <main className="narrow"><div className="card">
      <h1>{home === "me" ? "Please log in again" : "This link is not active"}</h1>
      <p className="sub">{home === "me" ? "Your owner changed your page link, which logs you out everywhere. Log in again with your phone number and PIN." : "Ask your PG owner for a new link."}</p>
      <a className="btn p" href={home === "me" ? "/tenant?expired=1" : "/tenant"}>Log in with phone and PIN</a>
    </div></main>
  );

  const today = todayIST(), ym = today.slice(0, 7);
  const stay = { id: "me", join: t.join, leave: t.leave, plan: t.plan, rent: t.rent, rate: t.rate, pastRents: t.past_rents };
  const pays = t.payments.map(p => ({ tenantId: "me", month: p.month, amount: p.amount }));
  const l = dues(stay, ym, pays, today, t.due_day ?? 5);
  const waiting = t.pending.reduce((a, p) => a + p.amount, 0);
  const toPay = Math.max(0, l.balance - waiting);
  const months: string[] = [];
  for (let m = t.join.slice(0, 7), i = 0; m <= ym && i < 24; m = addM(m, 1), i++) months.unshift(m);
  const upiLink = t.upi_id && toPay > 0
    ? `upi://pay?pa=${encodeURIComponent(t.upi_id)}&pn=${encodeURIComponent(t.pg_name)}&am=${toPay}&cu=INR&tn=${encodeURIComponent("Rent " + monthLabel(ym))}` : null;
  const s = t.settlement;

  return (
    <main className="narrow">
      <div className="list">
        <div className="row between"><h1 style={{ margin: 0 }}>My stay</h1>{signOut}</div>
        <div><p className="sub" style={{ margin: 0 }}>{t.name} · {t.pg_name}{t.room ? ` · Room ${t.room}, bed ${t.bed}` : ""}</p></div>
        <nav aria-label="Sections" style={{ margin: 0 }}>
          <a href="#pay">Pay rent</a><a href="#complaints">Complaints</a><a href="#history">Payments</a><a href="#details">My details</a>
        </nav>
        {sent && <p className="ok" role="status">Sent. The owner will confirm it after checking their UPI app.</p>}
        {raised && <p className="ok" role="status">Complaint sent to the owner. You can follow it below.</p>}
        {error && <p className="err" role="alert">{String(error)}</p>}

        {s && (
          <div className="card">
            <h2>Move-out settlement</h2>
            <div className="kv">
              <div><span>Left on</span>{fdate(s.leave)}</div>
              <div><span>Deposit</span>{inr(s.deposit)}</div>
              <div><span>Rent dues taken from deposit</span>{inr(Math.max(0, s.rent_charged - s.rent_paid - s.waived))}</div>
              <div><span>Deductions</span>{inr(s.deductions)}{s.note ? ` (${s.note})` : ""}</div>
            </div>
            <p style={{ fontSize: 20, margin: 0 }}>{s.refund >= 0 ? <>Refund to you: <strong>{inr(s.refund)}</strong></> : <>You still owe: <strong style={{ color: "var(--rose)" }}>{inr(-s.refund)}</strong></>}</p>
            {s.refund > 0 && <p className="note" style={{ margin: 0 }}>{s.refunded_on ? `Paid by ${METHODS[s.refund_method ?? "other"]} on ${fdate(s.refunded_on)}.` : "The owner hasn't marked the refund as paid yet."}</p>}
          </div>
        )}

        <div className="card" id="pay">
          <h2>Rent</h2>
          <div className="kv">
            <div><span>Due for {monthLabel(ym)}</span>{inr(l.due)}{t.plan !== "daily" && l.due > 0 && <> · by the {ordinal(l.day)}</>}</div>
            <div><span>From earlier months</span>{l.earlier < 0 ? `${inr(-l.earlier)} paid ahead` : inr(l.earlier)}</div>
            <div><span>Paid this month</span>{inr(l.paid)}</div>
            <div><span>Waiting for owner to confirm</span>{inr(waiting)}</div>
          </div>
          <p style={{ fontSize: 22, margin: 0 }}>To pay now: <strong style={{ color: toPay ? "var(--rose)" : "var(--ok)" }}>{toPay ? inr(toPay) : "Nothing, you're paid up"}</strong>
            {l.late && toPay > 0 && <> <span className="pill">Late</span></>}</p>
          {t.upi_id ? (
            <>
              <p className="note" style={{ margin: 0 }}>Pay to UPI ID <strong style={{ color: "var(--ink)" }}>{t.upi_id}</strong> from any UPI app.</p>
              {upiLink && <a className="btn p" href={upiLink} style={{ justifyContent: "center" }}>Open UPI app to pay {inr(toPay)}</a>}
            </>
          ) : <p className="note" style={{ margin: 0 }}>Your owner hasn&apos;t added a UPI ID yet. Pay them the way you usually do, then enter the reference below.</p>}
        </div>

        <form action={submitClaim} className="card">
          <h2>Already paid? Tell the owner</h2>
          <input type="hidden" name="token" value={token} /><input type="hidden" name="home" value={home} />
          <label>UPI reference number (12 digits, called UTR or UPI Ref No. in your app)
            <input name="utr" required inputMode="numeric" pattern="[0-9 ]{12,14}" maxLength={14} autoComplete="off" />
          </label>
          <div className="grid">
            <label>Amount paid (₹)<input name="amount" type="number" min={1} required defaultValue={toPay || undefined} /></label>
            <label>Paid on<input name="paid_on" type="date" required defaultValue={today} max={today} /></label>
            <label>For the month<select name="month" defaultValue={ym}>{months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}</select></label>
          </div>
          <button className="p">Send to owner</button>
          <p className="note" style={{ margin: 0 }}>It counts as paid once the owner confirms the money reached them.</p>
          {t.pending.length > 0 && <p className="note" style={{ margin: 0 }}>Waiting: {t.pending.map(p => `${inr(p.amount)} (ref ending ${p.utr.slice(-4)})`).join(", ")}</p>}
          {(t.rejected ?? []).length > 0 && <p className="err" style={{ margin: 0 }}>The owner did not find these in their UPI app: {t.rejected!.map(p => `${inr(p.amount)} (ref ending ${p.utr.slice(-4)})`).join(", ")}. Check the reference number and send it again, or talk to the owner.</p>}
        </form>

        <div className="card" id="complaints">
          <h2>Complaints and repairs</h2>
          {tickets.length > 0 && (
            <div className="list">
              {tickets.map((k, i) => (
                <div key={i} style={{ borderBottom: "1px solid var(--line)", paddingBottom: 10 }}>
                  <div className="row between"><strong>{CATEGORIES[k.category]?.split(" (")[0] ?? k.category}</strong>
                    <span className={"pill" + (k.status === "resolved" ? " done" : k.status === "in_progress" ? " mid" : "")}>{STATUS[k.status]}</span></div>
                  <p style={{ margin: "4px 0", whiteSpace: "pre-wrap" }}>{k.description}</p>
                  <span className="note">Sent {fdate(k.created_at.slice(0, 10))}{k.owner_note ? ` · Owner: ${k.owner_note}` : ""}</span>
                </div>
              ))}
            </div>
          )}
          {!s && (!t.leave || t.leave > today) ? (
            <form action={raiseComplaint} className="list">
              <input type="hidden" name="token" value={token} /><input type="hidden" name="home" value={home} />
              <label>What kind of problem<select name="category" defaultValue="other">{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label>What&apos;s wrong{t.room ? ` (sent for Room ${t.room})` : ""}<textarea name="description" required minLength={3} maxLength={1000} rows={3} placeholder="e.g. Fan in my room makes noise and stops" /></label>
              <button className="p">Send complaint</button>
            </form>
          ) : <p className="note" style={{ margin: 0 }}>Complaints are for current tenants.</p>}
        </div>

        <div className="card" id="history">
          <h2>Payment history</h2>
          {!t.payments.length ? <p className="note" style={{ margin: 0 }}>No payments recorded yet.</p> : (
            <table className="sum">
              <tbody>
                {t.payments.map((p, i) => (
                  <tr key={i}><td>{p.paid_on ? fdate(p.paid_on) : ""} · {METHODS[p.method ?? "other"] ?? p.method}<br /><span className="note">for {monthLabel(p.month)}</span></td><td>{inr(p.amount)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="card" id="details">
          <h2>My details</h2>
          <div className="kv">
            <div><span>Joined</span>{fdate(t.join)}</div>
            {t.leave && <div><span>Leaving</span>{fdate(t.leave)}</div>}
            <div><span>Rent plan</span>{PLANS[t.plan]}</div>
            <div><span>Rent</span>{rentText(stay, today)}</div>
            {t.deposit !== undefined && <div><span>Deposit</span>{inr(t.deposit)}</div>}
          </div>
          <p className="note" style={{ margin: 0 }}>Something wrong here? Ask your PG owner to correct it.</p>
        </div>
        {home === "me"
          ? <p className="note">Using a shared phone? Log out when you&apos;re done. Forgot your PIN? Ask your PG owner to set a new one.</p>
          : <p className="note">Keep this link private. Anyone with it can see this page. If you think someone else has it, ask the owner for a new one.
              {" "}If your owner gave you a PIN, you can also <a href="/tenant">log in with your phone number and PIN</a>.</p>}
      </div>
    </main>
  );
}
