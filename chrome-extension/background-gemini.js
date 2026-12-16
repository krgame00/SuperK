(() => {
if (globalThis.SuperKGeminiDirect) return;

// Helper: Call Gemini API directly with model rotation & retries (offline fallback)
async function translateImageWithGemini(base64Data, settings, mimeType) {
  const apiKeyRaw = String(settings.apiKey || '').trim();
  if (!apiKeyRaw) {
    throw new Error("กรุณาใส่ Gemini API Key ในเมนู Extension ก่อนใช้งานครับ!");
  }

  const glossaryList = Array.isArray(settings.glossary)
    ? settings.glossary
        .map(g => ({ src: g?.source || g?.src || '', dst: g?.target || g?.dst || '' }))
        .filter(g => g.src && g.dst)
    : [];
  const glossaryBlock = glossaryList.length > 0
    ? `\nGLOSSARY (Use these exact translations for names/terms):\n${glossaryList.map(g => `- "${g.src}" -> "${g.dst}"`).join('\n')}\n`
    : '';
  const prompt = `You are an expert manga and webtoon translator. Detect all speech bubbles, text boxes, captions, and floating text in this image. Translate to ${settings.targetLang || 'Thai'}.
CRITICAL SCRIPT RULE: Every translated string "t" MUST be written strictly in ${settings.targetLang || 'Thai'} script only (never leave source Japanese/Korean/Chinese/Latin characters mixed into the translation).${glossaryBlock}
CRITICAL RULES FOR BOUNDING BOXES:
1. For multiline paragraphs, captions, or full text overlays, merge all lines into ONE SINGLE bounding box covering the entire text block [ymin, xmin, ymax, xmax]. Do NOT split multiline paragraphs into separate single-line boxes!
2. Ensure the bounding box bounds the entire text block from the topmost line of text to the bottommost line of text within the bubble (do NOT box only the middle line).

Output ONLY valid JSON matching this schema:
{
  "bubbles": [
    {
      "original_text": "full text in image",
      "t": "translated text in ${settings.targetLang || 'Thai'}",
      "box": [ymin, xmin, ymax, xmax]
    }
  ]
}
Notes:
- box coordinates MUST be integers 0-1000 representing [ymin, xmin, ymax, xmax] of the EXACT text area.
- ymin, xmin = top-left corner (0-1000), ymax, xmax = bottom-right corner (0-1000).
- Transcribe original_text first to ensure precise bounding box position.
- Do NOT wrap in markdown, commentary, or explanation. JSON only.`;

  const routes = await SuperKServer.discoverGeminiRoutes(apiKeyRaw, {
    modelPreference: settings.modelPreference || "auto",
    allowPreview: settings.allowPreviewModels === true,
  });

  const totalBudgetMs = 60000;
  const startTime = Date.now();
  let lastError = "";

  for (const route of routes) {
    const elapsed = Date.now() - startTime;
    const remaining = totalBudgetMs - elapsed;
    if (remaining <= 0) {
      lastError = "หมดเวลางบประมาณการแปล (Total Timeout Exhausted)";
      break;
    }
    const attemptTimeout = Math.min(25000, remaining);
    const model = route.model;

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const payload = {
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: mimeType,
                  data: base64Data
                }
              }
            ]
          }
        ],
        safetySettings: [
          { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
          { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
          { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
          { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" }
        ],
        generationConfig: {
          response_mime_type: "application/json"
        }
      };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": route.apiKey
        },
        signal: AbortSignal.timeout(attemptTimeout),
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const errText = await res.text();
        if (res.status === 429) {
          console.warn(`Model ${model} hit 429 Quota Exceeded. Trying fallback model...`);
          lastError = "API Quota Exceeded";
          continue;
        }
        if (res.status === 404) {
          console.warn(`Model ${model} returned 404 Not Found. Trying fallback model...`);
          lastError = `Model ${model} Not Found`;
          continue;
        }
        if (res.status >= 500 && res.status < 600) {
          console.warn(`Model ${model} hit server error ${res.status}. Trying fallback model...`);
          lastError = `Server Error HTTP ${res.status}`;
          continue;
        }
        if (res.status === 400 && /safety/i.test(errText)) {
          throw new Error(`คำขอนี้ถูกระงับโดยตัวกรองความปลอดภัยของ Google (Safety Filter)`);
        }
        throw new Error(`HTTP ${res.status}: ${errText.slice(0, 150)}`);
      }

      const data = await res.json();
      const candidate = data.candidates?.[0];
      if (candidate?.finishReason === "SAFETY") {
        throw new Error(`คำขอนี้ถูกระงับโดยตัวกรองความปลอดภัยของ Google (Safety Filter)`);
      }
      const text = candidate?.content?.parts?.[0]?.text;
      if (!text) {
        if (data.promptFeedback?.blockReason) {
          throw new Error(`ภาพถูกบล็อกโดยตัวกรองความปลอดภัยของ Google (Safety Filter): ${data.promptFeedback.blockReason}`);
        }
        throw new Error("No output from Gemini API");
      }

      const cleanJson = text.replace(/```json/gi, "").replace(/```/g, "").trim();
      const parsed = SuperKServer.parseResult(cleanJson);

      if (!parsed || !Array.isArray(parsed.bubbles)) {
        throw new Error("Invalid response format from AI");
      }

      return parsed;
    } catch (e) {
      if (e.message?.includes("ตัวกรองความปลอดภัย") || e.message?.includes("Safety Filter")) {
        throw e;
      }
      console.warn(`Failed with model ${model}:`, e);
      lastError = e.message;
      if (Date.now() - startTime >= totalBudgetMs) {
        break;
      }
    }
  }

  throw new Error(`การแปลล้มเหลว: ${lastError}`);
}

globalThis.SuperKGeminiDirect = {
  translateImageWithGemini,
};
})();
