import { isCloudDeployMode, requireLocalRequest } from "@/lib/server/localRequest";
import { validateRemoteCleanerUrl } from "@/lib/server/cleanerUrlGuard";
import {
  CLEANER_SECRET_HEADER,
  resolveDefaultCleanerUrl,
} from "@/lib/server/cleanerConfig";
import {
  createExtensionPreflightResponse,
  withExtensionCors,
} from "@/lib/server/extensionOrigin";
import { getPinnedDispatcher, type PinnedRequestInit } from "@/lib/server/pinnedFetch";
import { writeServerLog } from "@/lib/logger/serverLogger";

export const MAX_PROXY_BODY_BYTES = 80 * 1024 * 1024;
export const CLEANER_URL_HEADER = "x-superk-cleaner-url";
export { CLEANER_SECRET_HEADER };
export const CLEANER_FALLBACK_HEADER = "x-superk-cleaner-fallback";
export const CLEANER_FALLBACK_USED_HEADER = "x-superk-cleaner-fallback-used";

const FALLBACK_TRIGGER_STATUSES = new Set([502, 503, 504, 530]);

interface CleanRouteContext {
  params: Promise<{ path: string[] }>;
}

export async function OPTIONS(request: Request): Promise<Response> {
  return createExtensionPreflightResponse(request);
}

export async function GET(
  request: Request,
  context: CleanRouteContext,
): Promise<Response> {
  return withExtensionCors(await forward(request, context, false), request.headers.get("origin"));
}

export async function POST(
  request: Request,
  context: CleanRouteContext,
): Promise<Response> {
  return withExtensionCors(await forward(request, context, true), request.headers.get("origin"));
}

export async function DELETE(
  request: Request,
  context: CleanRouteContext,
): Promise<Response> {
  return withExtensionCors(await forward(request, context, false), request.headers.get("origin"));
}

type CleanRoutePolicy = "allowed" | "local_only" | "out_of_scope";

function classifyCleanProxyRoute(method: string, path: readonly string[]): CleanRoutePolicy {
  if (
    path.length < 2 ||
    path[0] !== "v1" ||
    path.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    return "out_of_scope";
  }

  const m = method.toUpperCase();
  const [, a, b, c, d, e] = path;

  if (m === "GET") {
    if (path.length === 2 && a === "health") return "allowed";
    if (path.length === 3 && a === "models" && b === "status") return "allowed";
    if (path.length === 3 && a === "system" && b === "storage") return "local_only";
    if (path.length === 3 && a === "jobs" && b) return "allowed";
    if (path.length === 4 && a === "jobs" && b && c === "result") return "allowed";
    if (path.length === 5 && a === "jobs" && b && c === "assets" && d) return "allowed";
    return "out_of_scope";
  }

  if (m === "POST") {
    if (path.length === 2 && a === "jobs") return "allowed";
    if (path.length === 3 && a === "jobs" && b === "restore") return "allowed";
    if (path.length === 3 && a === "jobs" && (b === "purge" || b === "flush-memory")) {
      return "local_only";
    }
    if (path.length === 3 && a === "models" && b === "unload") return "local_only";
    if (path.length === 6 && a === "jobs" && b && c === "regions" && d && e === "retry") {
      return "allowed";
    }
    if (path.length === 3 && a === "clean" && b === "crop") return "allowed";
    if (
      path.length === 3 &&
      a === "detect" &&
      (b === "bubbles" || b === "textless-pair")
    ) {
      return "allowed";
    }
    return "out_of_scope";
  }

  if (m === "DELETE") {
    if (path.length === 3 && a === "jobs" && b) return "allowed";
    if (path.length === 3 && a === "projects" && b) return "allowed";
    return "out_of_scope";
  }

  return "out_of_scope";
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

  const { path } = await context.params;
  const routePolicy = classifyCleanProxyRoute(request.method, path);
  if (routePolicy === "out_of_scope") {
    return outOfScope();
  }
  if (routePolicy === "local_only" && isCloudDeployMode()) {
    return Response.json(
      { detail: "Requested cleaning administration route is disabled in cloud deploy mode." },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
  }
  const encodedPath = path.map(encodeURIComponent).join("/");

  const requestedOverrideUrl = request.headers.get(CLEANER_URL_HEADER)?.trim() ?? "";
  const defaultBase = resolveDefaultCleanerUrl();
  let base: string;
  let isCustomOverride = false;
  let pinnedDispatcher: unknown;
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
    pinnedDispatcher = getPinnedDispatcher(validated.hostname, validated.resolvedIps);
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

  const canStreamBody =
    includeBody &&
    !allowFallback &&
    Number.isFinite(declaredLength) &&
    declaredLength > 0 &&
    declaredLength <= MAX_PROXY_BODY_BYTES &&
    request.body !== null;

  const body: BodyInit | undefined = includeBody
    ? canStreamBody
      ? request.body!
      : await request.arrayBuffer()
    : undefined;
  if (body instanceof ArrayBuffer && body.byteLength > MAX_PROXY_BODY_BYTES) {
    return tooLarge();
  }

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
      const fetchInit: PinnedRequestInit & { duplex?: "half" } = {
        method: request.method,
        headers,
        body,
        cache: "no-store",
        redirect: "error",
        ...(canStreamBody ? { duplex: "half" as const } : {}),
        ...(pinnedDispatcher ? { dispatcher: pinnedDispatcher } : {}),
      };
      const upstream = await fetch(target.toString(), fetchInit);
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
