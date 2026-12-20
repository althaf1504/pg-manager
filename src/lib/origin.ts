import { headers } from "next/headers";
export async function origin() {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  const h = await headers();
  return `${h.get("x-forwarded-proto") || "https"}://${h.get("host")}`;
}
