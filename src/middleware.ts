import { NextResponse, type NextRequest } from "next/server";
import {
  isAuthorizedCloudRequest,
  isCloudDeployMode,
} from "@/lib/server/localRequest";

export function middleware(request: NextRequest) {
  if (!isCloudDeployMode()) {
    return NextResponse.next();
  }

  const expected = process.env.SUPERK_ACCESS_PASSWORD?.trim() ?? "";
  if (!expected) {
    return NextResponse.next();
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
    "/((?!_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
