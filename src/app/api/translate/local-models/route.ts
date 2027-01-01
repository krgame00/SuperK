import { NextResponse } from "next/server";

import { readJsonBodyWithLimit } from "@/lib/server/jsonBodyLimit";
import { validateLocalBaseUrl } from "@/lib/server/localBaseUrlGuard";
import { probeLocalEngine, redactLocalSecrets } from "@/lib/server/localEngine";
import { requireLocalRequest } from "@/lib/server/localRequest";
import { checkAiRouteRateLimit } from "@/lib/server/aiRateLimit";
import { normalizeLocalBaseUrl } from "@/lib/translation/modelPreference";

const MAX_LOCAL_MODELS_BODY_BYTES = 64 * 1024;

interface LocalModelsRequestBody {
  baseUrl?: string;
  apiKey?: string;
}

export async function POST(req: Request) {
  const denial = requireLocalRequest(req);
  if (denial) return denial;
  const rateLimited = checkAiRouteRateLimit(req, "local-models");
  if (rateLimited) return rateLimited;
  const parsedBody = await readJsonBodyWithLimit(req, MAX_LOCAL_MODELS_BODY_BYTES);
  if (!parsedBody.ok) {
    return NextResponse.json(
      {
        error:
          parsedBody.status === 413
            ? "Local model probe request is too large"
            : "Invalid local model probe payload",
        code: parsedBody.status === 413 ? "PAYLOAD_TOO_LARGE" : "INVALID_REQUEST",
      },
      { status: parsedBody.status },
    );
  }
  const rawBody = parsedBody.data;
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: "Missing or invalid local base URL", code: "INVALID_BASE_URL" },
      { status: 400 },
    );
  }
  const body = rawBody as LocalModelsRequestBody;
  if (
    (body.baseUrl !== undefined && typeof body.baseUrl !== "string") ||
    (body.apiKey !== undefined && typeof body.apiKey !== "string")
  ) {
    return NextResponse.json(
      { error: "Missing or invalid local base URL", code: "INVALID_BASE_URL" },
      { status: 400 },
    );
  }
  const raw = typeof body.baseUrl === "string" ? body.baseUrl : "";
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : undefined;
  if (!normalizeLocalBaseUrl(raw)) {
    return NextResponse.json(
      { error: "Missing or invalid local base URL", code: "INVALID_BASE_URL" },
      { status: 400 },
    );
  }
  const validation = await validateLocalBaseUrl(raw);
  if (!validation.ok) {
    return NextResponse.json(
      {
        error: redactLocalSecrets(validation.error, [apiKey]),
        code: validation.code,
      },
      { status: 400 },
    );
  }
  // "Daemon not found" is a successful status check with a negative result,
  // so both probe outcomes answer 200 and the UI reads ok/code.
  const result = await probeLocalEngine({
    baseUrl: validation.baseUrl,
    ...(apiKey ? { apiKey } : {}),
  });
  return NextResponse.json(result);
}
