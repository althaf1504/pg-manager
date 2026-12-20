"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { supabase } from "@/lib/supabase/server";

export async function signIn(form: FormData) {
  const email = String(form.get("email") || "").trim();
  const h = await headers();
  const origin = process.env.SITE_URL || `${h.get("x-forwarded-proto") || "https"}://${h.get("host")}`;
  const db = await supabase();
  const { error } = await db.auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin}/auth/confirm` } });
  if (error) redirect("/login?error=" + encodeURIComponent(error.message));
  redirect("/login?sent=1");
}
