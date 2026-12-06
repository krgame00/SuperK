import { fireEvent, render, screen } from "@testing-library/react";
import {
  ErrorBoundaryHandler,
  type ErrorComponent,
} from "next/dist/client/components/error-boundary";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import ErrorPage from "@/src/app/error";
import { logError } from "@/lib/logger/clientLogger";

vi.mock("@/lib/logger/clientLogger", () => ({ logError: vi.fn() }));

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.mocked(logError).mockClear();
});

afterEach(() => {
  consoleError.mockRestore();
});

const renderFallback = (error: Error & { digest?: string } = new Error("boom")) => {
  const retry = vi.fn();
  render(<ErrorPage error={error} retry={retry} />);
  return { retry };
};

// Next's runtime type is wider than the documented one. It passes the raw thrown value.
const realErrorPage = ErrorPage as unknown as ErrorComponent;

function PageThatReadsSessionState() {
  if (failure !== undefined) throw failure;
  return <p>หน้างานกลับมาแล้ว</p>;
}

let failure: unknown;

function renderUnderRealBoundary() {
  return render(
    <ErrorBoundaryHandler
      pathname="/"
      errorComponent={realErrorPage}
      errorStyles={null}
      errorScripts={null}
    >
      <PageThatReadsSessionState />
    </ErrorBoundaryHandler>,
  );
}

describe("route error boundary fallback", () => {
  test("announces the crash in Thai and retries the segment on demand", () => {
    const { retry } = renderFallback();

    expect(screen.getByRole("alert")).toHaveTextContent("เกิดข้อผิดพลาด");
    expect(screen.getByText(/ระบบไม่ได้ลบข้อมูลงานที่บันทึกไว้/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  test("offers a full reload for a crash that retry cannot fix", () => {
    // jsdom makes location.reload unforgeable, so replace the whole object.
    const reload = vi.fn();
    vi.stubGlobal("location", { reload });
    try {
      renderFallback();
      fireEvent.click(screen.getByRole("button", { name: "โหลดหน้าใหม่" }));
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("shows redacted technical details for a bug report", () => {
    const fakeKey = `AIza${"FAKE".repeat(6)}`;
    renderFallback(
      Object.assign(new Error(`request failed with ${fakeKey}`), { digest: "d1gest" }),
    );

    expect(screen.getByText(/รายละเอียดทางเทคนิค/)).toBeInTheDocument();
    expect(screen.getByText(/REDACTED_API_KEY/)).toBeInTheDocument();
    expect(screen.getByText(/d1gest/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(fakeKey);
    expect(logError).toHaveBeenCalledWith(
      "ui",
      expect.stringContaining("request failed with"),
      { digest: "d1gest" },
      expect.any(String),
    );
  });

  test("records the crash in the system log with its stack", () => {
    const error = new Error("boom");
    renderFallback(error);

    expect(consoleError).toHaveBeenCalledWith(error);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(
      "ui",
      expect.stringContaining("boom"),
      undefined,
      expect.stringContaining("boom"),
    );
  });

  test("under Next's real boundary a crashing page shows the fallback and retry recovers", () => {
    failure = new Error("page exploded");
    const view = renderUnderRealBoundary();

    expect(screen.getByRole("alert")).toHaveTextContent("เกิดข้อผิดพลาดในหน้างาน");
    expect(screen.getByText(/page exploded/)).toBeInTheDocument();
    expect(logError).toHaveBeenCalledWith("ui", expect.stringContaining("page exploded"), undefined, expect.any(String));

    failure = undefined;
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("หน้างานกลับมาแล้ว")).toBeInTheDocument();
    view.unmount();
  });

  test("survives a page that throws a value which is not an Error", () => {
    const notAnError = { code: "E_FAIL", reason: "not an Error instance" };
    failure = notAnError;
    const view = renderUnderRealBoundary();

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText(/not an Error instance/)).toBeInTheDocument();
    expect(logError).toHaveBeenCalledWith("ui", expect.stringContaining("not an Error instance"), undefined, undefined);
    view.unmount();
  });
});
