import type { NextConfig } from "next";

// Every screen here is per-owner or per-QR data, so pages render on each request.
const nextConfig: NextConfig = {
  // The sign-up form sends two ID photos of at most 2 MB each. Vercel refuses requests over 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4.4mb" } },
};

export default nextConfig;
