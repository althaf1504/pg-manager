import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { fdate, load, loadPayments, placeOf, stayOf, type Tenant } from "@/lib/data";
import { isIdPath } from "@/lib/ids";
import { istStart } from "@/lib/names";
import { inr } from "@/lib/rent";
import { dues, toPay, type ToPay } from "@/lib/dues";
import Shell from "../../Shell";
import IdLinks from "../../IdLinks";
import TenantFacts from "../TenantFacts";
import { deleteTenantId } from "../../owner-actions";

/* Everything the owner holds about one tenant, current or moved out, with their ID photo. */
export default async function TenantPage({ params, searchParams }: PageProps<"/tenants/[id]">) {
  const { id } = await params;
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [d, { data }, money, settled] = await Promise.all([
    load(db, pg.id),
    db.from("tenants").select("*").eq("id", id).eq("pg_id", pg.id).maybeSingle(),
    loadPayments(db, pg.id, id),
    db.from("settlements").select("refund,refunded_on").eq("tenant_id", id).eq("pg_id", pg.id).maybeSingle(),
  ]);
  const t = data as Tenant | null;
  if (!t) notFound();
  const files = (t.id_files ?? []).filter(isIdPath);
  const left = !!t.leave_date && t.leave_date <= d.today, s = settled.data as { refund: number; refunded_on: string | null } | null;
  const stay = stayOf(t), moneyError = money.error || settled.error?.message;
  // once they have left and settled, the receipt has the last word: it also counts the deposit and deductions
  const pay: ToPay | null = moneyError ? null
    : left && s ? { label: "Settlement", owes: s.refund < 0, late: false,
        amount: s.refund < 0 ? `Owes ${inr(-s.refund)}` : s.refund > 0 ? `Refund ${inr(s.refund)}` : "Settled",
        note: s.refund > 0 ? (s.refunded_on ? `Paid ${fdate(s.refunded_on)}` : "Not paid to them yet") : "" }
    : toPay(stay, dues(stay, d.today.slice(0, 7), money.pays, d.today, pg.due_day ?? 5), d.today);
  return (
    <Shell pgName={pg.name} tab="tenants" pending={d.waiting} openTickets={d.openTickets} ok={ok as string} error={(error as string) || d.error || moneyError}>
      <div className="card">
        <div className="row between"><h2>{t.name}</h2>{left && <span className="note">Moved out</span>}</div>
        <TenantFacts t={t} today={d.today} room={placeOf(d, t, left ? istStart(t.leave_date!) : undefined)} pay={pay}
          waiting={d.claims.filter(c => c.tenant_id === t.id).reduce((a, c) => a + c.amount, 0)} />
        <IdLinks files={files} missing="No ID photo saved for this tenant." />
        {files.length > 0 && (
          <details>
            <summary className="note">Delete the ID photo</summary>
            <form action={deleteTenantId} className="row">
              <input type="hidden" name="id" value={t.id} />
              <label className="row" style={{ flex: "1 1 240px", gap: 6 }}><input type="checkbox" name="sure" required style={{ width: "auto" }} /> Yes, delete it for good. The other details stay.</label>
              <button className="q">Delete photo</button>
            </form>
          </details>
        )}
        <div><Link href="/tenants">Back to tenants</Link></div>
      </div>
    </Shell>
  );
}
