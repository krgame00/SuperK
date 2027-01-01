import { NextRequest, NextResponse } from "next/server";
import { validateRemoteCleanerUrl } from "@/lib/server/cleanerUrlGuard";
import {
  buildExtensionCorsHeaders,
  isExtensionOriginAllowed,
} from "@/lib/server/extensionOrigin";
import {
  getSyncedExtensionSettings,
  updateSyncedExtensionSettings,
  _resetSettingsForTest,
  type ExtensionSettingsPayload,
} from "@/lib/server/extensionSettingsStore";
import { geminiCatalogManager } from "@/lib/server/geminiCatalog";
import { readJsonBodyWithLimit } from "@/lib/server/jsonBodyLimit";
import { extractPairingToken, verifyPairingToken } from "@/lib/server/pairing";
import { attachRequestId, resolveRequestId } from "@/lib/server/requestId";
import { parseModelPreference } from "@/lib/translation/modelPreference";

export {
  getSyncedExtensionSettings,
  _resetSettingsForTest,
  type ExtensionSettingsPayload,
};

export const MAX_EXTENSION_SETTINGS_BODY_BYTES = 256 * 1024;
const MAX_EXTENSION_GLOSSARY_ENTRIES = 256;
const MAX_EXTENSION_LANG_LENGTH = 64;

export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!isExtensionOriginAllowed(origin)) {
    return new NextResponse(JSON.stringify({ error: "Forbidden origin" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }
  return new NextResponse(null, {
    status: 204,
    headers: buildExtensionCorsHeaders(origin),
  });
}

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request);
  return attachRequestId(await handleExtensionSettingsGet(request), requestId);
}

async function handleExtensionSettingsGet(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!isExtensionOriginAllowed(origin)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }

  const pairingToken = extractPairingToken(request);
  if (!verifyPairingToken(pairingToken)) {
    return NextResponse.json(
      { error: "Unauthorized: Invalid or missing pairing token" },
      { status: 401, headers: buildExtensionCorsHeaders(origin) }
    );
  }

  const currentSettings = getSyncedExtensionSettings();
  const userApiKey = currentSettings.geminiApiKey || "";
  const activeApiKeyForCatalog = userApiKey || process.env.GEMINI_API_KEY || "";
  let modelCatalog: ExtensionSettingsPayload["modelCatalog"];
  if (activeApiKeyForCatalog) {
    try {
      const { snapshot } = await geminiCatalogManager.getCatalog({
        userApiKeyRaw: userApiKey || undefined,
        serverApiKeyRaw: process.env.GEMINI_API_KEY || undefined,
      });
      modelCatalog = {
        source: snapshot.source,
        stale: snapshot.stale,
        models: snapshot.models.map((model) => ({
          id: model.id,
          displayName: model.displayName,
          releaseChannel: model.releaseChannel,
          availabilityCount: model.availabilityCount,
          totalKeys: model.totalKeys,
        })),
      };
    } catch {
      modelCatalog = currentSettings.modelCatalog;
    }
  }

  const responsePayload = {
    ...currentSettings,
    // Never expose secret keys to callers!
    geminiApiKey: "",
    hasServerKey: Boolean(process.env.GEMINI_API_KEY),
    modelCatalog,
  };

  return NextResponse.json(responsePayload, {
    headers: buildExtensionCorsHeaders(origin),
  });
}

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request);
  return attachRequestId(await handleExtensionSettingsPost(request), requestId);
}

