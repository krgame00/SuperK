import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";
import { SECURITY_HEADERS } from "./lib/server/securityHeaders";

const withPWA = withPWAInit({
  dest: "public",
  disable: true,
});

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

export default withPWA(nextConfig);
