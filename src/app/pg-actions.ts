"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ownerContext, PG_COOKIE } from "@/lib/supabase/server";

/* Owners with several PGs: switch, add and rename. */
const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const remember = async (id: string) =>
  (await cookies()).set(PG_COOKIE, id, { path: "/", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 });
async function owner() { const c = await ownerContext(); if (!c.user) redirect("/login"); return c; }
const safePath = (p: string) => (/^\/(?!\/)[\w\-/?=&.]*$/.test(p) ? p : "/");

export async function switchPg(f: FormData) {
  const { pgs } = await owner();
  const id = s(f, "pg");
  if (!pgs.some(p => p.id === id)) redirect("/pgs?error=" + encodeURIComponent("PG not found"));
  await remember(id);
  revalidatePath("/", "layout");
  // stay on the same tab, but not on a page that belongs to the old PG (a bed, a tenant, a receipt)
  const back = safePath(s(f, "back")).split("?")[0];
  redirect(["/", "/requests", "/tenants", "/rent", "/rent/reminders", "/money", "/complaints", "/pgs"].includes(back) ? back : "/");
}

export async function addPg(f: FormData) {
  const { db } = await owner();
  const name = s(f, "name");
  if (!name) redirect("/pgs?error=" + encodeURIComponent("Enter the PG's name"));
  const { data, error } = await db.from("pgs").insert({ name: name.slice(0, 80) }).select("id").single();
  if (error) redirect("/pgs?error=" + encodeURIComponent(error.code === "23505" ? `You already have a PG called ${name}` : error.message));
  await remember(data!.id);
  revalidatePath("/", "layout");
  redirect("/?ok=" + encodeURIComponent(`${name} added. Add its rooms below.`));
}

export async function savePgSettings(f: FormData) {
  const { db, pg } = await owner();
  if (!pg) redirect("/");
  const name = s(f, "name"), due = Math.round(Number(f.get("due_day")));
  if (!name || !(due >= 1 && due <= 28)) redirect("/pgs?error=" + encodeURIComponent("Enter a name and a due day from 1 to 28"));
  const { error } = await db.from("pgs").update({ name: name.slice(0, 80), due_day: due }).eq("id", pg.id);
  if (error) redirect("/pgs?error=" + encodeURIComponent(error.code === "23505" ? `You already have a PG called ${name}` : error.message));
  revalidatePath("/", "layout");
  redirect("/pgs?ok=" + encodeURIComponent("Saved"));
}
