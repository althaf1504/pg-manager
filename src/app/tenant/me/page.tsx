import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { tenantToken } from "@/lib/tenant-session";
import StayView from "../../pay/StayView";
import { tenantSignOut } from "../actions";

export const metadata: Metadata = { title: "My stay", robots: { index: false } };

/* The logged-in tenant's page: same as the private-link page, with the key taken from the cookie. */
export default async function Me({ searchParams }: PageProps<"/tenant/me">) {
  const token = await tenantToken();
  if (!token) redirect("/tenant");
  const signOut = <form action={tenantSignOut}><button className="q">Log out</button></form>;
  return <StayView token={token} home="me" query={await searchParams} signOut={signOut} />;
}
