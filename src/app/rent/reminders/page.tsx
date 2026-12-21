import Link from "next/link";
import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { bedName, fdate, load } from "@/lib/data";
import { inr, type Payment } from "@/lib/rent";
import { isLang, LANGS, recentlyReminded, reminderDue, reminderText, type Lang } from "@/lib/reminders";
import { remindLinks } from "@/lib/dues";
import { origin } from "@/lib/origin";
import Shell from "../../Shell";
import RemindQueue, { type Item } from "./RemindQueue";

/* Who needs a rent reminder today, ticked by default unless reminded in the last two days.
   The owner picks whom to send to; RemindQueue opens WhatsApp for each one in turn. */
export default async function Reminders() {
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const [d, pq] = await Promise.all([
    load(db, pg.id),
    db.from("payments").select("tenant_id,month,amount,tenants!inner(pg_id)").eq("tenants.pg_id", pg.id),
  ]);
  const pays: Payment[] = ((pq.data ?? []) as unknown as { tenant_id: string; month: string; amount: number }[])
    .map(p => ({ tenantId: p.tenant_id, month: p.month, amount: p.amount }));
  const base = await origin(), fee = pg.late_fee ?? 0, before = pg.remind_days_before ?? 3;
  const items: Item[] = d.current.flatMap(t => {
    const due = reminderDue({ id: t.id, join: t.join_date, leave: t.leave_date, plan: t.plan, rent: t.rent, rate: t.rate }, pays, d.today, pg.due_day ?? 5, before);
    if (!due) return [];
    const link = t.pay_token ? `${base}/pay/${t.pay_token}` : "";
    const texts = Object.fromEntries((Object.keys(LANGS) as Lang[]).map(l => [l, reminderText(l, due, t.name, pg.name, fee, link)])) as Record<Lang, string>;
    const digits = t.phone.replace(/\D/g, "");
    return [{
      id: t.id, name: t.name, bed: bedName(t.bed_id ? d.bedIndex.get(t.bed_id) : undefined), phone: t.phone,
      ok: digits.length >= 10, wa: remindLinks(t.phone, "").whatsapp.replace(/\?text=$/, ""),
      kind: due.kind, days: due.days, amount: inr(due.amount), lang: isLang(t.language) ? t.language : "en", texts,
      last: t.last_reminded_on ? fdate(t.last_reminded_on) : null, recent: recentlyReminded(t.last_reminded_on, d.today),
    }];
  }).sort((a, b) => (a.kind === b.kind ? b.days - a.days : a.kind === "overdue" ? -1 : 1));

  return (
    <Shell pgName={pg.name} tab="rent" pending={d.waiting} openTickets={d.openTickets} figs={d.figs} error={d.error || pq.error?.message}>
      <div className="row between">
        <h2>Today&apos;s reminders</h2>
        <Link className="btn" href="/rent">Back to rent</Link>
      </div>
      <p className="note">
        Heads-up {before === 0 ? "on the due date" : `${before} day${before === 1 ? "" : "s"} before the due date`}; overdue from the second day after it
        (one day&apos;s grace for payments you enter late). Late fee in the message: {fee > 0 ? inr(fee) : "none"}.{" "}
        <Link href="/pgs">Change</Link>
      </p>
      {!items.length ? (
        <div className="empty"><h2 style={{ color: "var(--ink)" }}>Nobody needs a reminder today</h2><p>Tenants show up here when rent is coming due or overdue.</p></div>
      ) : <RemindQueue items={items} />}
    </Shell>
  );
}
