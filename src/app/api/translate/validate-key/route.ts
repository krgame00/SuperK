import { NextResponse } from "next/server";
import { getGeminiKeyLimit } from "@/lib/server/geminiCatalog";
import {
  GeminiRequestError,
  requestGemini,
} from "@/lib/server/geminiRequest";
import { readJsonBodyWithLimit } from "@/lib/server/jsonBodyLimit";
import { FIXED_IMAGE_MODELS } from "@/lib/translation/imageModelChoices";
import { requireLocalRequest } from "@/lib/server/localRequest";
import { checkAiRouteRateLimit } from "@/lib/server/aiRateLimit";

const MAX_VALIDATE_KEY_BODY_BYTES = 64 * 1024;

interface ValidationRequestBody {
  apiKey?: string;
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

  try {
    await requestGemini({
      apiKeys,
      models: [...new Set(["gemini-3.8-flash", ...FIXED_IMAGE_MODELS])],
      payload: {
        contents: [{ parts: [{ text: "Reply only with OK." }] }],
        generationConfig: { maxOutputTokens: 1, temperature: 0 },
      },
      attemptTimeoutMs: 10_000,
      totalBudgetMs: 12_000,
    });

    return NextResponse.json({
      valid: true,
      message: "API Key พร้อมใช้งาน",
    });
  } catch (error) {
    if (error instanceof GeminiRequestError && error.status === 429) {
      return NextResponse.json({
        valid: true,
        message: "API Key ถูกต้อง แต่โควต้ากำลังอยู่ในช่วงคูลดาวน์",
      });
    }

    const message =
      error instanceof GeminiRequestError && (error.status === 400 || error.status === 401 || error.status === 403)
        ? "API Key ใช้งานไม่ได้หรือไม่มีสิทธิ์เรียก Gemini API"
        : "ไม่สามารถตรวจสอบ API Key ได้ในขณะนี้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง";

    return NextResponse.json(
      { valid: false, message },
      { status: error instanceof GeminiRequestError ? error.status : 502 },
    );
  }
}
