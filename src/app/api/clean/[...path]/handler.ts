import { requireLocalRequest } from "@/lib/server/localRequest";
import { validateRemoteCleanerUrl } from "@/lib/server/cleanerUrlGuard";
import { writeServerLog } from "@/lib/logger/serverLogger";

const DEFAULT_CLEANER_URL = "http://127.0.0.1:8765";
export const MAX_PROXY_BODY_BYTES = 80 * 1024 * 1024;
export const CLEANER_URL_HEADER = "x-superk-cleaner-url";
export const CLEANER_SECRET_HEADER = "x-superk-cleaner-secret";
export const CLEANER_FALLBACK_HEADER = "x-superk-cleaner-fallback";
export const CLEANER_FALLBACK_USED_HEADER = "x-superk-cleaner-fallback-used";

const FALLBACK_TRIGGER_STATUSES = new Set([502, 503, 504, 530]);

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

function buildProxyResponse(upstream: Response, fallbackUsed: boolean): Response {
  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.set("cache-control", "no-store");
  if (fallbackUsed) {
    responseHeaders.set(CLEANER_FALLBACK_USED_HEADER, "1");
  }
  responseHeaders.delete("connection");
  responseHeaders.delete("transfer-encoding");
  responseHeaders.delete("content-encoding");
  responseHeaders.delete("content-length");
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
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
  const defaultBase = (process.env.SUPERK_CLEANER_URL ?? DEFAULT_CLEANER_URL).replace(/\/+$/, "");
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
    base = defaultBase;
  }

  const requestSearch = new URL(request.url).search;
  const target = new URL(`${base}/${encodedPath}`);
  target.search = requestSearch;
  // Defense in depth: re-verify the normalized upstream path stayed in scope.
  const basePath = new URL(base).pathname.replace(/\/+$/, "");
  if (!target.pathname.startsWith(`${basePath}/v1/`)) {
    return outOfScope();
  }

  const contentType = request.headers.get("content-type");
  const headers = new Headers();
  if (contentType) headers.set("content-type", contentType);

  // Never leak server SUPERK_CLEANER_SECRET (e.g. Modal secret) to a user-supplied URL.
  const clientSecret = request.headers.get(CLEANER_SECRET_HEADER)?.trim();
  const serverSecret = process.env.SUPERK_CLEANER_SECRET?.trim();
  const effectiveSecret = isCustomOverride ? clientSecret : (serverSecret || clientSecret);
  if (effectiveSecret) headers.set(CLEANER_SECRET_HEADER, effectiveSecret);
  if (isCustomOverride && target.protocol === "https:") {
    headers.set("ngrok-skip-browser-warning", "1");
  }

  const allowFallback =
    isCustomOverride &&
    request.headers.get(CLEANER_FALLBACK_HEADER) === "1" &&
    base !== defaultBase;

  const tryDefaultFallback = async (reason: string): Promise<Response | null> => {
    if (!allowFallback) return null;
    const fallbackTarget = new URL(`${defaultBase}/${encodedPath}`);
    fallbackTarget.search = requestSearch;
    const fallbackBasePath = new URL(defaultBase).pathname.replace(/\/+$/, "");
    if (!fallbackTarget.pathname.startsWith(`${fallbackBasePath}/v1/`)) {
      return null;
    }
    const fallbackHeaders = new Headers();
    if (contentType) fallbackHeaders.set("content-type", contentType);
    if (serverSecret) fallbackHeaders.set(CLEANER_SECRET_HEADER, serverSecret);
    try {
      const fallbackUpstream = await fetch(fallbackTarget.toString(), {
        method: request.method,
        headers: fallbackHeaders,
        body,
        cache: "no-store",
        redirect: "error",
      });
      writeServerLog({
        level: "warn",
        category: "clean",
        message: `Remote cleaner unavailable (${reason}); fell back to default cleaner for ${fallbackTarget.pathname}`,
      });
      return buildProxyResponse(fallbackUpstream, true);
    } catch {
      return null;
    }
  };

  const attempts = request.method === "GET" ? 3 : 1;
  let lastBadGatewayResponse: Response | null = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const upstream = await fetch(target.toString(), {
        method: request.method,
        headers,
        body,
        cache: "no-store",
        redirect: "error",
      });
      if (allowFallback && FALLBACK_TRIGGER_STATUSES.has(upstream.status)) {
        lastBadGatewayResponse = upstream;
        break;
      }
      return buildProxyResponse(upstream, false);
    } catch {
      if (attempt < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }
  }

  const fallbackResponse = await tryDefaultFallback(
    lastBadGatewayResponse ? `HTTP ${lastBadGatewayResponse.status}` : "network error",
  );
  if (fallbackResponse) {
    return fallbackResponse;
  }
  if (lastBadGatewayResponse) {
    return buildProxyResponse(lastBadGatewayResponse, false);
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
