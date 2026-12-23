import Link from "next/link";
import { redirect } from "next/navigation";
import { ownerContext } from "@/lib/supabase/server";
import { load } from "@/lib/data";
import { nameAt } from "@/lib/names";
import { ago, CATEGORIES, SHORT, STATUS, type Ticket } from "@/lib/tickets";
import Shell from "../Shell";
import { deleteTicket, logTicket, updateTicket } from "../ticket-actions";

export default async function Complaints({ searchParams }: PageProps<"/complaints">) {
  const { ok, error, show, room } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const all = show === "all";
  let q = db.from("tickets").select("*,tenants(name,phone)")
    .eq("pg_id", pg.id).order("created_at", { ascending: false }).limit(200);
  if (!all) q = q.neq("status", "resolved");
  if (typeof room === "string" && /^[0-9a-f-]{36}$/.test(room)) q = q.eq("room_id", room);
  const [d, tq] = await Promise.all([load(db, pg.id), q]);
  const tickets = (tq.data ?? []) as unknown as Ticket[];
  const roomName = new Map(d.rooms.map(r => [r.id, r.name]));
  // group by room, rooms in their usual order, then deleted rooms, common area last
  const gone = [...new Set(tickets.filter(t => !t.room_id && t.room_name).map(t => t.room_name!))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const groups = [
    ...d.rooms.map(r => ({ id: r.id, title: `Room ${r.name}`, list: tickets.filter(t => t.room_id === r.id) })),
    ...gone.map(n => ({ id: "gone " + n, title: `Room ${n} (deleted)`, list: tickets.filter(t => !t.room_id && t.room_name === n) })),
    { id: "common", title: "Common area", list: tickets.filter(t => !t.room_id && !t.room_name) },
  ].filter(g => g.list.length);
  const filter = (k: string) => `/complaints?${new URLSearchParams({ ...(k === "all" ? { show: "all" } : {}), ...(typeof room === "string" ? { room } : {}) })}`;
  return (
    <Shell pgName={pg.name} tab="complaints" pending={d.waiting} openTickets={d.openTickets} ok={ok as string} error={(error as string) || tq.error?.message || d.error}>
      <div className="row between">
        <div className="row">
          <Link className={"btn" + (!all ? " p" : "")} href={filter("open")}>Open</Link>
          <Link className={"btn" + (all ? " p" : "")} href={filter("all")}>All</Link>
          {typeof room === "string" && <Link className="btn q" href={all ? "/complaints?show=all" : "/complaints"}>Room {roomName.get(room) ?? ""} × </Link>}
        </div>
        <span className="note">Tenants raise complaints from their own page link.</span>
      </div>
      <div className="list" style={{ marginTop: 16 }}>
        {!groups.length && <div className="empty"><h2 style={{ color: "var(--ink)" }}>{all ? "No complaints yet" : "Nothing open"}</h2><p>New complaints from tenants show up here, grouped by room.</p></div>}
        {groups.map(g => (
          <div className="list" key={g.id}>
            <h2>{g.title}</h2>
            {g.list.map(t => { const now = roomName.get(t.room_id ?? "") ?? "", then = t.room_id ? nameAt(d.names, t.room_id, now, Date.parse(t.created_at)) : now; return (
              <div className="card" key={t.id}>
                <div className="row between">
                  <h3>{SHORT[t.category] ?? t.category} <span className={"pill" + (t.status === "resolved" ? " done" : t.status === "in_progress" ? " mid" : "")}>{STATUS[t.status]}</span></h3>
                  <span className="note">{t.tenants ? `${t.tenants.name} · ${t.tenants.phone}` : "Logged by you"} · {ago(t.created_at, d.today)}{then !== now && ` · Room ${then} at that time`}</span>
                </div>
                <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{t.description}</p>
                <form action={updateTicket} className="grid">
                  <input type="hidden" name="id" value={t.id} />
                  <label>Status<select name="status" defaultValue={t.status}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                  <label>Note for the tenant<input name="note" maxLength={500} defaultValue={t.owner_note ?? ""} placeholder="e.g. Electrician coming Saturday" /></label>
                  <button className="p" style={{ alignSelf: "end" }}>Update</button>
                </form>
                <form action={deleteTicket}><input type="hidden" name="id" value={t.id} /><button className="q">Delete</button></form>
              </div>
            ); })}
          </div>
        ))}
        <details>
          <summary>Log a problem yourself</summary>
          <form action={logTicket} className="card">
            <div className="grid">
              <label>Where<select name="room" defaultValue={typeof room === "string" ? room : ""}>
                <option value="">Common area / whole PG</option>
                {d.rooms.map(r => <option key={r.id} value={r.id}>Room {r.name}</option>)}
              </select></label>
              <label>What kind<select name="category" defaultValue="other">{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            </div>
            <label>What&apos;s wrong<textarea name="description" required minLength={3} maxLength={1000} rows={3} /></label>
            <button className="p">Log complaint</button>
          </form>
        </details>
      </div>
    </Shell>
  );
}
