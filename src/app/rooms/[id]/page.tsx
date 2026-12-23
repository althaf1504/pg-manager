import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { load, rentText, stayOf } from "@/lib/data";
import { rentChangeList } from "@/lib/rent-change";
import { monthLabel } from "@/lib/dues";
import { bedUses, deleteBlock, MAX_BEDS, nextLabel, sumUses } from "@/lib/rooms";
import Shell from "../../Shell";
import { addBed, changeRent, deleteBed, deleteRoom, renameBed, saveRoom } from "../../room-actions";

/* Edit one room and its beds. Delete is offered only when nobody is staying; the database checks again. */
export default async function RoomPage({ params, searchParams }: PageProps<"/rooms/[id]">) {
  const { id } = await params;
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await load(db, pg.id);
  const room = d.rooms.find(r => r.id === id);
  if (!room) notFound();
  const [uses, people] = await Promise.all([
    bedUses(db, room.beds.map(b => b.id), d.today),
    rentChangeList(db, room, d.tenantOn, d.claims, d.today),
  ]);
  const unknown = "Could not check who is staying here. Reload the page to try again.";
  const roomBlock = !uses ? unknown : deleteBlock("room", sumUses(uses.values()));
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

        <form action={changeRent} className="card" key={`${room.rent}-${people?.map(x => `${x.t.id}${x.t.rent}${x.start}`).join()}`}>
          <input type="hidden" name="room" value={id} />
          <label>Monthly rent per bed (₹)<input name="rent" type="number" min={0} max={10000000} required defaultValue={room.rent} /></label>
          {!people ? <p className="err" style={{ margin: 0 }}>Could not check what the tenants have paid. Reload the page before changing the rent.</p> : people.length > 0 && (
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="note" style={{ padding: 0 }}>Also change it for</legend>
              {people.map(({ t, label, start }) => (
                <label key={t.id} className="row" style={{ gap: 8, flexWrap: "nowrap", minHeight: 44 }}>
                  <input type="checkbox" name="tenant" value={t.id} defaultChecked={!!start && t.rent === room.rent} disabled={!start} style={{ width: "auto", flexShrink: 0 }} />
                  <span><strong style={{ color: "var(--ink)" }}>{t.name}</strong>, bed {label} · pays {rentText(stayOf(t), d.today)}{t.rent !== room.rent && " (not the room's rent)"}
                    <br />{start ? `New rent from ${monthLabel(start)}, their next unpaid month` : "Leaves before a new rent would start"}</span>
                </label>
              ))}
            </fieldset>
          )}
          <p className="note" style={{ margin: 0 }}>Months already paid, and all earlier months, keep the old rent. New tenants get the new rent right away.</p>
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
                {block ? <Block text={block} staying={!!t} /> : (
                  <form action={deleteBed} className="row">
                    <input type="hidden" name="room" value={id} /><input type="hidden" name="bed" value={b.id} />
                    <label className="row" style={{ flex: "1 1 220px", gap: 8, flexWrap: "nowrap" }}><input type="checkbox" name="sure" required style={{ width: "auto" }} /> Yes, delete bed {b.label}. Its QR code stops working.{uses!.get(b.id)!.past > 0 && " Past tenants' records keep it."}</label>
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
          {roomBlock ? <Block text={roomBlock} staying={room.beds.some(b => d.tenantOn.has(b.id))} /> : (
            <form action={deleteRoom} className="row">
              <input type="hidden" name="room" value={id} />
              <label className="row" style={{ flex: "1 1 220px", gap: 8, flexWrap: "nowrap" }}><input type="checkbox" name="sure" required style={{ width: "auto" }} /> Yes, delete this room{room.beds.length ? ` and its ${room.beds.length} bed${room.beds.length > 1 ? "s" : ""}` : ""}. This can&apos;t be undone.{sumUses(uses!.values()).past > 0 && " Past tenants' records keep this room's name."}</label>
              <button className="q">Delete room</button>
            </form>
          )}
        </details>
      </div>
    </Shell>
  );
}

const Block = ({ text, staying }: { text: string; staying: boolean }) => (
  <div className="list"><p style={{ margin: 0, color: "var(--warn)" }}>{text}</p>
    {staying && <Link className="btn" style={{ justifySelf: "start" }} href="/tenants">Move tenants</Link>}</div>
);
