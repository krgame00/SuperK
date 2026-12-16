import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./lib/server/securityHeaders";

const nextConfig: NextConfig = {
  output: "standalone",
  turbopack: {},
  async headers() {
    return [
      {
        source: "/:path*",
        headers: SECURITY_HEADERS,
      },
    ];
  },
};

export default nextConfig;
