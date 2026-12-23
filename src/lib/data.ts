import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIST } from "./rent";

export type Bed = { id: string; label: string; signup_token: string | null };
export type Room = { id: string; name: string; rent: number; beds: Bed[] };
export type Tenant = { id: string; bed_id: string | null; name: string; phone: string; email: string | null; id_type: string | null;
  id_last4: string | null; occupation: string | null; org: string | null; address: string | null; emergency_name: string | null;
  emergency_phone: string | null; join_date: string; leave_date: string | null; plan: "monthly" | "cycle" | "prorated" | "daily";
  rent: number; rate: number; deposit: number; pay_token: string | null;
  language?: string | null; last_reminded_on?: string | null;
  dob: string | null; gender: string | null; guardian_name: string | null; emergency_relation: string | null; vehicle_no: string | null; id_files: string[] };
export type Claim = { id: string; tenant_id: string; month: string; amount: number; utr: string; paid_on: string; created_at: string };
export type Request = Omit<Tenant, "id" | "leave_date" | "plan" | "rent" | "rate" | "deposit" | "bed_id"> & {
  id: string; bed_id: string; stay: "long" | "short"; days: number | null; created_at: string };

/* Everything the owner screens need for one PG, in one round of queries. RLS limits rows to the owner's
   own PGs; the pg filter keeps an owner's several PGs apart. */
export async function load(db: SupabaseClient, pg: string) {
  const today = todayIST();
  const [rooms, tenants, reqs, claims, tickets] = await Promise.all([
    db.from("rooms").select("id,name,rent,beds(id,label,signup_token)").eq("pg_id", pg).order("name"),
    db.from("tenants").select("*").eq("pg_id", pg).or(`leave_date.is.null,leave_date.gt.${today}`).order("join_date"),
    // oldest first: when two people ask for the same bed, the first to ask is listed first
    db.from("signup_requests").select("*").eq("pg_id", pg).eq("status", "pending").order("created_at", { ascending: true }),
    db.from("payment_claims").select("id,tenant_id,month,amount,utr,paid_on,created_at").eq("pg_id", pg).eq("status", "pending").order("created_at"),
    db.from("tickets").select("room_id").eq("pg_id", pg).neq("status", "resolved"),
  ]);
  const openByRoom = new Map<string | null, number>();
  for (const t of (tickets.data ?? []) as { room_id: string | null }[]) openByRoom.set(t.room_id, (openByRoom.get(t.room_id) ?? 0) + 1);
  const roomList = ((rooms.data ?? []) as Room[]).map(r => ({ ...r, beds: [...r.beds].sort((a, b) => a.label.localeCompare(b.label)) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const current = (tenants.data ?? []) as Tenant[];
  const pending = (reqs.data ?? []) as Request[];
  const claimList = (claims.data ?? []) as Claim[];
  const bedIndex = new Map(roomList.flatMap(r => r.beds.map(b => [b.id, { room: r, bed: b }] as const)));
  const tenantOn = new Map(current.filter(t => t.bed_id).map(t => [t.bed_id!, t]));
  const bedCount = bedIndex.size;
  return { today, rooms: roomList, current, pending, claims: claimList, waiting: pending.length + claimList.length, openTickets: tickets.data?.length ?? 0, openByRoom, bedIndex, tenantOn, bedCount,
    figs: [["Beds", bedCount], ["Vacant", bedCount - tenantOn.size, true], ["Pending", pending.length]] as [string, number, boolean?][],
    error: rooms.error?.message || tenants.error?.message || reqs.error?.message || claims.error?.message };
}
export const bedName = (x?: { room: Room; bed: Bed }) => (x ? `Room ${x.room.name}, bed ${x.bed.label}` : "Removed bed");
export const fdate = (s?: string | null) => (s ? new Date(s + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
