"use client";

import { useEffect } from "react";

import { logError } from "@/lib/logger/clientLogger";
import { redactLogText } from "@/lib/logger/sanitize";

type ThrownError = { message: string; stack?: string; digest?: string };

// Next passes the error component the raw thrown value, which is not always an Error.
function readThrownError(value: unknown): ThrownError {
  if (value instanceof Error) {
    return {
      message: value.message || value.name,
      stack: value.stack,
      digest: (value as Error & { digest?: string }).digest,
    };
  }
  if (typeof value === "string") return { message: value };
  try {
    return { message: JSON.stringify(value) ?? String(value) };
  } catch {
    return { message: String(value) };
  }
}

// Route-level fallback for `src/app/page.tsx`. The window-level handlers in
// clientLogger never see errors caught by an error boundary, so log it here.
export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
    const thrown = readThrownError(error);
    logError(
      "ui",
      `หน้างานแสดงผลไม่ได้: ${thrown.message}`,
      thrown.digest ? { digest: thrown.digest } : undefined,
      thrown.stack,
    );
  }, [error]);

  const thrown = readThrownError(error);
  const technicalDetails = [redactLogText(thrown.message), thrown.digest ? `digest: ${thrown.digest}` : null]
    .filter(Boolean)
    .join("\n");

  return (
    <main className="min-h-screen bg-background text-foreground flex items-center justify-center p-6 font-sans">
      <section
        role="alert"
        aria-labelledby="error-page-title"
        className="w-full max-w-md rounded-lg border border-border bg-surface p-6 flex flex-col gap-4"
      >
        <div className="flex flex-col gap-2">
          <h1 id="error-page-title" className="text-2xl font-medium tracking-[-0.02em]">
            เกิดข้อผิดพลาดในหน้างาน
          </h1>
          <p className="text-sm leading-normal text-muted">
            หน้านี้แสดงผลไม่ได้เพราะโปรแกรมพังระหว่างทำงาน
            ระบบไม่ได้ลบข้อมูลงานที่บันทึกไว้ในเบราว์เซอร์
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => retry()}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-content transition-colors duration-150 hover:bg-primary-hover active:bg-surface-active cursor-pointer"
          >
            ลองใหม่
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center justify-center rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition-colors duration-150 hover:bg-surface-hover cursor-pointer"
          >
            โหลดหน้าใหม่
          </button>
        </div>

        <details className="text-xs text-muted">
          <summary className="cursor-pointer">รายละเอียดทางเทคนิค</summary>
          <pre className="mt-2 rounded-md border border-border-subtle bg-background p-3 text-foreground whitespace-pre-wrap break-all">
            {technicalDetails}
          </pre>
        </details>
      </section>
    </main>
  );
}
