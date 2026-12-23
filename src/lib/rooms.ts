import type { SupabaseClient } from "@supabase/supabase-js";

export const MAX_BEDS = 12;

/* What stands on a bed, or on all beds of a room. */
export type Uses = { current: number; past: number; pending: number; complaints?: number };

/* Why a bed or room can't be deleted, or null when it can. Only something nobody has lived in may go:
   deleting a bed blanks the room on its tenants' records, and past tenants' records must stay complete. */
export function deleteBlock(what: "bed" | "room", u: Uses): string | null {
  if (u.current) return `Someone is staying in this ${what}. Move them to another bed first.`;
  if (u.past) return `A past tenant stayed in this ${what}, so it stays to keep their record complete. You can rename it instead.`;
  if (u.pending) return `This ${what} has a sign-up request waiting. Approve or reject it under Requests first.`;
  if (u.complaints) return "This room has complaints on record, so it stays. You can rename it instead.";
  return null;
}

/* The first unused letter: A, B, C... Empty when all 26 are taken. */
export function nextLabel(labels: string[]): string {
  const used = new Set(labels.map(l => l.trim().toUpperCase()));
  return [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].find(l => !used.has(l)) ?? "";
}

/* Who uses each of these beds, from every tenant ever (not only current ones). Returns null if the
   check itself failed, so a caller never takes "couldn't tell" for "unused". */
export async function bedUses(db: SupabaseClient, beds: string[], today: string): Promise<Map<string, Uses> | null> {
  const uses = new Map(beds.map(b => [b, { current: 0, past: 0, pending: 0 } as Uses]));
  if (!beds.length) return uses;
  const [tenants, requests] = await Promise.all([
    db.from("tenants").select("bed_id,leave_date").in("bed_id", beds),
    db.from("signup_requests").select("bed_id").in("bed_id", beds).eq("status", "pending"),
  ]);
  if (tenants.error || requests.error) return null;
  for (const t of tenants.data) uses.get(t.bed_id)![t.leave_date && t.leave_date <= today ? "past" : "current"]++;
  for (const r of requests.data) uses.get(r.bed_id)!.pending++;
  return uses;
}

export const sumUses = (all: Iterable<Uses>, complaints = 0): Uses =>
  [...all].reduce((a, u) => ({ ...a, current: a.current + u.current, past: a.past + u.past, pending: a.pending + u.pending }),
    { current: 0, past: 0, pending: 0, complaints });
