"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  RotateCcw,
  Server,
} from "lucide-react";
import {
  COLAB_OCR_NOTEBOOK_URL,
  REMOTE_CLEANER_CHANGE_EVENT,
  clearRemoteCleanerConfig,
  loadRemoteCleanerConfig,
  normalizeCleanerEndpointUrl,
  probeCleanerStatus,
  saveRemoteCleanerAutoFallback,
  saveRemoteCleanerConfig,
  type CleanerProbeResult,
  type RemoteCleanerConfig,
} from "@/lib/cleaning/cleanerEndpoint";

export interface SettingsRemoteCleanerCardProps {
  isOpen: boolean;
}

type ProbeState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "connected"; result: Extract<CleanerProbeResult, { ok: true }> }
  | { kind: "error"; message: string };

function validateUrlInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!normalizeCleanerEndpointUrl(trimmed)) {
    return "กรุณากรอก URL ที่ขึ้นต้นด้วย https:// (เช่น https://xxxx.trycloudflare.com) โดยไม่มี query หรือรหัสผ่านฝังใน URL";
  }
  return null;
}

function formatGpuSummary(result: Extract<CleanerProbeResult, { ok: true }>): string {
  const target = result.targetLabel === "remote" ? "Remote / Colab" : "เซิร์ฟเวอร์เริ่มต้น";
  const device = result.torchCuda
    ? "GPU (CUDA)"
    : result.gpuAvailable
      ? "GPU"
      : "CPU";
  const modelState = result.loaded ? "โมเดลพร้อมแล้ว" : "พร้อมโหลดเมื่อคลีน";
  return `เชื่อมต่อ ${target} สำเร็จ · ${device} · ${modelState} (${result.latencyMs} ms)`;
}

