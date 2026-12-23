"use server";
import { redirect } from "next/navigation";
import { supabase } from "@/lib/supabase/server";
import { ID_BUCKET, isIdPath, MAX_ID_BYTES, sniffType } from "@/lib/ids";

/* One action for both QR forms (a bed's own QR, and the PG's QR where the tenant picks a bed).
   It first creates the request, then uploads the ID photo to the paths the database hands back.
   If only the photo fails, the form gets those paths back and sends just the photo again. */
export type SignupState = { error: string; files?: string[] };

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim().slice(0, 400);
const DETAILS = ["name", "phone", "email", "id_type", "id_last4", "occupation", "org", "address", "emergency_name", "emergency_phone",
  "emergency_relation", "dob", "gender", "guardian_name", "vehicle_no"];

export async function sendSignup(f: FormData): Promise<SignupState> {
  const token = s(f, "token"), pgQr = f.get("kind") === "pg", bed = s(f, "bed");
  if (!/^[0-9a-f]{24}$/.test(token)) return { error: "This QR code is not active" };
  if (pgQr && !/^[0-9a-f-]{36}$/.test(bed)) return { error: "Please pick a bed from the list" };

  const photos: { side: string; body: Uint8Array; type: string }[] = [];
  for (const side of ["front", "back"]) {
    const file = f.get(side);
    if (!(file instanceof File) || !file.size) continue;
    if (file.size > MAX_ID_BYTES) return { error: `The ${side} side is too large. Use a file under 2 MB.` };
    const body = new Uint8Array(await file.arrayBuffer()), type = sniffType(body);
    if (!type) return { error: `The ${side} side must be a photo (JPG, PNG, WebP) or a PDF.` };
    photos.push({ side, body, type });
  }
  if (photos[0]?.side !== "front") return { error: "Please add a photo of the front of your ID" };

  const db = await supabase();
  let files = f.getAll("files").filter(isIdPath);
  if (!files.length) {
    if (s(f, "id_type") === "Aadhaar" && f.get("masked") !== "yes") return { error: "Cover the first 8 digits of your Aadhaar number in the photo" };
    const short = s(f, "stay") === "short";
    const p = { ...Object.fromEntries(DETAILS.map(k => [k, s(f, k)])), join_date: s(f, "join"), stay: short ? "short" : "long",
      days: short ? Math.round(Number(f.get("days"))) || 1 : null };
    const { data, error } = await db.rpc("submit_signup_full", { p_token: token, p_bed: pgQr ? bed : null, p, p_back: photos.length > 1 });
    // Only our own messages (raised with code P0001) are safe to show; anything else is a check on a field.
    if (error) return { error: error.code === "P0001" ? error.message : "Please check your details: phone numbers need 10 to 15 digits, and dates must be filled in." };
    files = data as string[];
  }
  for (const path of files) {
    const photo = photos.find(x => path.endsWith("/" + x.side));
    if (!photo) continue;
    const { error } = await db.storage.from(ID_BUCKET).upload(path, photo.body, { contentType: photo.type, upsert: false });
    // "already exists" means an earlier try got this side through
    if (error && !/exists/i.test(error.message)) {
      console.error("ID upload failed:", error.message);
      return { files, error: "Your details reached the owner, but the ID photo didn't upload. Press the button to send the photo again." };
    }
  }
  redirect(pgQr ? `/join/pg/${token}?sent=1` : `/join/${token}?sent=1`);
}
