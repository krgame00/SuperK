import { requireLocalRequest } from "@/lib/server/localRequest";
import { validateRemoteCleanerUrl } from "@/lib/server/cleanerUrlGuard";
import { writeServerLog } from "@/lib/logger/serverLogger";

const DEFAULT_CLEANER_URL = "http://127.0.0.1:8765";
export const MAX_PROXY_BODY_BYTES = 80 * 1024 * 1024;
export const CLEANER_URL_HEADER = "x-superk-cleaner-url";
export const CLEANER_SECRET_HEADER = "x-superk-cleaner-secret";

interface CleanRouteContext {
  params: Promise<{ path: string[] }>;
}

export async function GET(
  request: Request,
  context: CleanRouteContext,
): Promise<Response> {
  return forward(request, context, false);
}

export async function POST(
  request: Request,
  context: CleanRouteContext,
): Promise<Response> {
  return forward(request, context, true);
}

export async function DELETE(
  request: Request,
  context: CleanRouteContext,
): Promise<Response> {
  return forward(request, context, false);
}

async function forward(
  request: Request,
  context: CleanRouteContext,
  includeBody: boolean,
): Promise<Response> {
  const denial = requireLocalRequest(request);
  if (denial) return denial;
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (
    includeBody &&
    Number.isFinite(declaredLength) &&
    declaredLength > MAX_PROXY_BODY_BYTES
  ) {
    return tooLarge();
  }

  const body = includeBody ? await request.arrayBuffer() : undefined;
  if (body && body.byteLength > MAX_PROXY_BODY_BYTES) return tooLarge();

  const { path } = await context.params;
  // encodeURIComponent leaves "." and ".." untouched, and new URL() then
  // normalizes them away — so dot-segments and any non-/v1 scope must be
  // rejected before the upstream URL is ever built.
  if (
    path[0] !== "v1" ||
    path.some((segment) => segment === "." || segment === "..")
  ) {
    return outOfScope();
  }
  const encodedPath = path.map(encodeURIComponent).join("/");

  const requestedOverrideUrl = request.headers.get(CLEANER_URL_HEADER)?.trim() ?? "";
  let base: string;
  let isCustomOverride = false;
  if (requestedOverrideUrl) {
    const validated = await validateRemoteCleanerUrl(requestedOverrideUrl);
    if (!validated.ok) {
      return Response.json(
        { detail: validated.error, code: validated.code },
        { status: 400, headers: { "cache-control": "no-store" } },
      );
    }
    base = validated.baseUrl;
    isCustomOverride = true;
  } else {
    base = (process.env.SUPERK_CLEANER_URL ?? DEFAULT_CLEANER_URL).replace(/\/+$/, "");
  }

  const target = new URL(`${base}/${encodedPath}`);
  target.search = new URL(request.url).search;
  // Defense in depth: re-verify the normalized upstream path stayed in scope.
  const basePath = new URL(base).pathname.replace(/\/+$/, "");
  if (!target.pathname.startsWith(`${basePath}/v1/`)) {
    return outOfScope();
  }

  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);

  // Never leak server SUPERK_CLEANER_SECRET (e.g. Modal secret) to a user-supplied URL.
  const clientSecret = request.headers.get(CLEANER_SECRET_HEADER)?.trim();
  const serverSecret = process.env.SUPERK_CLEANER_SECRET?.trim();
  const effectiveSecret = isCustomOverride ? clientSecret : (serverSecret || clientSecret);
  if (effectiveSecret) headers.set(CLEANER_SECRET_HEADER, effectiveSecret);
  if (isCustomOverride && target.protocol === "https:") {
    headers.set("ngrok-skip-browser-warning", "1");
  }

  const attempts = request.method === "GET" ? 3 : 1;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const upstream = await fetch(target.toString(), {
        method: request.method,
        headers,
        body,
        cache: "no-store",
        redirect: "error",
      });
      const responseHeaders = new Headers(upstream.headers);
      responseHeaders.set("cache-control", "no-store");
      responseHeaders.delete("connection");
      responseHeaders.delete("transfer-encoding");
      responseHeaders.delete("content-encoding");
      responseHeaders.delete("content-length");
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    } catch {
      if (attempt < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }
  }

  writeServerLog({
    level: "warn",
    category: "clean",
    message: `${isCustomOverride ? "Remote" : "Local"} cleaning service is unavailable (target: ${target.pathname})`,
  });

  return Response.json(
    {
      detail: isCustomOverride
        ? "Remote cleaning service is unavailable. Verify the Colab/tunnel URL is running and try again."
        : "Local cleaning service is unavailable. Start it and try again.",
    },
    {
      status: 503,
      headers: { "cache-control": "no-store" },
    },
  );
}

function tooLarge(): Response {
  return Response.json(
    { detail: "Image is too large. Maximum upload size is 80 MB." },
    { status: 413, headers: { "cache-control": "no-store" } },
  );
}

function outOfScope(): Response {
  return Response.json(
    { detail: "Requested cleaning path is outside the proxy scope." },
    { status: 400, headers: { "cache-control": "no-store" } },
  );
}
