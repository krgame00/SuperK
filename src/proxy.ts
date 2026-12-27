import { NextResponse, type NextRequest } from "next/server";
import {
  isAuthorizedCloudRequest,
  isCloudDeployMode,
} from "@/lib/server/localRequest";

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

  if (isAuthorizedCloudRequest(request)) {
    return NextResponse.next();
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
