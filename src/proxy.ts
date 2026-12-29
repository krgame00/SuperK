import { NextResponse, type NextRequest } from "next/server";
import {
  clearCloudAuthFailures,
  isCloudAuthRateLimited,
  recordCloudAuthFailure,
} from "@/lib/server/authRateLimit";
import { isExtensionOriginAllowed } from "@/lib/server/extensionOrigin";
import {
  isAuthorizedCloudRequest,
  isCloudDeployMode,
} from "@/lib/server/localRequest";

const EXTENSION_PREFLIGHT_PATHS = new Set([
  "/api/extension/settings",
  "/api/extension/publish-back",
  "/api/extension/workspace/append",
  "/api/translate",
  "/api/translation-review",
]);

function isExtensionPreflightPath(pathname: string): boolean {
  if (EXTENSION_PREFLIGHT_PATHS.has(pathname)) {
    return true;
  }
  return pathname.startsWith("/api/clean/v1/");
}

function isAllowedExtensionPreflight(request: NextRequest): boolean {
  if (request.method !== "OPTIONS") {
    return false;
  }
  const pathname = request.nextUrl.pathname.replace(/\/+$/, "");
  if (!isExtensionPreflightPath(pathname)) {
    return false;
  }
  const origin = request.headers.get("origin")?.trim() ?? "";
  const requestedMethod =
    request.headers.get("access-control-request-method")?.trim() ?? "";
  if (!origin || !requestedMethod) {
    return false;
  }
  return isExtensionOriginAllowed(origin);
}

function buildProxyErrorResponse(
  request: NextRequest,
  status: number,
  code: string,
  message: string,
  extraHeaders: Record<string, string> = {},
): NextResponse {
  const headers: Record<string, string> = {
    "cache-control": "no-store",
    ...extraHeaders,
  };
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: message, detail: message, code },
      { status, headers },
    );
  }
  return new NextResponse(message, { status, headers });
}

export function proxy(request: NextRequest) {
  if (!isCloudDeployMode()) {
    return NextResponse.next();
  }

  const expected = process.env.SUPERK_ACCESS_PASSWORD?.trim() ?? "";
  if (!expected) {
    return buildProxyErrorResponse(
      request,
      503,
      "CLOUD_MISCONFIGURED",
      "Server misconfigured: SUPERK_ACCESS_PASSWORD is required in cloud mode.",
    );
  }

  if (isAllowedExtensionPreflight(request)) {
    return NextResponse.next();
  }

  const rateStatus = isCloudAuthRateLimited(request);
  if (rateStatus.limited) {
    return buildProxyErrorResponse(
      request,
      429,
      "AUTH_RATE_LIMITED",
      "Too many authentication attempts. Please try again later.",
      { "retry-after": String(rateStatus.retryAfterSec) },
    );
  }

  if (isAuthorizedCloudRequest(request)) {
    clearCloudAuthFailures(request);
    return NextResponse.next();
  }

  if (
    request.headers.get("authorization") ||
    request.headers.get("x-superk-access-token")
  ) {
    recordCloudAuthFailure(request);
  }

  return buildProxyErrorResponse(
    request,
    401,
    "UNAUTHORIZED",
    "Authentication required",
    { "www-authenticate": 'Basic realm="SuperK"' },
  );
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico$|icon\\.png$|apple-icon\\.png$|icon-512\\.png$|app-icon\\.ico$|manifest\\.webmanifest$|robots\\.txt$).*)",
  ],
};
