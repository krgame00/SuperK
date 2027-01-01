import { NextResponse } from "next/server";
import {
  GeminiDiscoveryError,
  geminiCatalogManager,
  getGeminiKeyLimit,
} from "@/lib/server/geminiCatalog";
import { readJsonBodyWithLimit } from "@/lib/server/jsonBodyLimit";
import { requireLocalRequest } from "@/lib/server/localRequest";
import { checkAiRouteRateLimit } from "@/lib/server/aiRateLimit";

const MAX_VALIDATE_KEY_BODY_BYTES = 64 * 1024;
const VALIDATE_KEY_TIMEOUT_MS = 10_000;

interface ValidationRequestBody {
  apiKey?: string;
}

function httpStatusFromDiscoveryError(error: unknown): number {
  if (!(error instanceof GeminiDiscoveryError)) return 502;
  if (error.code === "UNAUTHORIZED") return 403;
  if (error.code === "NO_GENERATE_CONTENT_MODEL") return 403;
  const match = error.code.match(/^HTTP_(\d{3})$/);
  if (match) return Number(match[1]);
  return 502;
}

export async function POST(req: Request) {
  const denial = requireLocalRequest(req);
  if (denial) return denial;
  const rateLimited = checkAiRouteRateLimit(req, "validate-key");
  if (rateLimited) return rateLimited;
  const parsedBody = await readJsonBodyWithLimit(req, MAX_VALIDATE_KEY_BODY_BYTES);
  if (!parsedBody.ok) {
    return NextResponse.json(
      {
        valid: false,
        message: parsedBody.status === 413 ? "คำขอมีขนาดใหญ่เกินกำหนด" : "รูปแบบคำขอไม่ถูกต้อง",
      },
      { status: parsedBody.status },
    );
  }
  const body = (parsedBody.data && typeof parsedBody.data === "object"
    ? parsedBody.data
    : {}) as ValidationRequestBody;

  const rawApiKey = typeof body.apiKey === "string" ? body.apiKey : "";
  const apiKeys = Array.from(
    new Set(
      rawApiKey
        .split(/[\s,;]+/)
        .map((key) => key.trim())
        .filter(Boolean),
    ),
  );
  if (apiKeys.length === 0) {
    return NextResponse.json(
      { valid: false, message: "กรุณากรอก Gemini API Key" },
      { status: 400 },
    );
  }
  const maxKeys = getGeminiKeyLimit();
  if (apiKeys.length > maxKeys) {
    return NextResponse.json(
      { valid: false, message: `รองรับการตรวจสอบสูงสุด ${maxKeys} คีย์ต่อครั้ง` },
      { status: 400 },
    );
  }

  // Validate keys via free metadata listing (GET /v1beta/models) rather than billable generateContent (COST-F01).
  let sawQuota = false;
  let lastStatus = 502;

  for (const key of apiKeys) {
    try {
      await geminiCatalogManager.validateKey(key, AbortSignal.timeout(VALIDATE_KEY_TIMEOUT_MS));
      return NextResponse.json({
        valid: true,
        message: "API Key พร้อมใช้งาน",
      });
    } catch (error) {
      const status = httpStatusFromDiscoveryError(error);
      if (status === 429) {
        sawQuota = true;
        continue;
      }
      lastStatus = status;
    }
  }

  if (sawQuota) {
    return NextResponse.json({
      valid: true,
      message: "API Key ถูกต้อง แต่โควต้ากำลังอยู่ในช่วงคูลดาวน์",
    });
  }

  const message =
    lastStatus === 400 || lastStatus === 401 || lastStatus === 403
      ? "API Key ใช้งานไม่ได้หรือไม่มีสิทธิ์เรียก Gemini API"
      : "ไม่สามารถตรวจสอบ API Key ได้ในขณะนี้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง";

  return NextResponse.json(
    { valid: false, message },
    { status: lastStatus },
  );
}
