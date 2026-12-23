"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ownerContext } from "@/lib/supabase/server";
import { deleteRejectedIds } from "@/lib/ids";
import { load, stayOf } from "@/lib/data";
import { changeRentFrom, inr, todayIST } from "@/lib/rent";
import { rentChangeList } from "@/lib/rent-change";
import { monthLabel } from "@/lib/dues";
import { bedUses, deleteBlock, MAX_BEDS, sumUses } from "@/lib/rooms";

/* Edit a room: rename it, change its rent, add, rename or delete beds, delete the room. */
const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const fail = (path: string, msg: string): never => redirect(path + "?error=" + encodeURIComponent(msg));
const done = (path: string, msg: string): never => { revalidatePath("/", "layout"); redirect(path + "?ok=" + encodeURIComponent(msg)); };

type RoomRow = { id: string; name: string; beds: { id: string; label: string }[] };

/* The room named by the form, only if it is in the PG that is open. */
async function openRoom(f: FormData) {
  const { db, user, pg } = await ownerContext();
  if (!user) redirect("/login");
  const id = s(f, "room");
  if (!pg || !/^[0-9a-f-]{36}$/.test(id)) return fail("/", "Room not found");
  const { data } = await db.from("rooms").select("id,name,beds(id,label)").eq("id", id).eq("pg_id", pg.id).maybeSingle();
  if (!data) return fail("/", "Room not found");
  return { db, pg, room: data as RoomRow, path: `/rooms/${id}` };
}

export async function saveRoom(f: FormData) {
  const { db, room, path } = await openRoom(f);
  const name = s(f, "name");
  if (!name || name.length > 40) return fail(path, "Enter a room name of up to 40 characters");
  const { error } = await db.from("rooms").update({ name }).eq("id", room.id);
  if (error) fail(path, error.code === "23505" ? `Room ${name} already exists` : error.message);
  done(path, name === room.name ? "Name saved" : `Room ${room.name} is now room ${name}. Earlier records keep the old name.`);
}

/* The new rent, for new tenants now and for each ticked tenant from their next unpaid month. Earlier months keep the old rent.
   Tenants go first and the room last: if one fails, saving again finishes the job, and doing one twice changes nothing. */
export async function changeRent(f: FormData) {
  const { db, pg, room, path } = await openRoom(f);
  const rent = Math.round(Number(s(f, "rent") || NaN)), picked = f.getAll("tenant").map(String);
  if (!(rent >= 0 && rent <= 10_000_000)) return fail(path, "Enter the monthly rent per bed");
  const d = await load(db, pg.id), full = d.rooms.find(r => r.id === room.id);
  const list = full && !d.error ? await rentChangeList(db, full, d.tenantOn, d.claims, d.today) : null;
  if (!list) return fail(path, "Could not check what the tenants have paid. Nothing was changed. Try again.");
  const chosen = list.filter(x => x.start && picked.includes(x.t.id));
  if (chosen.length !== picked.length) return fail(path, "The tenants in this room have changed. Nothing was saved. Check the list and save again.");
  const changed: string[] = [];
  for (const { t, start } of chosen) {
    // only if their rent is still what the change was worked out from
    const { data, error } = await db.from("tenants").update(changeRentFrom(stayOf(t), rent, start!)).eq("id", t.id).eq("rent", t.rent).select("id");
    if (error || !data.length) {
      revalidatePath("/", "layout");
      return fail(path, `Could not change ${t.name}'s rent.${changed.length ? ` Already changed: ${changed.join(", ")}.` : ""} The room's rent is not changed yet. Tick the rest and save again.`);
    }
    changed.push(`${t.name} from ${monthLabel(start!)}`);
  }
  const { error } = await db.from("rooms").update({ rent }).eq("id", room.id);
  if (error) return fail(path, "Could not change the room's rent. Save again.");
  done(path, `Rent is now ${inr(rent)} for new tenants${changed.length ? `, and for ${changed.join(", ")}` : ""}`);
}

export async function addBed(f: FormData) {
  const { db, room, path } = await openRoom(f);
  const label = s(f, "label");
  if (!label || label.length > 10) return fail(path, "Enter a bed name of up to 10 characters");
  if (room.beds.length >= MAX_BEDS) return fail(path, `A room can have at most ${MAX_BEDS} beds`);
  const { error } = await db.from("beds").insert({ room_id: room.id, label });
  if (error) fail(path, error.code === "23505" ? `Bed ${label} already exists in this room` : error.message);
  done(path, `Bed ${label} added`);
}

export async function renameBed(f: FormData) {
  const { db, room, path } = await openRoom(f);
  const bed = room.beds.find(b => b.id === s(f, "bed")), label = s(f, "label");
  if (!bed) return fail(path, "Bed not found");
  if (!label || label.length > 10) return fail(path, "Enter a bed name of up to 10 characters");
  const { error } = await db.from("beds").update({ label }).eq("id", bed.id);
  if (error) fail(path, error.code === "23505" ? `Bed ${label} already exists in this room` : error.message);
  done(path, `Bed ${bed.label} is now bed ${label}`);
}

/* Deleting a bed also deletes its old turned-down requests. Their ID photos must leave storage first:
   the request row is the only thing that knows where the photo is. */
async function photosLeft(db: Awaited<ReturnType<typeof openRoom>>["db"], beds: string[]) {
  if (!beds.length) return false;
  await deleteRejectedIds(db);
  const { data, error } = await db.from("signup_requests").select("id").in("bed_id", beds).eq("status", "rejected").neq("id_files", "{}").limit(1);
  return !!error || data.length > 0;
}

export async function deleteBed(f: FormData) {
  const { db, room, path } = await openRoom(f);
  const bed = room.beds.find(b => b.id === s(f, "bed"));
  if (!bed) return fail(path, "Bed not found");
  if (f.get("sure") !== "on") return fail(path, "Tick the box to confirm deleting the bed");
  const uses = await bedUses(db, [bed.id], todayIST());
  if (!uses) return fail(path, "Could not check who has used this bed. Nothing was deleted. Try again.");
  const block = deleteBlock("bed", uses.get(bed.id)!);
  if (block) return fail(path, block);
  if (await photosLeft(db, [bed.id])) return fail(path, "Could not clear old ID photos for this bed. Nothing was deleted. Try again.");
  const { error } = await db.from("beds").delete().eq("id", bed.id);
  if (error) fail(path, error.message);
  done(path, `Bed ${bed.label} deleted`);
}

export async function deleteRoom(f: FormData) {
  const { db, room, path } = await openRoom(f);
  if (f.get("sure") !== "on") return fail(path, "Tick the box to confirm deleting the room");
  const beds = room.beds.map(b => b.id);
  const [uses, tickets] = await Promise.all([bedUses(db, beds, todayIST()), db.from("tickets").select("id").eq("room_id", room.id).limit(1)]);
  if (!uses || tickets.error) return fail(path, "Could not check who has used this room. Nothing was deleted. Try again.");
  const block = deleteBlock("room", sumUses(uses.values(), tickets.data.length));
  if (block) return fail(path, block);
  if (await photosLeft(db, beds)) return fail(path, "Could not clear old ID photos for this room. Nothing was deleted. Try again.");
  const { error } = await db.from("rooms").delete().eq("id", room.id);   // its beds go with it
  if (error) fail(path, error.message);
  done("/", `Room ${room.name} deleted`);
}
