"use server";
import { redirect } from "next/navigation";
import { supabase } from "@/lib/supabase/server";
import { clearTenantToken, setTenantToken, TOKEN_RE } from "@/lib/tenant-session";

const fail = (msg: string, phone: string): never =>
  redirect("/tenant?error=" + encodeURIComponent(msg) + "&phone=" + encodeURIComponent(phone));

/* Phone + PIN. Wrong-PIN counting and lockout happen inside tenant_login in the database, so they
   also apply to anyone calling it directly. */
export async function tenantSignIn(f: FormData) {
  const phone = String(f.get("phone") ?? "").replace(/[^\d+ -]/g, "").slice(0, 20);
  const pin = String(f.get("pin") ?? "").trim();
  if (phone.replace(/\D/g, "").length < 10) fail("Enter your 10-digit phone number.", phone);
  if (!/^\d{6}$/.test(pin)) fail("The PIN has 6 digits. Ask your PG owner if you don't have one.", phone);
  const db = await supabase();
  const { data, error } = await db.rpc("tenant_login", { p_phone: phone, p_pin: pin });
  if (error) fail("Could not log in right now. Try again in a minute.", phone);
  const r = (data ?? {}) as { token?: string; locked?: boolean };
  if (r.locked) fail("Too many wrong PINs. Try again in 15 minutes, or ask your PG owner to set a new PIN.", phone);
  if (!r.token || !TOKEN_RE.test(r.token)) fail("Wrong phone number or PIN.", phone);
  await setTenantToken(r.token!);
  redirect("/tenant/me");
}

export async function tenantSignOut() {
  await clearTenantToken();
  redirect("/tenant?out=1");
}
