import { cookies } from "next/headers";

/* A logged-in tenant's cookie holds their pay_token: the same key as their private link, so every
   tenant-side database function works unchanged and can only ever return that tenant's data.
   http-only (page scripts can't read it), Secure in production, 30 days. The owner's "New link"
   button changes the token, which logs the tenant out on every device. */
export const TENANT_COOKIE = "tenant";
export const TOKEN_RE = /^[0-9a-f]{24}$/;

export async function tenantToken(): Promise<string | null> {
  const v = (await cookies()).get(TENANT_COOKIE)?.value ?? "";
  return TOKEN_RE.test(v) ? v : null;
}

export async function setTenantToken(token: string) {
  (await cookies()).set(TENANT_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30,
  });
}

export async function clearTenantToken() {
  (await cookies()).delete(TENANT_COOKIE);
}
