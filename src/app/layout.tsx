import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "PG manager", description: "Beds, tenants, rent and QR sign-up for PG owners" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1a0f1f" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
