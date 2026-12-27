import { NextRequest, NextResponse } from "next/server";
import {
  buildExtensionCorsHeaders,
  isExtensionOriginAllowed,
} from "@/lib/server/extensionOrigin";
import { geminiCatalogManager } from "@/lib/server/geminiCatalog";
import { readJsonBodyWithLimit } from "@/lib/server/jsonBodyLimit";
import { extractPairingToken, verifyPairingToken } from "@/lib/server/pairing";
import type { FlexibleGlossaryEntry } from "@/lib/translation/glossary";

export const MAX_EXTENSION_SETTINGS_BODY_BYTES = 256 * 1024;

export interface ExtensionSettingsPayload {
  geminiApiKey: string;
  modelPreference: string;
  modelHierarchy: string[];
  allowPreviewModels: boolean;
  modelCatalog?: {
    source: string;
    stale: boolean;
    models: Array<{
      id: string;
      displayName: string;
      releaseChannel: "stable" | "preview" | "experimental";
      availabilityCount: number;
      totalKeys: number;
    }>;
  };
  glossary: FlexibleGlossaryEntry[];
  textStyle: {
    fontFamily: string;
    fontSizeMultiplier: number;
    textColor: string;
    textOutline: string;
  };
  ocrServiceUrl: string;
  targetLang: string;
  sourceLang: string;
  cleanMode: "inpainting" | "stroke" | "solid";
}

const defaultSettings: ExtensionSettingsPayload = {
  geminiApiKey: "", // Never use server key as default!
  modelPreference: "auto",
  // Compatibility field for older extension builds. The dynamic catalog/router is authoritative.
  modelHierarchy: [],
  allowPreviewModels: false,
  glossary: [],
  textStyle: {
    fontFamily: "Itim, sans-serif",
    fontSizeMultiplier: 1.0,
    textColor: "#000000",
    textOutline: "#FFFFFF",
  },
  ocrServiceUrl:
    process.env.SUPERK_CLEANER_URL ||
    process.env.OCR_SERVICE_URL ||
    "http://127.0.0.1:8765",
  targetLang: "Thai",
  sourceLang: "auto",
  cleanMode: "inpainting",
};

let currentSettings: ExtensionSettingsPayload = { ...defaultSettings };

export function _resetSettingsForTest() {
  currentSettings = {
    ...defaultSettings,
    geminiApiKey: "",
  };
}

export function getSyncedExtensionSettings(): Readonly<ExtensionSettingsPayload> {
  return currentSettings;
}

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

    if (typeof body.geminiApiKey === "string") {
      currentSettings.geminiApiKey = body.geminiApiKey;
    }
    if (typeof body.modelPreference === "string") {
      currentSettings.modelPreference = body.modelPreference;
    }
    if (typeof body.allowPreviewModels === "boolean") {
      currentSettings.allowPreviewModels = body.allowPreviewModels;
    }
    if (Array.isArray(body.glossary)) {
      currentSettings.glossary = body.glossary;
    }
    if (body.textStyle && typeof body.textStyle === "object" && !Array.isArray(body.textStyle)) {
      const rawStyle = body.textStyle as Record<string, unknown>;
      const nextStyle = { ...currentSettings.textStyle };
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
      currentSettings.textStyle = nextStyle;
    }
    if (typeof body.ocrServiceUrl === "string") {
      const trimmedUrl = body.ocrServiceUrl.trim();
      if (trimmedUrl.length > 0) {
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(trimmedUrl);
        } catch {
          return NextResponse.json(
            { error: "Invalid ocrServiceUrl" },
            { status: 400, headers: { ...corsHeaders, "cache-control": "no-store" } },
          );
        }
        if (
          (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") ||
          parsedUrl.username ||
          parsedUrl.password ||
          parsedUrl.search ||
          parsedUrl.hash
        ) {
          return NextResponse.json(
            { error: "Invalid ocrServiceUrl" },
            { status: 400, headers: { ...corsHeaders, "cache-control": "no-store" } },
          );
        }
        currentSettings.ocrServiceUrl = `${parsedUrl.origin}${parsedUrl.pathname.replace(/\/+$/, "")}`;
      }
    }
    if (typeof body.targetLang === "string") {
      currentSettings.targetLang = body.targetLang;
    }
    if (typeof body.sourceLang === "string") {
      currentSettings.sourceLang = body.sourceLang;
    }
    if (["inpainting", "stroke", "solid"].includes(String(body.cleanMode))) {
      currentSettings.cleanMode = body.cleanMode as ExtensionSettingsPayload["cleanMode"];
    }

    const safeSettings = {
      ...currentSettings,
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
