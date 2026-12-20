import { type EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { supabase } from "@/lib/supabase/server";
import { origin } from "@/lib/origin";

/* The email link lands here. Supports both the token-hash link and the PKCE code link. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const db = await supabase();
  const code = q.get("code"), token_hash = q.get("token_hash"), type = q.get("type") as EmailOtpType | null;
  const { error } = code ? await db.auth.exchangeCodeForSession(code)
    : token_hash && type ? await db.auth.verifyOtp({ token_hash, type })
    : { error: new Error("Link is missing its code") };
  const to = error ? "/login?error=" + encodeURIComponent("That sign-in link has expired. Try again.") : "/";
  return NextResponse.redirect((await origin()) + to);
}
