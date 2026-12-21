"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ownerContext } from "@/lib/supabase/server";
import { isLang } from "@/lib/reminders";
import { todayIST } from "@/lib/rent";

/* Today's reminders. The owner's own WhatsApp sends the messages; these only remember choices. */
const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
async function owner() { const c = await ownerContext(); if (!c.user) redirect("/login"); return c; }
const ids = (v: unknown) => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 500);

/* Called as the owner opens each WhatsApp chat. RLS limits the update to the owner's own tenants.
   Returns an error message instead of redirecting, because the send screen stays open. */
export async function markReminded(tenantIds: string[]) {
  const { db, pg } = await owner();
  const list = ids(tenantIds);
  if (!pg || !list.length) return { error: null };
  const { error } = await db.from("tenants").update({ last_reminded_on: todayIST() }).eq("pg_id", pg.id).in("id", list);
  return { error: error?.message ?? null };
}

export async function setLanguage(tenantId: string, lang: string) {
  const { db, pg } = await owner();
  if (!pg || !ids([tenantId]).length || !isLang(lang)) return { error: "Unknown language" };
  const { error } = await db.from("tenants").update({ language: lang }).eq("pg_id", pg.id).eq("id", tenantId);
  revalidatePath("/tenants");
  return { error: error?.message ?? null };
}

export async function saveLanguage(f: FormData) {
  const r = await setLanguage(s(f, "id"), s(f, "language"));
  revalidatePath("/", "layout");
  redirect("/tenants?" + (r.error ? "error=" + encodeURIComponent(r.error) : "ok=" + encodeURIComponent(`Message language saved for ${s(f, "name")}`)));
}

export async function saveReminderSettings(f: FormData) {
  const { db, pg } = await owner();
  if (!pg) redirect("/");
  const fee = Math.round(Number(f.get("late_fee"))), before = Math.round(Number(f.get("remind_days_before")));
  if (!(fee >= 0 && fee <= 100000) || !(before >= 0 && before <= 10))
    redirect("/pgs?error=" + encodeURIComponent("Late fee must be 0 to 100000 and heads-up days 0 to 10"));
  const { error } = await db.from("pgs").update({ late_fee: fee, remind_days_before: before }).eq("id", pg.id);
  if (error) redirect("/pgs?error=" + encodeURIComponent(error.message));
  revalidatePath("/", "layout");
  redirect("/pgs?ok=" + encodeURIComponent("Reminder settings saved"));
}
