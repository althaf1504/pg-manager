"use server";
import { redirect } from "next/navigation";
import { supabase } from "@/lib/supabase/server";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim().slice(0, 400);

export async function submitSignup(f: FormData) {
  const token = s(f, "token");
  if (!/^[0-9a-f]{24}$/.test(token)) redirect("/join/invalid");
  const short = s(f, "stay") === "short";
  const db = await supabase();
  const { error } = await db.rpc("submit_signup", {
    p_token: token, p_name: s(f, "name"), p_phone: s(f, "phone"), p_email: s(f, "email"), p_id_type: s(f, "id_type"),
    p_id_last4: s(f, "id_last4"), p_occupation: s(f, "occupation"), p_org: s(f, "org"), p_address: s(f, "address"),
    p_emergency_name: s(f, "emergency_name"), p_emergency_phone: s(f, "emergency_phone"), p_join_date: s(f, "join"),
    p_stay: short ? "short" : "long", p_days: short ? Number(f.get("days")) || 1 : null,
  });
  if (error) {
    // Only our own messages (raised with code P0001) are safe to show; anything else is a check on a field.
    const msg = error.code === "P0001" ? error.message : "Please check your details: phone numbers need 10 to 15 digits and the ID needs 4 characters.";
    redirect(`/join/${token}?error=` + encodeURIComponent(msg));
  }
  redirect(`/join/${token}?sent=1`);
}