export function SettingsRemoteCleanerCard({
  isOpen,
}: SettingsRemoteCleanerCardProps): ReactElement {
  const headingId = useId();
  const urlInputId = useId();
  const urlHintId = useId();
  const urlErrorId = useId();
  const secretInputId = useId();
  const secretHintId = useId();
  const fallbackInputId = useId();
  const fallbackHintId = useId();

  const urlInputRef = useRef<HTMLInputElement>(null);
  const activeProbeRef = useRef<AbortController | null>(null);
  const savedConfigRef = useRef<{ url: string; secret: string }>({ url: "", secret: "" });
  const [urlInput, setUrlInput] = useState("");
  const [secretInput, setSecretInput] = useState("");
  const [savedUrl, setSavedUrl] = useState("");
  const [autoFallback, setAutoFallback] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [hasEditedUrl, setHasEditedUrl] = useState(false);
  const [probeState, setProbeState] = useState<ProbeState>({ kind: "idle" });
  const [prevIsOpen, setPrevIsOpen] = useState(false);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      const saved = loadRemoteCleanerConfig();
      setUrlInput(saved.url);
      setSecretInput(saved.secret);
      setSavedUrl(saved.url);
      setAutoFallback(Boolean(saved.autoFallback));
      setUrlError(null);
      setHasEditedUrl(false);
      setProbeState(saved.url ? { kind: "checking" } : { kind: "idle" });
    }
  }

  const runProbe = async (config: RemoteCleanerConfig, signal?: AbortSignal) => {
    activeProbeRef.current?.abort();
    const localController = signal ? null : new AbortController();
    const effectiveSignal = signal ?? localController?.signal;
    if (localController) {
      activeProbeRef.current = localController;
    }

    setProbeState({ kind: "checking" });
    try {
      const res = await probeCleanerStatus(config, effectiveSignal);
      if (effectiveSignal?.aborted) return;
      if (res.ok) {
        setProbeState({ kind: "connected", result: res });
      } else {
        setProbeState({ kind: "error", message: res.message });
      }
    } catch (error) {
      if (effectiveSignal?.aborted || (error instanceof Error && error.name === "AbortError")) {
        return;
      }
      setProbeState({ kind: "error", message: "การตรวจสอบการเชื่อมต่อถูกยกเลิก" });
    }
  };

  useEffect(() => {
    if (!isOpen) {
      activeProbeRef.current?.abort();
      activeProbeRef.current = null;
      return;
    }
    const saved = loadRemoteCleanerConfig();
    savedConfigRef.current = { url: saved.url, secret: saved.secret };

    if (!saved.url) {
      return;
    }

    const controller = new AbortController();
    activeProbeRef.current = controller;
    void probeCleanerStatus(saved, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.ok) {
          setProbeState({ kind: "connected", result: res });
        } else {
          setProbeState({ kind: "error", message: res.message });
        }
      })
      .catch(() => {
        // Ignore aborted auto-probe on close/unmount.
      });

    return () => {
      controller.abort();
      if (activeProbeRef.current === controller) {
        activeProbeRef.current = null;
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncFromStorage = () => {
      const saved = loadRemoteCleanerConfig();
      const endpointChanged =
        saved.url !== savedConfigRef.current.url ||
        saved.secret !== savedConfigRef.current.secret;
      savedConfigRef.current = { url: saved.url, secret: saved.secret };
      setSavedUrl(saved.url);
      setAutoFallback(Boolean(saved.autoFallback));
      if (isOpen && endpointChanged) {
        setUrlInput(saved.url);
        setSecretInput(saved.secret);
        setUrlError(null);
        setHasEditedUrl(false);
      }
    };
    window.addEventListener(REMOTE_CLEANER_CHANGE_EVENT, syncFromStorage);
    return () => window.removeEventListener(REMOTE_CLEANER_CHANGE_EVENT, syncFromStorage);
  }, [isOpen]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validateUrlInput(urlInput);
    if (validationError) {
      setUrlError(validationError);
      urlInputRef.current?.focus();
      return;
    }
    setUrlError(null);
    const saved = saveRemoteCleanerConfig({
      url: urlInput,
      secret: secretInput,
      autoFallback,
    });
    setUrlInput(saved.url);
    setSecretInput(saved.secret);
    setSavedUrl(saved.url);
    setAutoFallback(Boolean(saved.autoFallback));
    await runProbe(saved);
  };

  const handleReset = async () => {
    clearRemoteCleanerConfig();
    setUrlInput("");
    setSecretInput("");
    setSavedUrl("");
    setAutoFallback(false);
    setUrlError(null);
    setHasEditedUrl(false);
    await runProbe({ url: "", secret: "", autoFallback: false });
  };

  const handleAutoFallbackChange = (checked: boolean) => {
    setAutoFallback(checked);
    saveRemoteCleanerAutoFallback(checked);
  };

  const isRemoteActive = Boolean(savedUrl);
  const isChecking = probeState.kind === "checking";

  return (
    <div className="rounded-xl border border-border/70 bg-background/45 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {isRemoteActive ? (
            <Cloud className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
          ) : (
            <Server className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
          )}
          <h3 id={headingId} className="truncate text-xs font-medium text-foreground">
            Remote / Colab Cleaner (GPU)
          </h3>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
            isRemoteActive
              ? "border-primary/40 bg-primary/10 text-primary-text"
              : "border-border bg-surface text-muted"
          }`}
        >
          {isRemoteActive ? "Remote / Colab" : "เครื่องนี้ / ค่าเริ่มต้น"}
        </span>
      </div>

      <div className="mb-2.5 flex items-center justify-between gap-2 text-[10px] text-muted">
        <span className="leading-relaxed">
          เชื่อมต่อเซิร์ฟเวอร์คลีนบน Google Colab (T4 GPU ฟรี) หรือ Modal ได้ทันที — รองรับ Fixed Domain และลิงก์เชื่อมต่อ 1-คลิกจาก Colab
        </span>
        <a
          href={COLAB_OCR_NOTEBOOK_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-6 shrink-0 items-center gap-1 rounded border border-surface-hover bg-surface px-2 py-1 text-[10px] font-medium text-primary-text transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span>เปิด Colab</span>
          <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
        </a>
      </div>

      <form noValidate aria-labelledby={headingId} onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5">
        <div className="space-y-1">
          <label htmlFor={urlInputId} className="block text-[11px] font-medium text-foreground">
            Remote / Colab Cleaner URL
          </label>
          <p id={urlHintId} className="text-[10px] text-muted">
            วางลิงก์ HTTPS จาก Colab Tunnel (เช่น โดเมนคงที่ ngrok/Cloudflare หรือ trycloudflare.com) หรือเว้นว่างเพื่อใช้เครื่องนี้
          </p>
          <input
            ref={urlInputRef}
            id={urlInputId}
            name="remoteCleanerUrl"
            type="url"
            value={urlInput}
            onChange={(event) => {
              const next = event.target.value;
              setUrlInput(next);
              setHasEditedUrl(true);
              if (urlError && !validateUrlInput(next)) {
                setUrlError(null);
              }
            }}
            onBlur={() => {
              if (hasEditedUrl) {
                setUrlError(validateUrlInput(urlInput));
              }
            }}
            autoComplete="url"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="next"
            aria-invalid={urlError ? "true" : "false"}
            aria-describedby={urlError ? `${urlHintId} ${urlErrorId}` : urlHintId}
            placeholder="https://xxxx.trycloudflare.com"
            className={`w-full rounded-md border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary ${
              urlError ? "border-red-500/80" : "border-surface-hover"
            }`}
          />
          {urlError && (
            <p id={urlErrorId} className="flex items-start gap-1 text-[10px] text-red-400">
              <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{urlError}</span>
            </p>
          )}
        </div>

        <div className="space-y-1">
          <label htmlFor={secretInputId} className="block text-[11px] font-medium text-foreground">
            Cleaner Secret (รหัสลับ)
          </label>
          <p id={secretHintId} className="text-[10px] text-muted">
            คัดลอกค่า SUPERK_CLEANER_SECRET ที่แสดงใน Colab หรือใช้รหัสคงที่จาก Colab Secrets
          </p>
          <div className="flex items-center gap-1.5">
            <input
              id={secretInputId}
              name="remoteCleanerSecret"
              type={showSecret ? "text" : "password"}
              value={secretInput}
              onChange={(event) => setSecretInput(event.target.value)}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="done"
              aria-describedby={secretHintId}
              placeholder="รหัสลับสำหรับส่งใน x-superk-cleaner-secret"
              className="w-full rounded-md border border-surface-hover bg-background px-2.5 py-1.5 text-xs font-mono text-foreground placeholder:font-sans placeholder:text-muted/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            />
            <button
              type="button"
              aria-pressed={showSecret}
              aria-label={showSecret ? "ซ่อน Cleaner Secret" : "แสดง Cleaner Secret"}
              onClick={() => setShowSecret((prev) => !prev)}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-surface-hover bg-surface text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {showSecret ? (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-border/60 bg-surface/50 px-2.5 py-2">
          <label htmlFor={fallbackInputId} className="flex cursor-pointer items-start gap-2">
            <input
              id={fallbackInputId}
              name="remoteCleanerAutoFallback"
              type="checkbox"
              checked={autoFallback}
              onChange={(event) => handleAutoFallbackChange(event.target.checked)}
              aria-describedby={fallbackHintId}
              className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-primary"
            />
            <span className="min-w-0">
              <span className="block text-[11px] font-medium text-foreground">
                สลับกลับเซิร์ฟเวอร์หลักอัตโนมัติเมื่อ Colab ปิด (Auto-Fallback)
              </span>
              <span id={fallbackHintId} className="mt-0.5 block text-[10px] leading-relaxed text-muted">
                หาก Colab หลุดหรือไม่ได้เปิด (HTTP 530/503) จะส่งงานกลับไปคลีนที่เครื่องนี้ (127.0.0.1:8765) หรือ SUPERK_CLEANER_URL อัตโนมัติ
              </span>
            </span>
          </label>
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="submit"
            disabled={isChecking}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-content transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-wait disabled:opacity-60"
          >
            {isChecking && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            <span>{isChecking ? "กำลังทดสอบ..." : "บันทึกและทดสอบการเชื่อมต่อ"}</span>
          </button>
          {(isRemoteActive || urlInput.trim() || secretInput.trim()) && (
            <button
              type="button"
              disabled={isChecking}
              onClick={() => void handleReset()}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-surface-hover bg-surface px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>ใช้ค่าเริ่มต้น</span>
            </button>
          )}
        </div>

        <div
          role={probeState.kind !== "idle" ? "status" : undefined}
          aria-live={probeState.kind !== "idle" ? "polite" : undefined}
          className="min-h-[1.25rem] text-[10px]"
        >
          {probeState.kind === "checking" && (
            <div className="flex items-center gap-1.5 text-amber-400">
              <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
              <span>กำลังเชื่อมต่อกับเซิร์ฟเวอร์คลีน...</span>
            </div>
          )}
          {probeState.kind === "connected" && (
            <div className="flex items-start gap-1.5 text-emerald-400">
              <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{formatGpuSummary(probeState.result)}</span>
            </div>
          )}
          {probeState.kind === "error" && (
            <div className="flex items-start gap-1.5 text-red-400">
              <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{probeState.message}</span>
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
