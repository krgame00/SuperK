import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./lib/server/securityHeaders";

const nextConfig: NextConfig = {
  output: "standalone",
  turbopack: {},
  experimental: {
    // Allow large manga image uploads through src/proxy.ts (matches /api/clean's 80 MB cap).
    proxyClientMaxBodySize: "85mb",
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: SECURITY_HEADERS,
      },
      {
        source: "/api/:path*",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
};

export default nextConfig;
