import type { Metadata } from "next";
import StayView from "../StayView";

export const metadata: Metadata = { title: "My stay", robots: { index: false } };

/* The tenant's page opened from the private link. Still works when the owner has also set a PIN. */
export default async function MyStay({ params, searchParams }: PageProps<"/pay/[token]">) {
  const { token } = await params;
  return <StayView token={token} home="link" query={await searchParams} />;
}
