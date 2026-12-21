import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/* Keeps the owner's sign-in fresh and sends signed-out visitors to /login.
   /join/* (sign-up), /pay/* (tenant pay link), /tenant and /tenant/* (tenant login) and /auth/* stay public.
   Note /tenants (owner's list) is NOT public: the tenant paths are matched exactly. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const db = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: list => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user } } = await db.auth.getUser();
  const path = request.nextUrl.pathname;
  const open = path.startsWith("/join/") || path.startsWith("/pay/") || path.startsWith("/auth/") || path === "/login"
    || path === "/tenant" || path.startsWith("/tenant/");
  if (!user && !open) {
    const to = request.nextUrl.clone();
    to.pathname = "/login"; to.search = "";
    return NextResponse.redirect(to);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
