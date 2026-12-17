import { NextResponse } from "next/server";

import {
  GeminiRequestError,
  requestGemini,
  requestOpenAICompatible,
} from "@/lib/server/geminiRequest";
import { requireLocalRequest } from "@/lib/server/localRequest";
import {
  localErrorBodyFrom,
  localErrorStatus,
  localFailedBody,
  localNotConfiguredBody,
} from "@/lib/server/localEngine";
import { FIXED_IMAGE_MODELS } from "@/lib/translation/imageModelChoices";
import { parseModelPreference } from "@/lib/translation/modelPreference";
import { clampStorySummary } from "@/lib/storyContextStore";
import { getSyncedExtensionSettings } from "@/src/app/api/extension/settings/handler";

interface GeminiResponseData {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
}

const AUTO_SUMMARY_TARGET_MAX_CHARS = 500;
const MAX_INPUT_LINES = 80;
const MAX_INPUT_CHARS = 6000;

function parseKeyList(raw: string | undefined): string[] {
  return typeof raw === "string"
    ? raw.split(/[\s,;]+/).map((key) => key.trim()).filter(Boolean)
    : [];
}

function buildSummaryPrompt(
  lines: string[],
  existingSummary: string,
  targetLang: string,
): string {
  const trimmedLines: string[] = [];
  let chars = 0;
  for (const raw of lines.slice(-MAX_INPUT_LINES)) {
    const line = raw.trim();
    if (!line) continue;
    if (chars + line.length + 1 > MAX_INPUT_CHARS) break;
    trimmedLines.push(`- ${line}`);
    chars += line.length + 3;
  }

  const existingSection = existingSummary.trim()
    ? `\nExisting summary to update:\n${existingSummary.trim()}\n`
    : "";

  return [
    `You are a manga translation assistant. Write a concise story summary in ${targetLang || "Thai"} from the translated dialogue below.`,
    `- Maximum ${AUTO_SUMMARY_TARGET_MAX_CHARS} characters. Plain text only (no markdown, no bullet list, no headings, no quotes).`,
    `- Focus strictly on character names, relationships/pronouns, current scene, and ongoing plot conflict so future pages stay consistent.`,
    existingSection,
    "Translated dialogue (chronological):",
    trimmedLines.join("\n"),
  ]
    .filter(Boolean)
    .join("\n");
}

function cleanSummaryText(raw: string): string {
  const normalized = raw
    .replace(/^```[\s\S]*?\n|```$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clampStorySummary(normalized);
}

export async function POST(req: Request) {
  try {
    const denial = requireLocalRequest(req);
    if (denial) return denial;

    const body = (await req.json()) as {
      lines?: unknown;
      existingSummary?: unknown;
      targetLang?: unknown;
      apiKey?: unknown;
      modelPreference?: unknown;
    };

    const lines = Array.isArray(body.lines)
      ? body.lines.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];

    if (lines.length === 0) {
      return NextResponse.json(
        { error: "ยังไม่มีบทสนทนาที่แปลไว้สำหรับสรุปเรื่องย่อ" },
        { status: 400 },
      );
    }

    const existingSummary = typeof body.existingSummary === "string" ? body.existingSummary : "";
    const targetLang = typeof body.targetLang === "string" && body.targetLang.trim() ? body.targetLang.trim() : "Thai";
    const promptText = buildSummaryPrompt(lines, existingSummary, targetLang);

    const parsedPreference = parseModelPreference(body.modelPreference ?? "auto");
    if (!parsedPreference) {
      return NextResponse.json({ error: "Invalid model preference" }, { status: 400 });
    }

    if (parsedPreference.engine === "local") {
      if (!parsedPreference.baseUrl || !parsedPreference.model) {
        return NextResponse.json(localNotConfiguredBody(), { status: 400 });
      }
      try {
        const localApiKey =
          parsedPreference.apiKey || (typeof body.apiKey === "string" ? body.apiKey.trim() : "");
        const result = await requestOpenAICompatible<{
          choices?: Array<{ message?: { content?: string } }>;
        }>({
          baseUrl: parsedPreference.baseUrl,
          model: parsedPreference.model,
          apiKey: localApiKey || "local",
          payload: {
            model: parsedPreference.model,
            messages: [{ role: "user", content: promptText }],
            temperature: 0.3,
            max_tokens: 320,
          },
          attemptTimeoutMs: 25_000,
          totalBudgetMs: 45_000,
          signal: req.signal,
        });
        const rawText = result.data.choices?.[0]?.message?.content ?? "";
        const summary = cleanSummaryText(rawText);
        if (!summary) {
          return NextResponse.json({ error: "โมเดลไม่ได้ส่งข้อความสรุปกลับมา" }, { status: 502 });
        }
        return NextResponse.json({ summary });
      } catch (err) {
        if (err instanceof GeminiRequestError) {
          return NextResponse.json(localErrorBodyFrom(err), { status: localErrorStatus(err) });
        }
        return NextResponse.json(
          localFailedBody(err instanceof Error ? err.message : "Local summarize failed"),
          { status: 502 },
        );
      }
    }

    const syncedSettings = getSyncedExtensionSettings();
    const userApiKeyRaw =
      typeof body.apiKey === "string" && body.apiKey.trim()
        ? body.apiKey
        : syncedSettings.geminiApiKey;
    const apiKeys = Array.from(
      new Set([...parseKeyList(userApiKeyRaw), ...parseKeyList(process.env.GEMINI_API_KEY)]),
    );
    if (apiKeys.length === 0) {
      return NextResponse.json(
        { error: "กรุณาใส่ Gemini API Key ก่อนใช้งานสรุปเรื่องย่ออัตโนมัติ" },
        { status: 400 },
      );
    }

    const modelPreference = parsedPreference.engine === "gemini" ? parsedPreference.model : "auto";
    const models = modelPreference !== "auto" ? [modelPreference] : [...FIXED_IMAGE_MODELS];

    try {
      const result = await requestGemini<GeminiResponseData>({
        apiKeys,
        models,
        payload: {
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 320,
          },
          safetySettings: [
            { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
          ],
        },
        initialKeyIndex: 0,
        attemptTimeoutMs: 15_000,
        totalBudgetMs: 45_000,
        signal: req.signal,
      });

      const rawText =
        result.data.candidates?.[0]?.content?.parts
          ?.map((part) => part.text ?? "")
          .join("") ?? "";
      const summary = cleanSummaryText(rawText);
      if (!summary) {
        return NextResponse.json({ error: "Gemini ไม่ได้ส่งข้อความสรุปกลับมา" }, { status: 502 });
      }
      return NextResponse.json({ summary });
    } catch (error) {
      if (error instanceof GeminiRequestError) {
        const safeMessage = [...apiKeys]
          .sort((a, b) => b.length - a.length)
          .reduce((msg, key) => msg.replaceAll(key, "[REDACTED]"), error.message);
        return NextResponse.json(
          { error: safeMessage, code: error.code, retryable: error.retryable },
          { status: error.status },
        );
      }
      throw error;
    }
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Auto-summarize failed" },
      { status: 500 },
    );
  }
}
