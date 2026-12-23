"use server";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ownerContext } from "@/lib/supabase/server";
import { deleteIds, deleteRejectedIds, isIdPath } from "@/lib/ids";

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
  await deleteRejectedIds(db);   // requests waiting on the new bed were turned down
  done("/tenants", `${s(f, "name")} moved`);
}

export async function newPayLink(f: FormData) {
  const { db } = await owner();
  const { error } = await db.from("tenants").update({ pay_token: randomBytes(12).toString("hex") }).eq("id", s(f, "id"));
  if (error) fail("/tenants", error.message);
  done("/tenants", "New pay link made. The old one no longer works.");
}

/* Tenant login PIN. The database hashes it and refuses easy ones; the PIN never goes into a URL. */
export async function setTenantPin(f: FormData) {
  const { db } = await owner();
  const pin = s(f, "pin");
  if (!/^\d{6}$/.test(pin)) return fail("/tenants", "The PIN must be exactly 6 digits");
  const { error } = await db.rpc("set_tenant_pin", { p_tenant: s(f, "id"), p_pin: pin });
  if (error) fail("/tenants", error.code === "P0001" ? error.message : "Could not save the PIN. Try again.");
  done("/tenants", `PIN saved for ${s(f, "name")}. Tell them the PIN yourself; it isn't shown again.`);
}

export async function clearTenantPin(f: FormData) {
  const { db } = await owner();
  if (f.get("sure") !== "on") return fail("/tenants", "Tick the box to confirm removing the PIN");
  const { error } = await db.rpc("clear_tenant_pin", { p_tenant: s(f, "id") });
  if (error) fail("/tenants", error.code === "P0001" ? error.message : "Could not remove the PIN. Try again.");
  done("/tenants", `${s(f, "name")} can no longer log in with a PIN. Their private link still works; use New link to stop that too.`);
}

/* Deletes a tenant's ID photo for good. Their other details stay. */
export async function deleteTenantId(f: FormData) {
  const { db } = await owner();
  const id = s(f, "id");
  if (!/^[0-9a-f-]{36}$/.test(id)) return fail("/tenants", "Tenant not found");
  if (f.get("sure") !== "on") return fail(`/tenants/${id}`, "Tick the box to confirm deleting the ID photo");
  const { data } = await db.from("tenants").select("id_files").eq("id", id).maybeSingle();
  const error = await deleteIds(db, ((data?.id_files ?? []) as string[]).filter(isIdPath));
  if (error) return fail(`/tenants/${id}`, "Could not delete the ID photo. Try again.");
  done(`/tenants/${id}`, "ID photo deleted");
}
