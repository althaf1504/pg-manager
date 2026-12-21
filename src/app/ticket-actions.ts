"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ownerContext } from "@/lib/supabase/server";
import { CATEGORIES } from "@/lib/tickets";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (k: "ok" | "error", msg: string): never => { revalidatePath("/", "layout"); redirect(`/complaints?${k}=${encodeURIComponent(msg)}`); };
async function owner() { const c = await ownerContext(); if (!c.user || !c.pg) redirect("/"); return { ...c, pg: c.pg! }; }

export async function logTicket(f: FormData) {
  const { db, pg } = await owner();
  const category = s(f, "category"), description = s(f, "description");
  if (!CATEGORIES[category]) back("error", "Pick what kind of problem it is");
  if (description.length < 3) back("error", "Describe the problem");
  const { error } = await db.from("tickets").insert({ pg_id: pg.id, room_id: s(f, "room") || null, category, description: description.slice(0, 1000) });
  if (error) back("error", error.message);
  back("ok", "Complaint logged");
}

export async function updateTicket(f: FormData) {
  const { db } = await owner();
  const status = s(f, "status");
  if (!["open", "in_progress", "resolved"].includes(status)) back("error", "Unknown status");
  const now = new Date().toISOString();
  const { error } = await db.from("tickets").update({
    status, owner_note: s(f, "note").slice(0, 500) || null, updated_at: now, resolved_at: status === "resolved" ? now : null,
  }).eq("id", s(f, "id"));
  if (error) back("error", error.message);
  back("ok", status === "resolved" ? "Marked as fixed. The tenant sees it on their page." : "Complaint updated");
}

export async function deleteTicket(f: FormData) {
  const { db } = await owner();
  const { error } = await db.from("tickets").delete().eq("id", s(f, "id"));
  if (error) back("error", error.message);
  back("ok", "Complaint deleted");
}
