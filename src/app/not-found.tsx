import Link from "next/link";

export default function NotFoundPage() {
  return (
    <main className="min-h-dvh bg-background text-foreground flex items-center justify-center p-6 font-sans">
      <section
        aria-labelledby="not-found-title"
        className="w-full max-w-md rounded-lg border border-border bg-surface p-6 flex flex-col gap-4"
      >
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary-text">
            404 · ไม่พบหน้านี้
          </p>
          <h1 id="not-found-title" className="text-2xl font-medium tracking-[-0.02em]">
            ไม่พบหน้าที่คุณต้องการ
          </h1>
          <p className="text-sm leading-normal text-muted">
            ลิงก์อาจไม่ถูกต้องหรือหน้านี้ไม่มีอยู่ในระบบ SuperK Manga Translator
          </p>
        </div>

        <div>
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-content transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            กลับสู่หน้าทำงานหลัก
          </Link>
        </div>
      </section>
    </main>
  );
}
