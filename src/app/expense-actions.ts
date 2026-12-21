"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ownerContext } from "@/lib/supabase/server";
import { EXPENSE_CATS } from "@/lib/money";
import { addM, dim, p2 } from "@/lib/rent";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const okMonth = (m: string) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : "");
const back = (m: string, k: "ok" | "error", msg: string): never => { revalidatePath("/", "layout"); redirect(`/money?m=${okMonth(m)}&${k}=${encodeURIComponent(msg)}`); };
async function owner() { const c = await ownerContext(); if (!c.user || !c.pg) redirect("/"); return { ...c, pg: c.pg! }; }

export async function addExpense(f: FormData) {
  const { db, pg } = await owner();
  const on = s(f, "spent_on"), category = s(f, "category"), amount = Math.round(Number(f.get("amount")) || 0), m = on.slice(0, 7);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) back(s(f, "m"), "error", "Pick the date");
  if (!EXPENSE_CATS[category]) back(m, "error", "Pick a category");
  if (amount < 1) back(m, "error", "Enter the amount");
  const { error } = await db.from("expenses").insert({ pg_id: pg.id, spent_on: on, category, amount, note: s(f, "note").slice(0, 200) || null });
  if (error) back(m, "error", error.message);
  back(m, "ok", `${EXPENSE_CATS[category]} ₹${amount.toLocaleString("en-IN")} added`);
}

export async function deleteExpense(f: FormData) {
  const { db } = await owner();
  const { error } = await db.from("expenses").delete().eq("id", s(f, "id"));
  if (error) back(s(f, "m"), "error", error.message);
  back(s(f, "m"), "ok", "Expense removed");
}

/* Copy last month's expenses into this month, same day of the month (clamped), for bills that repeat. */
export async function repeatLastMonth(f: FormData) {
  const { db, pg } = await owner();
  const m = okMonth(s(f, "m"));
  if (!m) back("", "error", "Pick a month");
  const prev = addM(m, -1);
  const [{ data: last }, { count }] = await Promise.all([
    db.from("expenses").select("spent_on,category,amount,note").eq("pg_id", pg.id).gte("spent_on", prev + "-01").lt("spent_on", m + "-01"),
    db.from("expenses").select("id", { count: "exact", head: true }).eq("pg_id", pg.id).gte("spent_on", m + "-01").lt("spent_on", addM(m, 1) + "-01"),
  ]);
  if (count) back(m, "error", "This month already has expenses. Add the rest one by one.");
  if (!last?.length) back(m, "error", "Last month has no expenses to copy");
  const rows = last!.map(e => ({ pg_id: pg.id, category: e.category, amount: e.amount, note: e.note,
    spent_on: `${m}-${p2(Math.min(+String(e.spent_on).slice(8, 10), dim(m)))}` }));
  const { error } = await db.from("expenses").insert(rows);
  if (error) back(m, "error", error.message);
  back(m, "ok", `${rows.length} expenses copied from last month. Edit any that changed.`);
}
