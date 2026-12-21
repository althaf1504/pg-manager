"use server";
import { redirect } from "next/navigation";
import { supabase } from "@/lib/supabase/server";
import { formToken, isToken, signupArgs, signupError } from "../../signup-args";

export async function submitPgSignup(f: FormData) {
  const token = formToken(f);
  if (!isToken(token)) redirect("/join/pg/invalid");
  const bed = String(f.get("bed") ?? "");
  const back = `/join/pg/${token}`;
  if (!/^[0-9a-f-]{36}$/.test(bed)) redirect(`${back}?error=` + encodeURIComponent("Please pick a bed from the list"));
  const db = await supabase();
  const { error } = await db.rpc("submit_pg_signup", { p_token: token, p_bed: bed, ...signupArgs(f) });
  if (error) redirect(`${back}?error=` + encodeURIComponent(signupError(error)));
  redirect(`${back}?sent=1`);
}
