"use server";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ownerContext } from "@/lib/supabase/server";

/* Owner actions for UPI payments and moving tenants. Kept apart from actions.ts so the rent screens can change that file freely. */
const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const fail = (path: string, msg: string): never => redirect(path + "?error=" + encodeURIComponent(msg));
const done = (path: string, msg: string): never => { revalidatePath("/", "layout"); redirect(path + "?ok=" + encodeURIComponent(msg)); };
async function owner() { const c = await ownerContext(); if (!c.user) redirect("/login"); return c; }

export async function saveUpi(f: FormData) {
  const { db, pg } = await owner();
  if (!pg) return fail("/", "Create your PG first");
  const upi = s(f, "upi").toLowerCase();
  const { error } = await db.from("pgs").update({ upi_id: upi || null }).eq("id", pg.id);
  if (error) fail("/", error.code === "23514" ? "That doesn't look like a UPI ID. It should look like name@bank." : error.message);
  done("/", upi ? "UPI ID saved" : "UPI ID removed");
}

export async function confirmClaim(f: FormData) {
  const { db } = await owner();
  const { error } = await db.rpc("confirm_payment_claim", { p_claim: s(f, "id") });
  if (error) fail("/requests", error.message);
  done("/requests", `Payment of ₹${s(f, "amount")} from ${s(f, "name")} recorded`);
}

export async function rejectClaim(f: FormData) {
  const { db } = await owner();
  const { error } = await db.from("payment_claims").update({ status: "rejected", decided_at: new Date().toISOString() })
    .eq("id", s(f, "id")).eq("status", "pending");
  if (error) fail("/requests", error.message);
  done("/requests", "Payment marked as not received");
}

export async function moveTenant(f: FormData) {
  const { db } = await owner();
  const bed = s(f, "bed");
  if (!bed) return fail("/tenants", "Pick a bed to move to");
  const { error } = await db.rpc("move_tenant", { p_tenant: s(f, "id"), p_bed: bed });
  if (error) fail("/tenants", error.message);
  done("/tenants", `${s(f, "name")} moved`);
}

export async function newPayLink(f: FormData) {
  const { db } = await owner();
  const { error } = await db.from("tenants").update({ pay_token: randomBytes(12).toString("hex") }).eq("id", s(f, "id"));
  if (error) fail("/tenants", error.message);
  done("/tenants", "New pay link made. The old one no longer works.");
}
