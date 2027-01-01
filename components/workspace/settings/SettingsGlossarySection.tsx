"use client";

import { useState, type ReactElement } from "react";
import { BookText, Download, Plus, Sparkles, Trash2, Upload } from "lucide-react";
import type { GlossaryEntry } from "@/lib/translation/glossary";

export interface SettingsGlossarySectionProps {
  glossary: GlossaryEntry[];
  onGlossaryChange?: (glossary: GlossaryEntry[]) => void;
  autoLearnGlossary: boolean;
  onAutoLearnGlossaryChange?: (enabled: boolean) => void;
  onAutoExtractGlossary?: () => void;
}

export function SettingsGlossarySection({
  glossary,
  onGlossaryChange,
  autoLearnGlossary,
  onAutoLearnGlossaryChange,
  onAutoExtractGlossary,
}: SettingsGlossarySectionProps): ReactElement {
  const [newSource, setNewSource] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [newNote, setNewNote] = useState("");

  const handleAddGlossary = (e: React.FormEvent) => {
    e.preventDefault();
    const src = newSource.trim();
    const tgt = newTarget.trim();
    if (!src || !tgt) return;
    const note = newNote.trim() || undefined;
    const nextEntry: GlossaryEntry = { source: src, target: tgt, ...(note ? { note } : {}) };
    const existingIdx = glossary.findIndex(
      (item) => item.source.trim().toLowerCase() === src.toLowerCase(),
    );
    const updated =
      existingIdx >= 0
        ? glossary.map((item, idx) => (idx === existingIdx ? { ...item, ...nextEntry } : item))
        : [...glossary, nextEntry];
    onGlossaryChange?.(updated);
    setNewSource("");
    setNewTarget("");
    setNewNote("");
  };

  const handleRemoveGlossary = (index: number) => {
    const updated = glossary.filter((_, i) => i !== index);
    onGlossaryChange?.(updated);
  };

  return (
    <div className="rounded-xl border border-border/70 bg-background/45 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
          <BookText className="h-3.5 w-3.5 text-primary" />
          <span>Glossary & ล็อกชื่อตัวละคร</span>
        </span>
        <span className="text-[10px] text-muted">
          {glossary.length} คำ
        </span>
      </div>
      <p className="mb-2 text-[11px] text-muted">
        ระบบจะส่งชื่อและคำแปลเหล่านี้ล็อกใน Gemini Prompt เพื่อให้การแปลชื่อตัวละครถูกต้องตรงกันทั้งเรื่อง
      </p>

      {/* Quick-add manga archetypes */}
      <div className="mb-2.5 flex flex-wrap items-center gap-1">
        <span className="text-[10px] text-muted mr-0.5">คำเรียกพบบ่อย:</span>
        {[
          { source: "先生", target: "อาจารย์" },
          { source: "先輩", target: "รุ่นพี่" },
          { source: "後輩", target: "รุ่นน้อง" },
        ].map((archetype) => (
          <button
            key={archetype.source}
            type="button"
            onClick={() => {
              if (!glossary.some((g) => g.source === archetype.source)) {
                onGlossaryChange?.([...glossary, archetype]);
              }
            }}
            className="inline-flex min-h-6 items-center rounded bg-surface px-2 py-1 text-[10px] text-foreground border border-surface-hover hover:border-primary/40 hover:text-primary-text transition-colors cursor-pointer"
          >
            +{archetype.source} ({archetype.target})
          </button>
        ))}
      </div>

      {/* Auto-learn Character Names toggle */}
      <div className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-surface/70 border border-surface-hover mb-2.5">
        <div>
          <div className="text-xs font-medium text-foreground">
            Auto-learn Character Names
          </div>
          <div className="text-[10px] text-muted">
            เรียนรู้และบันทึกชื่อตัวละครเข้า Glossary อัตโนมัติขณะแปล
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoLearnGlossary}
          aria-label="เปิดปิดการบันทึกชื่อตัวละครอัตโนมัติ"
          onClick={() => onAutoLearnGlossaryChange?.(!autoLearnGlossary)}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            autoLearnGlossary ? "bg-primary" : "bg-muted/40"
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
              autoLearnGlossary ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
      </div>

      {glossary.length > 0 && (
        <div className="mb-2 max-h-28 space-y-1 overflow-y-auto rounded-md border border-surface-hover bg-background/50 p-1.5 text-xs">
          {glossary.map((entry, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between rounded bg-surface px-2 py-1 text-foreground"
            >
              <div className="truncate flex-1">
                <span className="font-medium text-primary-text">{entry.source}</span>
                <span className="mx-1 text-muted">➔</span>
                <span>{entry.target}</span>
                {entry.note && (
                  <span className="ml-1.5 text-[10px] text-muted-foreground/75 italic">
                    ({entry.note})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleRemoveGlossary(idx)}
                className="ml-1 inline-flex min-h-6 min-w-6 items-center justify-center rounded text-muted hover:text-red-400 cursor-pointer"
                title="ลบคำศัพท์"
                aria-label={`ลบคำศัพท์ ${entry.source}`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleAddGlossary} className="space-y-1.5" aria-label="เพิ่มคำศัพท์ใหม่">
        <div className="flex gap-1.5">
          <input
            id="settings-glossary-source"
            aria-label="คำต้นฉบับ เช่น Luffy"
            type="text"
            value={newSource}
            onChange={(e) => setNewSource(e.target.value)}
            placeholder="ชื่อต้นฉบับ (Luffy)"
            className="w-1/2 rounded border border-surface-hover bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <input
            id="settings-glossary-target"
            aria-label="คำแปลที่ต้องการ เช่น ลูฟี่"
            type="text"
            value={newTarget}
            onChange={(e) => setNewTarget(e.target.value)}
            placeholder="คำแปล (ลูฟี่)"
            className="w-1/2 rounded border border-surface-hover bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
        <div className="flex gap-1.5">
          <input
            id="settings-glossary-note"
            aria-label="คำอธิบายหรือความสัมพันธ์ เช่น เพื่อนร่วมทีม (ไม่บังคับ)"
            type="text"
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder="คำอธิบายหรือความสัมพันธ์ เช่น เพื่อนร่วมทีม (ไม่บังคับ)"
            className="flex-1 rounded border border-surface-hover bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <button
            type="submit"
            className="flex items-center justify-center rounded bg-primary px-3 py-1 text-primary-content hover:bg-primary-hover shrink-0"
            title="เพิ่มคำศัพท์"
            aria-label="เพิ่มคำศัพท์ลงใน Glossary"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>

      <div className="mt-2 flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-border/50">
        {onAutoExtractGlossary && (
          <button
            type="button"
            aria-label="สกัดคำศัพท์จากหน้าที่แปลแล้ว"
            onClick={onAutoExtractGlossary}
            className="inline-flex min-h-6 w-full items-center justify-center gap-1.5 rounded border border-primary/40 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary-text hover:bg-primary/20 transition-colors cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>สกัดชื่อเฉพาะ/คำศัพท์จากหน้าที่แปลแล้ว</span>
          </button>
        )}
        <button
          type="button"
          aria-label="ส่งออกคลังคำศัพท์ (.json)"
          disabled={glossary.length === 0}
          onClick={() => {
            const blob = new Blob([JSON.stringify(glossary, null, 2)], {
              type: "application/json;charset=utf-8",
            });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `superk-glossary-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
          }}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-surface-hover bg-surface px-2 py-1 text-[11px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-40 transition-colors cursor-pointer"
        >
          <Upload className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>ส่งออก (.json)</span>
        </button>
        <label className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-surface-hover bg-surface px-2 py-1 text-center text-[11px] font-medium text-foreground hover:bg-surface-hover transition-colors cursor-pointer">
          <Download className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>นำเข้า (.json)</span>
          <input
            type="file"
            aria-label="นำเข้าคลังคำศัพท์ (.json)"
            accept="application/json,.json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                const raw = await file.text();
                const parsed = JSON.parse(raw);
                if (!Array.isArray(parsed)) throw new Error("Invalid format");
                const { mergeGlossaryEntries } = await import("@/lib/translation/glossary");
                const { merged, addedCount, updatedCount } = mergeGlossaryEntries(glossary, parsed);
                onGlossaryChange?.(merged);
                const toast = (await import("react-hot-toast")).default;
                if (addedCount > 0 || updatedCount > 0) {
                  toast.success(`นำเข้าคลังคำศัพท์สำเร็จ (เพิ่มใหม่ ${addedCount} คำ, ปรับปรุง ${updatedCount} คำ)`);
                } else {
                  toast("คำศัพท์ทั้งหมดมีอยู่ในคลังแล้ว");
                }
              } catch {
                const toast = (await import("react-hot-toast")).default;
                toast.error("รูปแบบไฟล์คลังคำศัพท์ไม่ถูกต้อง");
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
