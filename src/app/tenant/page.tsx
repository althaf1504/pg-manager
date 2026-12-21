import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { tenantToken } from "@/lib/tenant-session";
import { tenantSignIn } from "./actions";

export const metadata: Metadata = { title: "Tenant login", robots: { index: false } };

/* Tenant login: phone number + the 6-digit PIN the owner set. Bookmark-able, unlike the private link. */
export default async function TenantLogin({ searchParams }: PageProps<"/tenant">) {
  const { error, phone, out, expired } = await searchParams;
  if (!error && !out && !expired && (await tenantToken())) redirect("/tenant/me");
  return (
    <main className="narrow">
      <h1>My stay</h1>
      <p className="sub">Log in to see your rent, pay, and raise complaints.</p>
      <form action={tenantSignIn} className="card">
        {out && <p className="ok" role="status">You are logged out.</p>}
        {error && <p className="err" role="alert">{String(error)}</p>}
        <label>Phone number<input name="phone" type="tel" inputMode="tel" required autoComplete="tel" defaultValue={phone ? String(phone) : undefined} placeholder="98765 43210" /></label>
        <label>PIN (6 digits)<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="current-password" /></label>
        <button className="p">Log in</button>
      </form>
      <p className="sub">No PIN yet, or forgot it? Ask your PG owner. They set it from their app.</p>
      <p className="note">PG owner? <a href="/login">Owner sign-in is here</a>.</p>
    </main>
  );
}
