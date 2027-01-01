"use client";

import { useState, type ReactElement } from "react";
import { Download, Lock, Plus, Search, Trash2, Upload, Users } from "lucide-react";
import {
  type PronounRelation,
  COMMON_PRONOUN_PRESETS,
  mergePronounRelations,
} from "@/lib/translation/pronounMatrix";

export interface SettingsPronounMatrixSectionProps {
  pronounMatrix: PronounRelation[];
  onPronounMatrixChange?: (matrix: PronounRelation[]) => void;
}

export function SettingsPronounMatrixSection({
  pronounMatrix,
  onPronounMatrixChange,
}: SettingsPronounMatrixSectionProps): ReactElement {
  const [pronounSpeaker, setPronounSpeaker] = useState("");
  const [pronounListener, setPronounListener] = useState("");
  const [pronounFirstPerson, setPronounFirstPerson] = useState("");
  const [pronounSecondPerson, setPronounSecondPerson] = useState("");
  const [pronounNote, setPronounNote] = useState("");
  const [pronounFilter, setPronounFilter] = useState("");

  const handleAddPronounRelation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pronounSpeaker.trim() || !pronounListener.trim()) return;
    if (!pronounFirstPerson.trim() && !pronounSecondPerson.trim()) return;

    const newRelation: PronounRelation = {
      speaker: pronounSpeaker.trim(),
      listener: pronounListener.trim(),
      firstPerson: pronounFirstPerson.trim(),
      secondPerson: pronounSecondPerson.trim(),
      note: pronounNote.trim() || undefined,
    };

    const { merged } = mergePronounRelations(pronounMatrix, [newRelation]);
    onPronounMatrixChange?.(merged);
    setPronounSpeaker("");
    setPronounListener("");
    setPronounFirstPerson("");
    setPronounSecondPerson("");
    setPronounNote("");
  };

  const handleRemovePronounRelation = (index: number) => {
    const updated = pronounMatrix.filter((_, i) => i !== index);
    onPronounMatrixChange?.(updated);
  };

  const handleApplyPronounPreset = (preset: (typeof COMMON_PRONOUN_PRESETS)[number]) => {
    setPronounFirstPerson(preset.firstPerson);
    setPronounSecondPerson(preset.secondPerson);
    if (!pronounNote.trim()) {
      setPronounNote(preset.note);
    }
  };

  return (
    <div className="rounded-xl border border-border/70 bg-background/45 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Users className="h-4 w-4 text-primary" />
          <span>ตารางความสัมพันธ์สรรพนาม (Pronoun & Relationship Matrix)</span>
        </span>
        <span className="rounded-full bg-primary/10 border border-primary/30 px-2 py-0.5 text-[10px] font-medium text-primary-text">
          {pronounMatrix.length} คู่
        </span>
      </div>

      {/* Lock Indicator Banner */}
      <div className="mb-2.5 flex items-start gap-2 rounded-lg border border-purple-500/30 bg-purple-500/10 p-2 text-xs text-purple-300">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-purple-300" aria-hidden="true" />
        <div className="flex-1 text-[11px] leading-relaxed text-purple-200">
          <strong className="text-purple-100 font-semibold">ล็อกสรรพนามใน AI Prompt:</strong> กำหนดสรรพนามที่ตัวละครใช้เรียกตัวเองและเรียกอีกฝ่าย เพื่อความคงเส้นคงวาของบทสนทนาตลอดทั้งเรื่อง
        </div>
      </div>

      {/* Quick Presets */}
      <div className="mb-2.5">
        <div className="text-[10px] text-muted mb-1 font-medium">แม่แบบสรรพนามยอดนิยม (คลิกเพื่อใส่ค่า):</div>
        <div className="flex flex-wrap gap-1">
          {COMMON_PRONOUN_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => handleApplyPronounPreset(preset)}
              className="inline-flex min-h-6 items-center rounded border border-surface-hover bg-surface/80 hover:bg-surface-hover/80 px-2 py-1 text-[10px] text-muted hover:text-primary-text transition-colors cursor-pointer"
              title={preset.description}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filter Search Box when many entries */}
      {pronounMatrix.length > 3 && (
        <div className="relative mb-2">
          <Search className="absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={pronounFilter}
            onChange={(e) => setPronounFilter(e.target.value)}
            placeholder="ค้นหาตามชื่อตัวละครหรือสรรพนาม..."
            className="w-full rounded border border-surface-hover bg-background/60 py-1 pl-7 pr-2 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
      )}

      {/* Relations List */}
      {pronounMatrix.length > 0 && (
        <div className="mb-2.5 max-h-40 space-y-1 overflow-y-auto rounded-md border border-surface-hover bg-background/50 p-1.5 text-xs">
          {pronounMatrix
            .map((entry, originalIndex) => ({ entry, originalIndex }))
            .filter(({ entry }) => {
              if (!pronounFilter.trim()) return true;
              const query = pronounFilter.trim().toLowerCase();
              return (
                entry.speaker.toLowerCase().includes(query) ||
                entry.listener.toLowerCase().includes(query) ||
                entry.firstPerson.toLowerCase().includes(query) ||
                entry.secondPerson.toLowerCase().includes(query) ||
                (entry.note && entry.note.toLowerCase().includes(query))
              );
            })
            .map(({ entry, originalIndex }) => (
              <div
                key={`${entry.speaker}-${entry.listener}-${originalIndex}`}
                className="flex items-center justify-between rounded bg-surface px-2.5 py-1.5 text-foreground hover:bg-surface-hover/70 transition-colors"
              >
                <div className="min-w-0 flex-1 truncate pr-2 text-[11px]">
                  <span className="font-semibold text-primary-text">{entry.speaker}</span>
                  <span className="mx-1 text-muted">พูดกับ</span>
                  <span className="font-semibold text-primary-text">{entry.listener}</span>
                  <span className="mx-1.5 text-muted/60">|</span>
                  <span className="text-muted">แทนตัว:</span>
                  <span className="ml-1 font-medium text-foreground">&quot;{entry.firstPerson}&quot;</span>
                  <span className="mx-1 text-muted">/</span>
                  <span className="text-muted">เรียก:</span>
                  <span className="ml-1 font-medium text-foreground">&quot;{entry.secondPerson}&quot;</span>
                  {entry.note && (
                    <span className="ml-1.5 text-[10px] text-muted italic">({entry.note})</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleRemovePronounRelation(originalIndex)}
                  className="ml-1 inline-flex min-h-6 min-w-6 items-center justify-center text-muted hover:text-red-400 p-0.5 rounded transition-colors cursor-pointer"
                  title="ลบความสัมพันธ์"
                  aria-label={`ลบความสัมพันธ์ ${entry.speaker} ถึง ${entry.listener}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
        </div>
      )}

      {/* Input Form */}
      <form onSubmit={handleAddPronounRelation} className="space-y-1.5" aria-label="เพิ่มความสัมพันธ์สรรพนาม">
        <div className="grid grid-cols-2 gap-1.5">
          <input
            id="settings-pronoun-speaker"
            aria-label="ผู้พูด เช่น นารูโตะ"
            type="text"
            value={pronounSpeaker}
            onChange={(e) => setPronounSpeaker(e.target.value)}
            placeholder="ผู้พูด (เช่น นารูโตะ)"
            className="rounded border border-surface-hover bg-background/60 px-2 py-1 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <input
            id="settings-pronoun-listener"
            aria-label="ผู้ฟัง เช่น ซาสึเกะ"
            type="text"
            value={pronounListener}
            onChange={(e) => setPronounListener(e.target.value)}
            placeholder="ผู้ฟัง (เช่น ซาสึเกะ)"
            className="rounded border border-surface-hover bg-background/60 px-2 py-1 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <input
            id="settings-pronoun-first"
            aria-label="สรรพนามแทนตัว เช่น ฉัน, ข้า"
            type="text"
            value={pronounFirstPerson}
            onChange={(e) => setPronounFirstPerson(e.target.value)}
            placeholder="แทนตัวเอง (เช่น ฉัน, ข้า, เรา)"
            className="rounded border border-surface-hover bg-background/60 px-2 py-1 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <input
            id="settings-pronoun-second"
            aria-label="สรรพนามเรียกอีกฝ่าย เช่น นาย, แก, เจ้า"
            type="text"
            value={pronounSecondPerson}
            onChange={(e) => setPronounSecondPerson(e.target.value)}
            placeholder="เรียกอีกฝ่าย (เช่น นาย, แก, เจ้า)"
            className="rounded border border-surface-hover bg-background/60 px-2 py-1 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        <div className="flex gap-1.5">
          <input
            id="settings-pronoun-note"
            aria-label="โทนหรือหมายเหตุ เช่น เพื่อนสนิทกึ่งคู่แข่ง"
            type="text"
            value={pronounNote}
            onChange={(e) => setPronounNote(e.target.value)}
            placeholder="โทน / หมายเหตุ (เช่น เพื่อนสนิทกึ่งคู่แข่ง, สุภาพมาก)"
            className="flex-1 rounded border border-surface-hover bg-background/60 px-2 py-1 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <button
            type="submit"
            aria-label="เพิ่มความสัมพันธ์ลงในตาราง"
            disabled={!pronounSpeaker.trim() || !pronounListener.trim() || (!pronounFirstPerson.trim() && !pronounSecondPerson.trim())}
            className="flex items-center gap-1 rounded bg-primary px-3 py-1 text-xs font-semibold text-primary-content hover:bg-primary-hover disabled:opacity-40 transition-colors cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            เพิ่ม
          </button>
        </div>
      </form>

      {/* Export & Import Buttons */}
      <div className="mt-2.5 flex gap-1.5">
        <button
          type="button"
          aria-label="ส่งออกตารางสรรพนาม (.json)"
          disabled={pronounMatrix.length === 0}
          onClick={() => {
            const blob = new Blob([JSON.stringify(pronounMatrix, null, 2)], {
              type: "application/json;charset=utf-8",
            });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `superk-pronoun-matrix-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
          }}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-surface-hover bg-surface px-2 py-1.5 text-[11px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-40 transition-colors cursor-pointer"
        >
          <Upload className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>ส่งออก (.json)</span>
        </button>
        <label className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-surface-hover bg-surface px-2 py-1.5 text-center text-[11px] font-medium text-foreground hover:bg-surface-hover transition-colors cursor-pointer">
          <Download className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>นำเข้า (.json)</span>
          <input
            type="file"
            aria-label="นำเข้าตารางสรรพนาม (.json)"
            accept="application/json,.json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                const raw = await file.text();
                const parsed = JSON.parse(raw);
                if (!Array.isArray(parsed)) throw new Error("Invalid format");
                const { mergePronounRelations } = await import("@/lib/translation/pronounMatrix");
                const { merged, addedCount, updatedCount } = mergePronounRelations(pronounMatrix, parsed);
                onPronounMatrixChange?.(merged);
                const toast = (await import("react-hot-toast")).default;
                if (addedCount > 0 || updatedCount > 0) {
                  toast.success(`นำเข้าตารางสรรพนามสำเร็จ (เพิ่มใหม่ ${addedCount} คู่, ปรับปรุง ${updatedCount} คู่)`);
                } else {
                  toast("ความสัมพันธ์ทั้งหมดมีอยู่ในตารางแล้ว");
                }
              } catch {
                const toast = (await import("react-hot-toast")).default;
                toast.error("รูปแบบไฟล์ตารางสรรพนามไม่ถูกต้อง");
              } finally {
                e.target.value = "";
              }
            }}
          />
        </label>
      </div>
    </div>

  );
}
