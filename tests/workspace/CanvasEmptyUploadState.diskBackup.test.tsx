import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CanvasEmptyUploadState } from "@/components/workspace/canvas/CanvasEmptyUploadState";

describe("CanvasEmptyUploadState disk auto-backup recovery banner", () => {
  const baseProps = {
    isDragging: false,
    isImporting: false,
    importStatusMessage: undefined,
    onImageUpload: vi.fn(),
    savedSessionData: null,
    onRestoreSavedSession: vi.fn(),
    onClearSavedSession: vi.fn(),
  };

  it("shows disk recovery banner when IndexedDB session is empty and diskBackupSummary exists", () => {
    const onRestoreDiskBackup = vi.fn();
    const onDismissDiskBackup = vi.fn();

    render(
      <CanvasEmptyUploadState
        {...baseProps}
        diskBackupSummary={{
          filename: "auto-backup-1700000000000-abcd1234.superk",
          bytes: 2 * 1024 * 1024,
          updatedAt: 1700000000000,
        }}
        onRestoreDiskBackup={onRestoreDiskBackup}
        onDismissDiskBackup={onDismissDiskBackup}
      />,
    );

    expect(screen.getByTestId("disk-backup-recovery-banner")).toBeTruthy();
    expect(screen.getByText(/พบไฟล์สำรองอัตโนมัติบนดิสก์ \(2\.0 MB\)/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /กู้คืนจากดิสก์/ }));
    expect(onRestoreDiskBackup).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "ซ่อน" }));
    expect(onDismissDiskBackup).toHaveBeenCalledTimes(1);
  });

  it("hides disk recovery banner when an IndexedDB savedSessionData is already present", () => {
    render(
      <CanvasEmptyUploadState
        {...baseProps}
        savedSessionData={{
          pages: [{ url: "data:image/png;base64,AAAA", name: "001.png" }],
          currentPage: 0,
        }}
        diskBackupSummary={{
          filename: "auto-backup-1700000000000-abcd1234.superk",
          bytes: 1024,
          updatedAt: 1700000000000,
        }}
        onRestoreDiskBackup={vi.fn()}
      />,
    );

    expect(screen.queryByTestId("disk-backup-recovery-banner")).toBeNull();
  });
});
