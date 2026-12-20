import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { bedName, fdate, load } from "@/lib/data";
import Shell from "../Shell";
import { reject } from "../actions";
import ApproveForm from "./ApproveForm";

export default async function Requests({ searchParams }: PageProps<"/requests">) {
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const d = await load(db);
  return (
    <Shell pgName={pg.name} tab="requests" pending={d.pending.length} figs={d.figs} ok={ok as string} error={(error as string) || d.error}>
      {!d.pending.length ? (
        <div className="empty"><h2 style={{ color: "var(--ink)" }}>No pending requests</h2><p>When a tenant scans a bed&apos;s QR and sends their details, they show up here.</p></div>
      ) : (
        <div className="list">
          {d.pending.map(r => {
            const x = d.bedIndex.get(r.bed_id), taken = d.tenantOn.has(r.bed_id);
            return (
              <div className="card" key={r.id}>
                <div className="row between"><h3>{r.name}</h3><span className="note">{bedName(x)} · sent {fdate(r.created_at.slice(0, 10))}</span></div>
                <div className="kv">
                  <div><span>Phone</span>{r.phone}</div>
                  <div><span>Email</span>{r.email || "—"}</div>
                  <div><span>ID proof</span>{r.id_type} ending {r.id_last4}</div>
                  <div><span>Occupation</span>{r.occupation}{r.org ? `, ${r.org}` : ""}</div>
                  <div><span>Wants to join</span>{fdate(r.join_date)}</div>
                  <div><span>Stay</span>{r.stay === "short" ? `A few days (${r.days})` : "Long term"}</div>
                  <div><span>Emergency contact</span>{r.emergency_name} · {r.emergency_phone}</div>
                  <div><span>Home address</span>{r.address}</div>
                </div>
                {taken ? <p className="err">This bed is already occupied. Reject this request or move the current tenant out first.</p>
                  : <ApproveForm id={r.id} name={r.name} join={r.join_date} stay={r.stay} days={r.days} roomRent={x?.room.rent ?? 0} today={d.today} />}
                <form action={reject}><input type="hidden" name="id" value={r.id} /><button className="q">Reject</button></form>
              </div>
            );
          })}
        </div>
      )}
    </Shell>
  );
}
