import { describe, expect, it } from "vitest";
import {
  balanceWrappedLines,
  gluePunctuationTokens,
  mergeProtectedTerms,
  stripManualLineBreaks,
} from "@/lib/overlay/smartLineBalance";
import { wrapTextForBubble } from "@/lib/overlay/bubbleTextFit";

describe("smartLineBalance v3 (Geometry-preserving multi-language DP line wrapping)", () => {
  it("glues Thai repetition mark (ๆ) both attached and Royal-Society spaced, plus punctuation", () => {
    expect(gluePunctuationTokens(["จริง", "ๆ", "นะ", "!?"])).toEqual(["จริงๆ", "นะ!?"]);
    expect(gluePunctuationTokens(["จริง", " ", "ๆ", " ", "นะ"])).toEqual(["จริง ๆ", " ", "นะ"]);
    expect(gluePunctuationTokens(["“", "สวัสดี", "”"])).toEqual(["“สวัสดี”"]);
  });

  it("applies Japanese JLReq kinsoku shori and Chinese CLReq prohibition rules", () => {
    expect(gluePunctuationTokens(["「", "大丈夫", "だ", "よ", "」", "。"])).toEqual(["「大丈夫", "だ", "よ」。"]);
    expect(gluePunctuationTokens(["あ", "っ", "ー", "！"])).toEqual(["あっー！"]);
    expect(gluePunctuationTokens(["（", "你好", "）", "，", "世界", "！"])).toEqual(["（你好），", "世界！"]);
  });

  it("glues Spanish inverted marks and avoids stranding Thai/English function words at line-end", () => {
    expect(gluePunctuationTokens(["¡", "Hola", "!"])).toEqual(["¡Hola!"]);

    const thaiWords = ["ฉัน", "ก็", "อยาก", "ไป", "ไม่", "ยอม", "แพ้", "หรอก"];
    const measure = (s: string) => s.length * 10;
    const thaiRes = balanceWrappedLines(thaiWords, 2, () => 180, measure, false, "th");
    expect(thaiRes).not.toBeNull();
    expect(thaiRes!.lines).toHaveLength(2);
    expect(thaiRes!.lines[0].endsWith("ไม่")).toBe(false);

    const enWords = ["We", " ", "went", " ", "to", " ", "the", " ", "old", " ", "castle"];
    const enRes = balanceWrappedLines(enWords, 2, () => 160, measure, false, "en");
    expect(enRes).not.toBeNull();
    expect(enRes!.lines).toHaveLength(2);
    expect(enRes!.lines[0].endsWith(" the")).toBe(false);
  });

  it("returns null on oversized single words so wrapTextForBubble falls back cleanly to greedy", () => {
    const measure = (s: string) => s.length * 10;
    expect(balanceWrappedLines(["อาจารย์", "ครับ"], 2, () => 15, measure, true, "th")).toBeNull();
    const lines = wrapTextForBubble("อาจารย์ครับ", 15, 200, 16, "sans-serif", true);
    expect(lines).toEqual(["อาจารย์", "ครับ"]);
  });

  it("protects multi-segment glossary terms from splitting across lines", () => {
    const merged = mergeProtectedTerms(["ฉัน", "ชื่อ", "โองุริ", "แคป", "นะ"], ["โองุริแคป"]);
    expect(merged).toEqual(["ฉัน", "ชื่อ", "โองุริแคป", "นะ"]);
  });

  it("stripManualLineBreaks handles Thai/CJK without extra spaces and preserves Latin/Korean spaces", () => {
    expect(stripManualLineBreaks("สวัสดี\nชาวโลก")).toBe("สวัสดีชาวโลก");
    expect(stripManualLineBreaks("こんにちは\n世界")).toBe("こんにちは世界");
    expect(stripManualLineBreaks("Hello\nWorld")).toBe("Hello World");
    expect(stripManualLineBreaks("안녕\n하세요")).toBe("안녕 하세요");
  });
});
