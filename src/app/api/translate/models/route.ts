import { NextResponse } from "next/server";

import {
  GeminiRoutingError,
  geminiCatalogManager,
  getGeminiKeyLimit,
} from "@/lib/server/geminiCatalog";
import { geminiRoutingHttpStatus } from "@/lib/server/geminiTranslationRouter";
import { readJsonBodyWithLimit } from "@/lib/server/jsonBodyLimit";
import { requireLocalRequest } from "@/lib/server/localRequest";
import { checkAiRouteRateLimit } from "@/lib/server/aiRateLimit";

const MAX_MODEL_CATALOG_BODY_BYTES = 64 * 1024;

interface ModelCatalogRequestBody {
  apiKey?: string;
  force?: boolean;
}

export async function POST(req: Request) {
  const denial = requireLocalRequest(req);
  if (denial) return denial;
  const rateLimited = checkAiRouteRateLimit(req, "translate-models");
  if (rateLimited) return rateLimited;
  const parsedBody = await readJsonBodyWithLimit(req, MAX_MODEL_CATALOG_BODY_BYTES);
  if (!parsedBody.ok) {
    return NextResponse.json(
      {
        error:
          parsedBody.status === 413
            ? "Model catalog request is too large"
            : "Invalid model catalog request",
      },
      { status: parsedBody.status },
    );
  }
  const raw = parsedBody.data;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return NextResponse.json(
      { error: "Invalid model catalog request" },
      { status: 400 },
    );
  }
  const record = raw as Record<string, unknown>;
  if (
    (record.apiKey !== undefined && typeof record.apiKey !== "string") ||
    (record.force !== undefined && typeof record.force !== "boolean")
  ) {
    return NextResponse.json(
      { error: "Invalid model catalog request" },
      { status: 400 },
    );
  }
  const body = record as ModelCatalogRequestBody;

  try {
    const catalog = await geminiCatalogManager.getCatalog({
      userApiKeyRaw: body.apiKey,
      serverApiKeyRaw: process.env.GEMINI_API_KEY,
      force: body.force === true,
    });

    const snapshot = catalog.snapshot;
    const models = snapshot.models.map((model) => ({
      id: model.id,
      displayName: model.displayName,
      description: model.description,
      releaseChannel: model.releaseChannel,
      availabilityCount: model.availabilityCount,
      totalKeys: model.totalKeys,
      compatibility: model.compatibility,
      ...geminiCatalogManager.getModelHealth(catalog, model.id),
    }));

    return NextResponse.json({
      owner: snapshot.owner,
      source: snapshot.source,
      stale: snapshot.stale,
      discoveredAt: snapshot.discoveredAt,
      expiresAt: snapshot.expiresAt,
      totalKeys: catalog.pool.keys.length,
      maxKeys: getGeminiKeyLimit(),
      validKeys: snapshot.keys.filter((key) => key.valid).length,
      keys: snapshot.keys.map((key) => ({
        slot: key.slot,
        owner: key.owner,
        valid: key.valid,
        modelCount: key.modelCount,
        errorCode: key.errorCode,
      })),
      models,
    });
  } catch (error) {
    if (error instanceof GeminiRoutingError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          model: error.model,
        },
        { status: geminiRoutingHttpStatus(error) },
      );
    }
    return NextResponse.json(
      { error: "Unable to load Gemini model catalog" },
      { status: 502 },
    );
  }
}
