import type { SupabaseClient } from "@supabase/supabase-js";

/* Government ID photos live in the private "tenant-ids" bucket at <pg id>/<request id>/front or /back.
   Storage policies (migration 0012) let only that PG's owner open or delete them. */
export const ID_BUCKET = "tenant-ids";
export const ID_TYPES = ["Aadhaar", "PAN", "Driving licence", "Voter ID", "Passport"];
export const MAX_ID_BYTES = 2 * 1024 * 1024;
const PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/(front|back)$/;
export const isIdPath = (p: unknown): p is string => typeof p === "string" && PATH.test(p);

/* The file's real type from its first bytes, whatever the browser called it. Null if it isn't one we take. */
export function sniffType(b: Uint8Array): string | null {
  const at = (i: number, ...x: number[]) => x.every((v, j) => b[i + j] === v);
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  return null;
}

/* Full years between a birth date and a day, both YYYY-MM-DD. */
export function age(dob: string, on: string) {
  const [y, m, d] = dob.split("-").map(Number), [Y, M, D] = on.split("-").map(Number);
  return Y - y - (M < m || (M === m && D < d) ? 1 : 0);
}

/* Deletes files from storage, then forgets their paths. If storage fails the paths stay, so it can be tried again. */
export async function deleteIds(db: SupabaseClient, files: string[]) {
  if (!files.length) return null;
  const { error } = await db.storage.from(ID_BUCKET).remove(files);
  return error ?? (await db.rpc("clear_id_files", { p_files: files })).error;
}

/* People who were turned away: their ID photos are not kept. Runs after a request is decided;
   anything it misses is picked up the next time. */
export async function deleteRejectedIds(db: SupabaseClient) {
  const { data } = await db.from("signup_requests").select("id_files").eq("status", "rejected").neq("id_files", "{}").limit(100);
  await deleteIds(db, ((data ?? []) as { id_files: string[] }[]).flatMap(r => r.id_files));
}
