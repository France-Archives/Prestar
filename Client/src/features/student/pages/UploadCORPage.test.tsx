// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ApiError } from "@/utils/errors";

const service = vi.hoisted(() => ({
  listAcademicTerms: vi.fn(),
  listMyVerifications: vi.fn(),
  submitCor: vi.fn(),
}));

vi.mock("@/services/verificationService", () => service);
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("../components/CorCameraCapture", () => ({
  // The page now passes its Submit button in as submitAction, so the camera component renders it.
  default: ({ onCapture, submitAction }: { onCapture: (file: File) => void; submitAction?: React.ReactNode }) => (
    <>
      <button type="button" onClick={() => onCapture(new File(["x"], "cor.jpg", { type: "image/jpeg" }))}>Capture</button>
      {submitAction}
    </>
  ),
}));

import UploadCORPage from "./UploadCORPage";

const term = { id: "term-1", name: "1st Semester", startDate: "2026-08-01", endDate: "2026-12-31", corDeadline: "2026-12-31", status: "ACTIVE" };
const cor = (status: string) => ({ id: "v-1", academicTermId: "term-1", status });

function renderPage() {
  return render(<MemoryRouter><UploadCORPage /></MemoryRouter>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("upload COR page", () => {
  it("lets a student replace a Pending COR", async () => {
    service.listAcademicTerms.mockResolvedValue([term]);
    service.listMyVerifications.mockResolvedValue([cor("PENDING")]);
    renderPage();

    expect(await screen.findByText(/waiting for review/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Submit COR" })).toBeTruthy();
  });

  it("hides the form once the term's COR is approved", async () => {
    service.listAcademicTerms.mockResolvedValue([term]);
    service.listMyVerifications.mockResolvedValue([cor("APPROVED")]);
    renderPage();

    expect(await screen.findByText(/already approved/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Submit COR" })).toBeNull();
  });

  it("shows the server's message when the upload is refused", async () => {
    const message = "Your COR for 1st Semester is already approved. You can upload a new one next term.";
    service.listAcademicTerms.mockResolvedValue([term]);
    service.listMyVerifications.mockResolvedValueOnce([cor("REJECTED")]).mockResolvedValue([cor("APPROVED")]);
    service.submitCor.mockRejectedValue(new ApiError("CONFLICT", message, 409));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Capture" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit COR" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Submit COR" }));

    expect((await screen.findAllByText(message)).length).toBeGreaterThan(0);
    expect(service.listMyVerifications).toHaveBeenCalledTimes(2);
  });
});
