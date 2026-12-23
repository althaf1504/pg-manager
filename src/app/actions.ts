"use server";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { ownerContext, PG_COOKIE, supabase } from "@/lib/supabase/server";
import { todayIST } from "@/lib/rent";
import { deleteRejectedIds } from "@/lib/ids";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const n = (f: FormData, k: string) => Math.max(0, Math.round(Number(f.get(k)) || 0));
const fail = (path: string, msg: string): never => redirect(path + "?error=" + encodeURIComponent(msg));
const done = (path: string, msg?: string): never => { revalidatePath("/", "layout"); redirect(msg ? path + "?ok=" + encodeURIComponent(msg) : path); };

async function owner() {
  const c = await ownerContext();
  if (!c.user) redirect("/login");
  return c;
}

export async function createPg(f: FormData) {
  const { db } = await owner();
  const { data, error } = await db.from("pgs").insert({ name: s(f, "name") || "My PG" }).select("id").single();
  if (error) fail("/", error.message);
  (await cookies()).set(PG_COOKIE, data!.id, { path: "/", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 });
  done("/");
}

export async function addRoom(f: FormData) {
  const { db, pg } = await owner();
  if (!pg) return fail("/", "Create your PG first");
  const name = s(f, "room"), count = Math.min(12, Math.max(1, n(f, "beds")));
  const { data: room, error } = await db.from("rooms").insert({ pg_id: pg.id, name, rent: n(f, "rent") }).select("id").single();
  if (error) fail("/", error.code === "23505" ? `Room ${name} already exists` : error.message);
  const beds = Array.from({ length: count }, (_, i) => ({ room_id: room!.id, label: "ABCDEFGHIJKL"[i] }));
  const { error: e2 } = await db.from("beds").insert(beds);
  if (e2) fail("/", e2.message);
  done("/", `Room ${name} added`);
}

export async function replaceQr(f: FormData) {
  const { db } = await owner();
  const id = s(f, "bed");
  const { error } = await db.from("beds").update({ signup_token: randomBytes(12).toString("hex") }).eq("id", id);
  if (error) fail(`/beds/${id}`, error.message);
  done(`/beds/${id}`, "New QR made. The old one no longer works.");
}

export async function approve(f: FormData) {
  const { db } = await owner();
  const { error } = await db.rpc("approve_signup", {
    p_request: s(f, "id"), p_plan: s(f, "plan"), p_rent: n(f, "rent"), p_rate: n(f, "rate"), p_deposit: n(f, "deposit"),
  });
  if (error) fail("/requests", error.message);
  await deleteRejectedIds(db);   // approving one request turns down the others for that bed
  done("/tenants", `${s(f, "name")} is now in the bed`);
}

export async function reject(f: FormData) {
  const { db } = await owner();
  const { error } = await db.from("signup_requests").update({ status: "rejected", decided_at: new Date().toISOString() })
    .eq("id", s(f, "id")).eq("status", "pending");
  if (error) fail("/requests", error.message);
  await deleteRejectedIds(db);
  done("/requests", "Request rejected");
}

export async function moveOut(f: FormData) {
  const { db } = await owner();
  const { error } = await db.rpc("move_out", { p_tenant: s(f, "id"), p_leave: s(f, "leave") || todayIST() });
  if (error) fail("/tenants", error.message);
  done("/tenants", "Leaving date saved");
}

const rentPath = (m: string, k: "ok" | "error", msg: string) =>
  `/rent?m=${/^\d{4}-\d{2}$/.test(m) ? m : ""}&${k}=${encodeURIComponent(msg)}`;

export async function recordPayment(f: FormData) {
  const { db } = await owner();
  const month = s(f, "month"), amount = n(f, "amount"), method = s(f, "method"), paidOn = s(f, "paid_on") || todayIST();
  if (!/^\d{4}-\d{2}$/.test(month)) redirect(rentPath(month, "error", "Pick a month"));
  if (amount < 1) redirect(rentPath(month, "error", "Enter the amount paid"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) redirect(rentPath(month, "error", "Enter the payment date"));
  const { error } = await db.from("payments").insert({
    tenant_id: s(f, "tenant"), month, amount, method: ["upi", "cash", "bank", "other"].includes(method) ? method : "other", paid_on: paidOn,
  });
  if (error) redirect(rentPath(month, "error", error.message));
  revalidatePath("/", "layout");
  redirect(rentPath(month, "ok", `₹${amount.toLocaleString("en-IN")} recorded for ${s(f, "name")}`));
}

export async function deletePayment(f: FormData) {
  const { db } = await owner();
  const month = s(f, "month");
  const { error } = await db.from("payments").delete().eq("id", s(f, "id"));
  if (error) redirect(rentPath(month, "error", error.message));
  revalidatePath("/", "layout");
  redirect(rentPath(month, "ok", "Payment removed"));
}

export async function signOut() {
  const db = await supabase();
  await db.auth.signOut();
  (await cookies()).delete(PG_COOKIE);
  redirect("/login");
}

export async function replacePgQr() {
  const { db, pg } = await owner();
  if (!pg) return fail("/", "Create your PG first");
  const { error } = await db.from("pgs").update({ signup_token: randomBytes(12).toString("hex") }).eq("id", pg.id);
  if (error) fail("/qr", error.message);
  done("/qr", "New PG QR made. The old one no longer works.");
}
