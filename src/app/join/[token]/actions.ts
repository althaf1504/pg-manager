"use server";
import { redirect } from "next/navigation";
import { supabase } from "@/lib/supabase/server";
import { formToken, isToken, signupArgs, signupError } from "../signup-args";

export async function submitSignup(f: FormData) {
  const token = formToken(f);
  if (!isToken(token)) redirect("/join/invalid");
  const db = await supabase();
  const { error } = await db.rpc("submit_signup", { p_token: token, ...signupArgs(f) });
  if (error) redirect(`/join/${token}?error=` + encodeURIComponent(signupError(error)));
  redirect(`/join/${token}?sent=1`);
}
