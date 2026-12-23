import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { fdate, load, placeOf, rentText, stayOf, type Tenant } from "@/lib/data";
import { age, isIdPath } from "@/lib/ids";
import { istStart } from "@/lib/names";
import { addM, inr, PLANS } from "@/lib/rent";
import { monthLabel } from "@/lib/dues";
import Shell from "../../Shell";
import IdLinks from "../../IdLinks";
import { deleteTenantId } from "../../owner-actions";

/* Everything the owner holds about one tenant, current or moved out, with their ID photo. */
export default async function TenantPage({ params, searchParams }: PageProps<"/tenants/[id]">) {
  const { id } = await params;
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [d, { data }] = await Promise.all([load(db, pg.id), db.from("tenants").select("*").eq("id", id).eq("pg_id", pg.id).maybeSingle()]);
  const t = data as Tenant | null;
  if (!t) notFound();
  const files = (t.id_files ?? []).filter(isIdPath);
  const rows: [string, string | null][] = [
    ["Phone", t.phone], ["Email", t.email],
    ["Date of birth", t.dob && `${fdate(t.dob)} (${age(t.dob, d.today)})`], ["Gender", t.gender],
    ["Parent or guardian", t.guardian_name], ["Home address", t.address],
    ["Occupation", [t.occupation, t.org].filter(Boolean).join(", ")], ["Vehicle", t.vehicle_no],
    ["Emergency contact", t.emergency_name && `${t.emergency_name}${t.emergency_relation ? ` (${t.emergency_relation})` : ""} · ${t.emergency_phone}`],
    ["ID proof", t.id_type && `${t.id_type} ending ${t.id_last4}`],
    ["Joined", fdate(t.join_date)], ["Leaving date", fdate(t.leave_date)],
    ["Rent", `${PLANS[t.plan]}, ${rentText(stayOf(t), d.today)}`], ["Deposit", inr(t.deposit)],
    ...(t.past_rents?.length ? [["Earlier rent", t.past_rents.map(p => `${inr(p.rent)} until ${monthLabel(addM(p.before, -1))}`).join(", ")] as [string, string]] : []),
  ];
  return (
    <Shell pgName={pg.name} tab="tenants" pending={d.waiting} openTickets={d.openTickets} ok={ok as string} error={(error as string) || d.error}>
      <div className="card">
        <div className="row between"><h2>{t.name}</h2><span className="note">{t.leave_date && t.leave_date <= d.today ? `Moved out · ${placeOf(d, t, istStart(t.leave_date))}` : placeOf(d, t)}</span></div>
        <div className="kv">{rows.map(([k, v]) => <div key={k} style={{ overflowWrap: "anywhere" }}><span>{k}</span>{v || "—"}</div>)}</div>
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
