export interface SecurityHeaderEntry {
  key: string;
  value: string;
}

/** Baseline HTTP response security headers applied to all Next.js routes. */
export const SECURITY_HEADERS: SecurityHeaderEntry[] = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];
