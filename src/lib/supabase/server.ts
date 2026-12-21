import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function supabase() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: list => {
        try { list.forEach(({ name, value, options }) => store.set(name, value, options)); } catch { /* called from a page; proxy refreshes */ }
      },
    },
  });
}

/* late_fee and remind_days_before come from migration 0009; they are optional so the app still
   works on a database that hasn't had it yet ("*" below returns whatever columns exist). */
export type Pg = { id: string; name: string; due_day: number; upi_id: string | null; late_fee?: number; remind_days_before?: number };
/* The cookie that remembers which of the owner's PGs is open. It only chooses among PGs the owner's
   own query returned, so a forged value can't open anyone else's PG. */
export const PG_COOKIE = "pg";

/* The signed-in owner, all their PGs, and the one that is open. Cached for one request, so the
   page and the Shell around it share one lookup. */
export const ownerContext = cache(async () => {
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  const { data } = user ? await db.from("pgs").select("*").order("created_at") : { data: null };
  const pgs = (data ?? []) as Pg[];
  const want = (await cookies()).get(PG_COOKIE)?.value;
  const pg = pgs.find(p => p.id === want) ?? pgs[0] ?? null;
  return { db, user, pg, pgs };
});
