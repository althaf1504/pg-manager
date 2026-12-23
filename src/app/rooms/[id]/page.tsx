import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { load, rentText, stayOf } from "@/lib/data";
import { addM, inr } from "@/lib/rent";
import { monthLabel } from "@/lib/dues";
import { bedUses, deleteBlock, MAX_BEDS, nextLabel, sumUses } from "@/lib/rooms";
import Shell from "../../Shell";
import { addBed, changeRent, deleteBed, deleteRoom, renameBed, saveRoom } from "../../room-actions";

/* Edit one room and its beds. Delete is offered only for a bed or room nobody has lived in; the actions check again. */
export default async function RoomPage({ params, searchParams }: PageProps<"/rooms/[id]">) {
  const { id } = await params;
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await load(db, pg.id);
  const room = d.rooms.find(r => r.id === id);
  if (!room) notFound();
  const ym = d.today.slice(0, 7), next = addM(ym, 1);
  const staying = room.beds.flatMap(b => { const t = d.tenantOn.get(b.id); return t && t.plan !== "daily" ? [{ t, label: b.label }] : []; });
  const [uses, tickets, paid, settled] = await Promise.all([
    bedUses(db, room.beds.map(b => b.id), d.today),
    db.from("tickets").select("id").eq("room_id", id).limit(1),
    db.from("payments").select("tenant_id,amount").eq("month", ym).in("tenant_id", staying.map(x => x.t.id)),
    db.from("settlements").select("tenant_id").in("tenant_id", staying.map(x => x.t.id)),
  ]);
  const paidNow = (t: string) => (paid.data ?? []).filter(p => p.tenant_id === t).reduce((a, p) => a + (p.amount as number), 0);
  // a settled tenant's figures are final
  const canChange = staying.filter(x => !(settled.data ?? []).some(y => y.tenant_id === x.t.id));
  const unknown = "Could not check who has used this. Reload the page to try again.";
  const roomBlock = !uses || tickets.error ? unknown : deleteBlock("room", sumUses(uses.values(), tickets.data.length));
  return (
    <Shell pgName={pg.name} tab="beds" pending={d.waiting} openTickets={d.openTickets} ok={ok as string} error={(error as string) || d.error}>
      <div className="list narrow">
        <Link href="/" className="note">‹ Beds</Link>
        <h2>Edit room {room.name}</h2>
        <form action={saveRoom} className="card" key={room.name}>
          <input type="hidden" name="room" value={id} />
          <label>Room name<input name="name" required maxLength={40} defaultValue={room.name} /></label>
          <p className="note" style={{ margin: 0 }}>The new name is used from today. Past tenants, receipts and earlier months keep the old name.</p>
          <div className="row"><button className="p">Save name</button></div>
        </form>

        <form action={changeRent} className="card" key={`${room.rent}-${canChange.map(x => `${x.t.id}${x.t.rent}`).join()}`}>
          <input type="hidden" name="room" value={id} />
          <div className="grid">
            <label>Monthly rent per bed (₹)<input name="rent" type="number" min={0} max={10000000} required defaultValue={room.rent} /></label>
            <label>New rent starts<select name="from" defaultValue={ym}><option value={ym}>{monthLabel(ym)} (this month)</option><option value={next}>{monthLabel(next)}</option></select></label>
          </div>
          {canChange.length > 0 && (
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="note" style={{ padding: 0 }}>Also change it for</legend>
              {canChange.map(({ t, label }) => (
                <label key={t.id} className="row" style={{ gap: 8, flexWrap: "nowrap", minHeight: 44 }}>
                  <input type="checkbox" name="tenant" value={t.id} defaultChecked={t.rent === room.rent} style={{ width: "auto", flexShrink: 0 }} />
                  <span><strong style={{ color: "var(--ink)" }}>{t.name}</strong>, bed {label} · pays {rentText(stayOf(t), d.today)}
                    {t.rent !== room.rent && " (not the room's rent)"}{paidNow(t.id) > 0 && ` · already paid ${inr(paidNow(t.id))} for ${monthLabel(ym)}`}</span>
                </label>
              ))}
            </fieldset>
          )}
          <p className="note" style={{ margin: 0 }}>Months before that keep the old rent. If someone already paid this month and you raise the rent from this month, they owe the difference. New tenants get the new rent right away.</p>
          <div className="row"><button className="p">Save rent</button></div>
        </form>

        <h3>Beds</h3>
        {!room.beds.length && <p className="note" style={{ margin: 0 }}>This room has no beds.</p>}
        {room.beds.map(b => {
          const t = d.tenantOn.get(b.id), block = uses ? deleteBlock("bed", uses.get(b.id)!) : unknown;
          return (
            <div className="card" key={b.id + b.label}>
              <div className="row between"><strong>Bed {b.label}</strong><span className="note">{t ? t.name : "Vacant"}</span></div>
              <form action={renameBed} className="row" style={{ alignItems: "end" }}>
                <input type="hidden" name="room" value={id} /><input type="hidden" name="bed" value={b.id} />
                <label style={{ flex: "1 1 140px" }}>Bed name<input name="label" required maxLength={10} defaultValue={b.label} /></label>
                <button aria-label={`Rename bed ${b.label}`}>Rename</button>
              </form>
              <details>
                <summary className="note">Delete bed {b.label}</summary>
                {block ? <p className="note" style={{ margin: 0 }}>{block}</p> : (
                  <form action={deleteBed} className="row">
                    <input type="hidden" name="room" value={id} /><input type="hidden" name="bed" value={b.id} />
                    <label className="row" style={{ flex: "1 1 220px", gap: 8, flexWrap: "nowrap" }}><input type="checkbox" name="sure" required style={{ width: "auto" }} /> Yes, delete bed {b.label}. Its QR code stops working.</label>
                    <button className="q">Delete bed</button>
                  </form>
                )}
              </details>
            </div>
          );
        })}
        {room.beds.length < MAX_BEDS && (
          <form action={addBed} className="card" key={room.beds.map(b => b.label).join()}>
            <input type="hidden" name="room" value={id} />
            <div className="row" style={{ alignItems: "end" }}>
              <label style={{ flex: "1 1 140px" }}>Add a bed<input name="label" required maxLength={10} defaultValue={nextLabel(room.beds.map(b => b.label))} /></label>
              <button>Add bed</button>
            </div>
          </form>
        )}

        <details className="card">
          <summary>Delete room {room.name}</summary>
          {roomBlock ? <p className="note" style={{ margin: 0 }}>{roomBlock}</p> : (
            <form action={deleteRoom} className="row">
              <input type="hidden" name="room" value={id} />
              <label className="row" style={{ flex: "1 1 220px", gap: 8, flexWrap: "nowrap" }}><input type="checkbox" name="sure" required style={{ width: "auto" }} /> Yes, delete this room{room.beds.length ? ` and its ${room.beds.length} bed${room.beds.length > 1 ? "s" : ""}` : ""}. This can&apos;t be undone.</label>
              <button className="q">Delete room</button>
            </form>
          )}
        </details>
      </div>
    </Shell>
  );
}