async function handleExtensionSettingsPost(request: NextRequest) {
  const origin = request.headers.get("origin");
  const corsHeaders = buildExtensionCorsHeaders(origin);
  if (!isExtensionOriginAllowed(origin)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }

  const pairingToken = extractPairingToken(request);
  if (!verifyPairingToken(pairingToken)) {
    return NextResponse.json(
      { error: "Unauthorized: Invalid or missing pairing token" },
      { status: 401, headers: corsHeaders }
    );
  }

  const parsedBody = await readJsonBodyWithLimit(request, MAX_EXTENSION_SETTINGS_BODY_BYTES);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.status === 413 ? "Extension settings payload is too large" : "Failed to parse body" },
      { status: parsedBody.status, headers: { ...corsHeaders, "cache-control": "no-store" } },
    );
  }
  const body = parsedBody.data as Record<string, unknown>;

  try {
    if (typeof body !== "object" || body === null) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400, headers: corsHeaders });
    }

    let validatedOcrServiceUrl: string | undefined;
    if (typeof body.ocrServiceUrl === "string") {
      const trimmedUrl = body.ocrServiceUrl.trim();
      if (trimmedUrl.length > 0) {
        const checkedUrl = await validateRemoteCleanerUrl(trimmedUrl);
        if (!checkedUrl.ok) {
          return NextResponse.json(
            { error: "Invalid ocrServiceUrl", code: checkedUrl.code },
            { status: 400, headers: { ...corsHeaders, "cache-control": "no-store" } },
          );
        }
        validatedOcrServiceUrl = checkedUrl.baseUrl;
      }
    }

    let validatedGlossary: Array<Record<string, string>> | undefined;
    if (body.glossary !== undefined) {
      if (!Array.isArray(body.glossary) || body.glossary.length > MAX_EXTENSION_GLOSSARY_ENTRIES) {
        return NextResponse.json(
          { error: `Invalid glossary (max ${MAX_EXTENSION_GLOSSARY_ENTRIES} entries)` },
          { status: 400, headers: { ...corsHeaders, "cache-control": "no-store" } },
        );
      }
      validatedGlossary = [];
      for (const item of body.glossary) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const entry = item as Record<string, unknown>;
        const sanitized: Record<string, string> = {};
        for (const field of ["source", "target", "original", "translation", "note", "gender"] as const) {
          if (typeof entry[field] === "string") {
            const trimmed = entry[field].trim().slice(0, 160);
            if (trimmed) sanitized[field] = trimmed;
          }
        }
        const hasModern = Boolean(sanitized.source && sanitized.target);
        const hasLegacy = Boolean(sanitized.original && sanitized.translation);
        if (hasModern || hasLegacy) {
          validatedGlossary.push(sanitized);
        }
      }
    }

    if (
      typeof body.modelPreference === "string" &&
      body.modelPreference.trim() &&
      parseModelPreference(body.modelPreference) === null
    ) {
      return NextResponse.json(
        { error: "Invalid model preference" },
        { status: 400, headers: { ...corsHeaders, "cache-control": "no-store" } },
      );
    }

    if (
      (typeof body.targetLang === "string" && body.targetLang.trim().length > MAX_EXTENSION_LANG_LENGTH) ||
      (typeof body.sourceLang === "string" && body.sourceLang.trim().length > MAX_EXTENSION_LANG_LENGTH)
    ) {
      return NextResponse.json(
        { error: "Invalid language value" },
        { status: 400, headers: { ...corsHeaders, "cache-control": "no-store" } },
      );
    }

    const updated = updateSyncedExtensionSettings((next) => {
      if (typeof body.geminiApiKey === "string") {
        next.geminiApiKey = body.geminiApiKey;
      }
      if (typeof body.modelPreference === "string") {
        next.modelPreference = body.modelPreference.slice(0, 160);
      }
      if (typeof body.allowPreviewModels === "boolean") {
        next.allowPreviewModels = body.allowPreviewModels;
      }
      if (validatedGlossary !== undefined) {
        next.glossary = validatedGlossary;
      }
      if (body.textStyle && typeof body.textStyle === "object" && !Array.isArray(body.textStyle)) {
        const rawStyle = body.textStyle as Record<string, unknown>;
        const nextStyle = { ...next.textStyle };
        if (typeof rawStyle.fontFamily === "string") {
          const trimmed = rawStyle.fontFamily.trim();
          if (trimmed.length > 0 && trimmed.length <= 160) {
            nextStyle.fontFamily = trimmed;
          }
        }
        if (
          typeof rawStyle.fontSizeMultiplier === "number" &&
          Number.isFinite(rawStyle.fontSizeMultiplier) &&
          rawStyle.fontSizeMultiplier > 0 &&
          rawStyle.fontSizeMultiplier <= 5
        ) {
          nextStyle.fontSizeMultiplier = rawStyle.fontSizeMultiplier;
        }
        if (typeof rawStyle.textColor === "string") {
          const trimmed = rawStyle.textColor.trim();
          if (trimmed.length > 0 && trimmed.length <= 64) {
            nextStyle.textColor = trimmed;
          }
        }
        if (typeof rawStyle.textOutline === "string") {
          const trimmed = rawStyle.textOutline.trim();
          if (trimmed.length > 0 && trimmed.length <= 64) {
            nextStyle.textOutline = trimmed;
          }
        }
        next.textStyle = nextStyle;
      }
      if (validatedOcrServiceUrl) {
        next.ocrServiceUrl = validatedOcrServiceUrl;
      }
      if (typeof body.targetLang === "string") {
        next.targetLang = body.targetLang;
      }
      if (typeof body.sourceLang === "string") {
        next.sourceLang = body.sourceLang;
      }
      if (["inpainting", "stroke", "solid"].includes(String(body.cleanMode))) {
        next.cleanMode = body.cleanMode as ExtensionSettingsPayload["cleanMode"];
      }
      return next;
    });

    const safeSettings = {
      ...updated,
      geminiApiKey: "", // Never echo secret keys back!
      hasServerKey: Boolean(process.env.GEMINI_API_KEY),
    };

    return NextResponse.json(
      { success: true, settings: safeSettings },
      { headers: corsHeaders }
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to update extension settings" },
      { status: 500, headers: corsHeaders },
    );
  }
}
