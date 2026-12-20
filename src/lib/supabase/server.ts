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

/* The signed-in owner and their PG, or a redirect to sign in. */
export async function ownerContext() {
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  const { data: pg } = user ? await db.from("pgs").select("id,name,due_day,upi_id").limit(1).maybeSingle() : { data: null };
  return { db, user, pg };
}
