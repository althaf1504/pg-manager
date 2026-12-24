import type { SupabaseClient } from "@supabase/supabase-js";
import { inr, rentFor, todayIST, type PastRent, type Payment, type Stay } from "./rent";
import { nameAt, namesFrom, placeBefore, type NameChange, type PastPlace } from "./names";
import { monthLabel } from "./dues";

export type Bed = { id: string; label: string; signup_token: string | null };
export type Room = { id: string; name: string; rent: number; beds: Bed[] };
export type Tenant = { id: string; bed_id: string | null; name: string; phone: string; email: string | null; id_type: string | null;
  id_last4: string | null; occupation: string | null; org: string | null; address: string | null; emergency_name: string | null;
  emergency_phone: string | null; join_date: string; leave_date: string | null; plan: "monthly" | "cycle" | "prorated" | "daily";
  rent: number; past_rents?: PastRent[] | null; past_places?: PastPlace[] | null; rate: number; deposit: number; pay_token: string | null;
  language?: string | null; last_reminded_on?: string | null;
  dob: string | null; gender: string | null; guardian_name: string | null; emergency_relation: string | null; vehicle_no: string | null; id_files: string[] };
export type Claim = { id: string; tenant_id: string; month: string; amount: number; utr: string; paid_on: string; created_at: string };
export type Request = Omit<Tenant, "id" | "leave_date" | "plan" | "rent" | "rate" | "deposit" | "bed_id"> & {
  id: string; bed_id: string; stay: "long" | "short"; days: number | null; created_at: string };

/* Everything the owner screens need for one PG, in one round of queries. RLS limits rows to the owner's
   own PGs; the pg filter keeps an owner's several PGs apart. */
export async function load(db: SupabaseClient, pg: string) {
  const today = todayIST();
  const [rooms, tenants, reqs, claims, tickets, renames] = await Promise.all([
    db.from("rooms").select("id,name,rent,beds(id,label,signup_token)").eq("pg_id", pg).order("name"),
    db.from("tenants").select("*").eq("pg_id", pg).or(`leave_date.is.null,leave_date.gt.${today}`).order("join_date"),
    // oldest first: when two people ask for the same bed, the first to ask is listed first
    db.from("signup_requests").select("*").eq("pg_id", pg).eq("status", "pending").order("created_at", { ascending: true }),
    db.from("payment_claims").select("id,tenant_id,month,amount,utr,paid_on,created_at").eq("pg_id", pg).eq("status", "pending").order("created_at"),
    db.from("tickets").select("room_id").eq("pg_id", pg).neq("status", "resolved"),
    db.from("name_changes").select("room_id,bed_id,old_name,changed_at").eq("pg_id", pg),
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
  const names = namesFrom((renames.data ?? []) as NameChange[]);
  // no such table: migration 0013 not applied yet, so nothing was ever renamed
  const renameError = ["PGRST205", "42P01"].includes(renames.error?.code ?? "") ? undefined : renames.error?.message;
  const bedCount = bedIndex.size;
  return { today, rooms: roomList, current, pending, claims: claimList, waiting: pending.length + claimList.length, openTickets: tickets.data?.length ?? 0, openByRoom, bedIndex, names, tenantOn, bedCount,
    figs: [["Beds", bedCount], ["Vacant", bedCount - tenantOn.size, true], ["Pending", pending.length]] as [string, number, boolean?][],
    error: rooms.error?.message || tenants.error?.message || reqs.error?.message || claims.error?.message || renameError };
}
export const bedName = (x?: { room: Room; bed: Bed }) => (x ? `Room ${x.room.name}, bed ${x.bed.label}` : "Removed bed");
export const fdate = (s?: string | null) => (s ? new Date(s + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");

/* Where a tenant stayed at a moment (ms), or where they are now when no moment is given. Knows beds they moved
   out of, beds deleted since, and older names. */
export function placeOf(d: Pick<Awaited<ReturnType<typeof load>>, "bedIndex" | "names">, t: Pick<Tenant, "bed_id" | "past_places">, at?: number) {
  const x = t.bed_id ? d.bedIndex.get(t.bed_id) : undefined, places = t.past_places ?? [];
  const old = at === undefined ? undefined : placeBefore(places, at);
  const gone = old ?? (x ? undefined : places[places.length - 1]);
  if (gone) return `Room ${gone.room}, bed ${gone.bed}`;
  if (!x || at === undefined) return bedName(x);
  return `Room ${nameAt(d.names, x.room.id, x.room.name, at)}, bed ${nameAt(d.names, x.bed.id, x.bed.label, at)}`;
}

export const stayOf = (t: Pick<Tenant, "id" | "join_date" | "leave_date" | "plan" | "rent" | "rate" | "past_rents">): Stay =>
  ({ id: t.id, join: t.join_date, leave: t.leave_date, plan: t.plan, rent: t.rent, rate: t.rate, pastRents: t.past_rents });

/* The rent to show for a tenant: this month's, with a change that is still to come. For someone who left, their last rent. */
export function rentText(s: Stay, today: string) {
  if (s.plan === "daily") return `${inr(s.rate ?? 0)}/day`;
  const last = s.leave && s.leave <= today ? new Date(Date.parse(s.leave) - 864e5).toISOString() : today;
  const ym = last.slice(0, 7), now = rentFor(s, ym);
  const change = last === today ? (s.pastRents ?? []).map(p => p.before).filter(m => m > ym).sort()[0] : undefined;
  return `${inr(now)}/month${change ? `, ${inr(rentFor(s, change))} from ${monthLabel(change)}` : ""}`;
}

/* Every payment of one PG's tenants, or of one tenant. Supabase returns at most 1000 rows at a time and says
   nothing about the rest, which would make paid rent look unpaid, so this asks until there are no more. */
export async function loadPayments(db: SupabaseClient, pg: string, tenant?: string): Promise<{ pays: Payment[]; error?: string }> {
  const pays: Payment[] = [], step = 1000;
  for (;;) {
    let q = db.from("payments").select("tenant_id,month,amount,tenants!inner(pg_id)").eq("tenants.pg_id", pg);
    if (tenant) q = q.eq("tenant_id", tenant);
    const { data, error } = await q.order("id").range(pays.length, pays.length + step - 1);
    if (error) return { pays: [], error: error.message };
    pays.push(...(data as { tenant_id: string; month: string; amount: number }[]).map(p => ({ tenantId: p.tenant_id, month: p.month, amount: p.amount })));
    if (data.length < step) return { pays };
  }
}
