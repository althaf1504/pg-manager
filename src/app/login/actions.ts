"use server";
import { redirect } from "next/navigation";
import { supabase } from "@/lib/supabase/server";

function read(form: FormData) {
  return {
    email: String(form.get("email") || "").trim(),
    password: String(form.get("password") || ""),
  };
}

function fail(message: string, mode?: "new"): never {
  redirect("/login?" + (mode ? "mode=new&" : "") + "error=" + encodeURIComponent(message));
}

export async function signIn(form: FormData) {
  const { email, password } = read(form);
  const db = await supabase();
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) fail(error.code === "invalid_credentials" ? "Wrong email or password." : error.message);
  redirect("/");
}

export async function signUp(form: FormData) {
  const { email, password } = read(form);
  if (password.length < 8) fail("Use a password of at least 8 characters.", "new");
  if (password !== String(form.get("confirm") || "")) fail("The two passwords do not match.", "new");
  const db = await supabase();
  const { data, error } = await db.auth.signUp({ email, password });
  if (error) fail(error.code === "user_already_exists" ? "That email already has an account. Sign in instead." : error.message, "new");
  // With "Confirm email" off in Supabase, signUp returns a session and the owner is signed in.
  if (!data.session) fail("Account created, but Supabase still wants email confirmation. Turn off Confirm email in Supabase, then sign in.");
  redirect("/");
}
