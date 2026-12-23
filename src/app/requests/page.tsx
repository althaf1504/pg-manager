import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { bedName, fdate, load } from "@/lib/data";
import Shell from "../Shell";
import { reject } from "../actions";
import ApproveForm from "./ApproveForm";
import { confirmClaim, rejectClaim } from "../owner-actions";
import { inr } from "@/lib/rent";
import { age, ID_BUCKET, isIdPath } from "@/lib/ids";
import IdLinks from "../IdLinks";

export default async function Requests({ searchParams }: PageProps<"/requests">) {
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const d = await load(db, pg.id);
  // which ID photos really arrived: storage returns a link only for a file that exists
  const paths = d.pending.flatMap(r => r.id_files ?? []).filter(isIdPath);
  const { data: found } = paths.length ? await db.storage.from(ID_BUCKET).createSignedUrls(paths, 60) : { data: [] };
  const arrived = new Set((found ?? []).filter(x => x.signedUrl && !x.error).map(x => x.path));
  return (
    <Shell pgName={pg.name} tab="requests" pending={d.waiting} openTickets={d.openTickets} figs={d.figs} ok={ok as string} error={(error as string) || d.error}>
      {d.claims.length > 0 && (
        <div className="list" style={{ marginBottom: 24 }}>
          <h2>UPI payments to confirm</h2>
          <p className="note" style={{ margin: 0 }}>Check that each amount reached your UPI app with the same reference number, then confirm it.</p>
          {d.claims.map(c => {
            const t = d.current.find(x => x.id === c.tenant_id);
            const name = t?.name ?? "Former tenant";
            return (
              <div className="card" key={c.id}>
                <div className="row between"><h3>{inr(c.amount)} from {name}</h3><span className="note">for {c.month} · paid {fdate(c.paid_on)}</span></div>
                <p style={{ margin: 0 }}>UPI reference <strong style={{ letterSpacing: 1 }}>{c.utr}</strong></p>
                <div className="row">
                  <form action={confirmClaim}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="amount" value={c.amount} /><input type="hidden" name="name" value={name} /><button className="p">Confirm received</button></form>
                  <form action={rejectClaim}><input type="hidden" name="id" value={c.id} /><button className="q">Not received</button></form>
                </div>
              </div>
            );
          })}
          <h2 style={{ marginTop: 12 }}>Sign-up requests</h2>
        </div>
      )}
      {!d.pending.length ? (
        <div className="empty"><h2 style={{ color: "var(--ink)" }}>No pending requests</h2><p>When a tenant scans a bed&apos;s QR and sends their details, they show up here.</p></div>
      ) : (
        <div className="list">
          {d.pending.map(r => {
            const x = d.bedIndex.get(r.bed_id), taken = d.tenantOn.has(r.bed_id);
            const queue = d.pending.filter(o => o.bed_id === r.bed_id), place = queue.findIndex(o => o.id === r.id) + 1;
            return (
              <div className="card" key={r.id}>
                <div className="row between"><h3>{r.name}</h3><span className="note">{bedName(x)} · sent {fdate(r.created_at.slice(0, 10))}</span></div>
                {queue.length > 1 && <p style={{ margin: 0, color: "var(--warn)" }}>{place === 1 ? "Asked first" : `Asked ${place}${place === 2 ? "nd" : place === 3 ? "rd" : "th"}`} of {queue.length} people for this bed. Approving one rejects the others.</p>}
                <div className="kv">
                  <div><span>Phone</span>{r.phone}</div>
                  <div><span>Email</span>{r.email || "—"}</div>
                  <div><span>Date of birth</span>{r.dob ? `${fdate(r.dob)} (${age(r.dob, d.today)})` : "—"}</div>
                  <div><span>Gender</span>{r.gender || "—"}</div>
                  <div><span>Parent or guardian</span>{r.guardian_name || "—"}</div>
                  <div><span>Vehicle</span>{r.vehicle_no || "—"}</div>
                  <div><span>ID proof</span>{r.id_type} ending {r.id_last4}</div>
                  <div><span>Occupation</span>{r.occupation}{r.org ? `, ${r.org}` : ""}</div>
                  <div><span>Wants to join</span>{fdate(r.join_date)}</div>
                  <div><span>Stay</span>{r.stay === "short" ? `A few days (${r.days})` : "Long term"}</div>
                  <div><span>Emergency contact</span>{r.emergency_name}{r.emergency_relation ? ` (${r.emergency_relation})` : ""} · {r.emergency_phone}</div>
                  <div><span>Home address</span>{r.address}</div>
                </div>
                <IdLinks files={(r.id_files ?? []).filter(p => arrived.has(p))} missing="No ID photo arrived. Ask them for it before you approve." />
                {r.dob && age(r.dob, d.today) < 18 && <p style={{ margin: 0, color: "var(--warn)" }}>Under 18: get a parent or guardian&apos;s consent before you approve.</p>}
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
