"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ownerContext } from "@/lib/supabase/server";
import { todayIST } from "@/lib/rent";
import { rentCharged } from "@/lib/settle";
import { fdate, type Tenant } from "@/lib/data";

/* Move-out settlement. The rent charged is worked out here from the database, never taken from the form. */
const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const n = (f: FormData, k: string) => Math.max(0, Math.round(Number(f.get(k)) || 0));
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
async function owner() { const c = await ownerContext(); if (!c.user || !c.pg) redirect("/"); return { ...c, pg: c.pg! }; }

export async function settleTenant(f: FormData) {
  const { db, pg } = await owner();
  const id = s(f, "id"), leave = s(f, "leave"), method = s(f, "method"), replace = s(f, "replace");
  let redo = replace ? "&redo=1" : "";
  const back = (msg: string): never => redirect(`/tenants/${id}/settle?leave=${leave}${redo}&error=${encodeURIComponent(msg)}`);
  if (!isDate(leave)) back("Pick the leaving date");
  const { data: t } = await db.from("tenants").select("*").eq("id", id).eq("pg_id", pg.id).maybeSingle();
  if (!t) return back("Tenant not found");
  const x = t as Tenant;
  if (leave <= x.join_date) back("Leaving date must be after the joining date");
  const today = todayIST();
  const charged = rentCharged({ id: x.id, join: x.join_date, plan: x.plan, rent: x.rent, rate: x.rate }, leave, today);
  // Settling again with another leaving date: the old settlement (and the ledger entries it made) goes first.
  if (replace) {
    const { error } = await db.from("settlements").delete().eq("id", replace).eq("tenant_id", id).eq("pg_id", pg.id);
    if (error) back(error.message);
    redo = "";
  }
  const { data, error } = await db.rpc("settle_move_out", {
    p_tenant: id, p_leave: leave, p_charged: charged, p_waived: n(f, "waived"), p_deductions: n(f, "deductions"),
    p_note: s(f, "note") || null, p_method: method || null, p_refunded_on: isDate(s(f, "refunded_on")) ? s(f, "refunded_on") : null,
  });
  if (error) back((error.code === "P0001" ? error.message : "Could not save the settlement. Check the amounts.")
    + (replace ? " The earlier settlement was removed, so settle again below." : ""));
  revalidatePath("/", "layout");
  redirect(`/settlements/${data}?ok=${encodeURIComponent(leave > today ? `${x.name} is settled and keeps the bed until ${fdate(leave)}` : `${x.name} is settled and moved out`)}`);
}

export async function markRefunded(f: FormData) {
  const { db } = await owner();
  const id = s(f, "id"), method = s(f, "method"), on = s(f, "refunded_on");
  if (!["upi", "cash", "bank", "other"].includes(method) || !isDate(on)) redirect(`/settlements/${id}?error=${encodeURIComponent("Pick how and when you paid it")}`);
  const { error } = await db.from("settlements").update({ refund_method: method, refunded_on: on }).eq("id", id);
  if (error) redirect(`/settlements/${id}?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/", "layout");
  redirect(`/settlements/${id}?ok=${encodeURIComponent("Marked as paid")}`);
}

export async function undoSettlement(f: FormData) {
  const { db } = await owner();
  const id = s(f, "id"), tenant = s(f, "tenant");
  const { error } = await db.from("settlements").delete().eq("id", id);
  if (error) redirect(`/settlements/${id}?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/", "layout");
  redirect(`/tenants/${tenant}/settle?ok=${encodeURIComponent("Settlement removed. The leaving date is kept; change it below if needed.")}`);
}
