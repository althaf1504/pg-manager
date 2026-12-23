import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { load } from "@/lib/data";
import { bedUses, deleteBlock, MAX_BEDS, nextLabel, sumUses } from "@/lib/rooms";
import Shell from "../../Shell";
import { addBed, deleteBed, deleteRoom, renameBed, saveRoom } from "../../room-actions";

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
  const [uses, tickets] = await Promise.all([
    bedUses(db, room.beds.map(b => b.id), d.today),
    db.from("tickets").select("id").eq("room_id", id).limit(1),
  ]);
  const unknown = "Could not check who has used this. Reload the page to try again.";
  const roomBlock = !uses || tickets.error ? unknown : deleteBlock("room", sumUses(uses.values(), tickets.data.length));
  return (
    <Shell pgName={pg.name} tab="beds" pending={d.waiting} openTickets={d.openTickets} ok={ok as string} error={(error as string) || d.error}>
      <div className="list narrow">
        <Link href="/" className="note">‹ Beds</Link>
        <h2>Edit room {room.name}</h2>
        <form action={saveRoom} className="card" key={`${room.name}-${room.rent}`}>
          <input type="hidden" name="room" value={id} />
          <div className="grid">
            <label>Room name<input name="name" required maxLength={40} defaultValue={room.name} /></label>
            <label>Monthly rent per bed (₹)<input name="rent" type="number" min={0} max={10000000} required defaultValue={room.rent} /></label>
          </div>
          <p className="note" style={{ margin: 0 }}>The new rent is for new tenants. People already staying keep the rent you agreed with them.</p>
          <div className="row"><button className="p">Save room</button></div>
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
