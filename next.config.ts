import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // 403 is a first-class outcome of the admin-role guard. Without this flag
  // forbidden() only throws and no custom 403 page is rendered.
  experimental: { authInterrupts: true },
};

export default nextConfig;
