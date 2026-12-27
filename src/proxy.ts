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
]);

function isAllowedExtensionPreflight(request: NextRequest): boolean {
  if (request.method !== "OPTIONS") {
    return false;
  }
  const pathname = request.nextUrl.pathname.replace(/\/+$/, "");
  if (!EXTENSION_PREFLIGHT_PATHS.has(pathname)) {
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

export function proxy(request: NextRequest) {
  if (!isCloudDeployMode()) {
    return NextResponse.next();
  }

  const expected = process.env.SUPERK_ACCESS_PASSWORD?.trim() ?? "";
  if (!expected) {
    return new NextResponse(
      "Server misconfigured: SUPERK_ACCESS_PASSWORD is required in cloud mode.",
      {
        status: 503,
        headers: {
          "cache-control": "no-store",
        },
      },
    );
  }

  if (isAllowedExtensionPreflight(request)) {
    return NextResponse.next();
  }

  const rateStatus = isCloudAuthRateLimited(request);
  if (rateStatus.limited) {
    return new NextResponse("Too many authentication attempts. Please try again later.", {
      status: 429,
      headers: {
        "retry-after": String(rateStatus.retryAfterSec),
        "cache-control": "no-store",
      },
    });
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

  return new NextResponse("Authentication required", {
    status: 401,
    headers: {
      "www-authenticate": 'Basic realm="SuperK"',
      "cache-control": "no-store",
    },
  });
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico$|icon\\.png$|apple-icon\\.png$|icon-512\\.png$|app-icon\\.ico$|manifest\\.webmanifest$).*)",
  ],
};
