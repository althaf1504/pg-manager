import Link from "next/link";
import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { load } from "@/lib/data";
import { inr } from "@/lib/rent";
import Shell from "./Shell";
import { addRoom, createPg } from "./actions";
import { saveUpi } from "./owner-actions";

export default async function Beds({ searchParams }: PageProps<"/">) {
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user) redirect("/login");
  if (!pg) return (
    <main className="narrow">
      <h1>Set up your PG</h1>
      <form action={createPg} className="card">
        {error && <p className="err">{String(error)}</p>}
        <label>PG name<input name="name" required maxLength={80} placeholder="e.g. Sai Comfort PG" /></label>
        <button className="p">Continue</button>
      </form>
    </main>
  );
  const d = await load(db, pg.id);
  const addForm = (
    <form action={addRoom} className="card">
      <h3>Add a room</h3>
      <div className="grid">
        <label>Room name<input name="room" required maxLength={40} placeholder="101" /></label>
        <label>Beds in room<input name="beds" type="number" min={1} max={12} defaultValue={3} required /></label>
        <label>Monthly rent per bed (₹)<input name="rent" type="number" min={0} defaultValue={7000} required /></label>
      </div>
      <div className="row"><button className="p">Add room</button></div>
    </form>
  );
  return (
    <Shell pgName={pg.name} tab="beds" pending={d.waiting} openTickets={d.openTickets} figs={d.figs} ok={ok as string} error={(error as string) || d.error}>
      {!d.rooms.length ? (
        <div className="list"><div className="empty"><h2 style={{ color: "var(--ink)" }}>No rooms yet</h2><p>Add your rooms and beds. Your PG gets one sign-up QR where tenants pick a vacant bed, and each bed has its own QR too.</p></div>{addForm}</div>
      ) : (
        <div className="list">
          <Link href="/qr" className="card row between" style={{ textDecoration: "none", color: "var(--ink)" }}>
            <span><strong>Sign-up QR for the whole PG</strong><br /><span className="note">Tenants scan one code and pick a vacant bed. Print it for the entrance.</span></span>
            <span className="btn p">Show QR</span>
          </Link>
          <div className="rooms">
            {d.rooms.map(r => (
              <div className="card" key={r.id}>
                <div className="row between"><h3>Room {r.name}</h3><span className="note">{r.beds.filter(b => !d.tenantOn.has(b.id)).length} of {r.beds.length} free</span></div>
                <Link className="btn" style={{ justifySelf: "start" }} href={`/rooms/${r.id}`} aria-label={`Edit room ${r.name}`}>Edit room</Link>
                {(d.openByRoom.get(r.id) ?? 0) > 0 && <Link className="bed-foot" href={`/complaints?room=${r.id}`}>{d.openByRoom.get(r.id)} open complaint{d.openByRoom.get(r.id)! > 1 ? "s" : ""}</Link>}
                <div className="beds">
                  {r.beds.map(b => {
                    const t = d.tenantOn.get(b.id), p = d.pending.filter(x => x.bed_id === b.id).length;
                    return (
                      <Link key={b.id} href={`/beds/${b.id}`} className={"bed" + (t ? " occ" : p ? " pend" : "")}>
                        <span className="st">{t ? "Occupied" : p ? `${p} request${p > 1 ? "s" : ""}` : "Vacant"}</span>
                        <strong>Bed {b.label}</strong>
                        <small>{t ? t.name : `${inr(r.rent)}/mo`}</small>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <details><summary>Add another room</summary>{addForm}</details>
          <details open={!pg.upi_id}><summary>{pg.upi_id ? `UPI ID for rent: ${pg.upi_id}` : "Add your UPI ID so tenants can pay rent"}</summary>
            <form action={saveUpi} className="card">
              <p className="note" style={{ margin: 0 }}>Tenants pay this UPI ID directly, with no gateway and no fee, then send you the 12-digit reference to confirm.</p>
              <div className="row"><input name="upi" defaultValue={pg.upi_id ?? ""} placeholder="yourname@okaxis" style={{ flex: "1 1 220px" }} /><button className="p">Save</button></div>
            </form>
          </details>
        </div>
      )}
    </Shell>
  );
}
