// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/utils/errors";

const mocks = vi.hoisted(() => ({
  lookupDeskCode: vi.fn(),
  user: { id: "s1", role: "LIBRARIAN", permissions: undefined as string[] | undefined },
}));
vi.mock("@/services/librarianService", () => ({ lookupDeskCode: mocks.lookupDeskCode }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: mocks.user }) }));
// The camera itself needs a device: stand in a button that "reads" whatever code the test types.
vi.mock("../components/QrCamera", () => ({
  default: ({ onCode }: { onCode: (code: string) => void }) => (
    <input aria-label="fake camera" onKeyDown={(e) => { if (e.key === "Enter") onCode(e.currentTarget.value); }} />
  ),
}));

import ScanCodePage from "./ScanCodePage";
import ScanQrButton from "../components/ScanQrButton";

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + loc.search}</p>;
}

function renderScan() {
  render(
    <MemoryRouter initialEntries={["/staff/scan"]}>
      <Routes>
        <Route path="/staff/scan" element={<ScanCodePage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function scan(code: string) {
  const cam = screen.getByLabelText("fake camera") as HTMLInputElement;
  await userEvent.clear(cam);
  await userEvent.type(cam, `${code}{Enter}`);
  await act(async () => {});
}

const found = (kind: "PICKUP" | "RETURN") => ({
  id: "1", studentNumber: "2025-0001", firstName: "Ana", lastName: "Reyes", program: null, email: "a@x.test",
  accountStatus: "ACTIVE", kind, requestIds: kind === "PICKUP" ? ["5"] : null, loanIds: kind === "RETURN" ? ["9"] : null,
});

beforeEach(() => mocks.lookupDeskCode.mockReset());
afterEach(cleanup);

describe("camera scan page", () => {
  it("a pickup QR opens Books to release with the code", async () => {
    mocks.lookupDeskCode.mockResolvedValue(found("PICKUP"));
    renderScan();
    await scan("AB-CDEF12-P-5");
    expect(screen.getByTestId("where").textContent).toBe("/staff/requests?tab=release&code=AB-CDEF12-P-5");
  });

  it("a return QR opens Returns with the code", async () => {
    mocks.lookupDeskCode.mockResolvedValue(found("RETURN"));
    renderScan();
    await scan("AB-CDEF12-R-9");
    expect(screen.getByTestId("where").textContent).toBe("/staff/returns?code=AB-CDEF12-R-9");
  });

  it("a bad QR shows why and stays; the same QR is not re-sent every frame, another one is", async () => {
    mocks.lookupDeskCode.mockRejectedValue(new ApiError("NOT_FOUND", "This code is not valid or has expired."));
    renderScan();
    await scan("junk");
    expect(screen.getByRole("alert").textContent).toContain("This code is not valid or has expired.");
    await scan("junk");
    expect(mocks.lookupDeskCode).toHaveBeenCalledTimes(1);
    mocks.lookupDeskCode.mockResolvedValue(found("RETURN"));
    await scan("AB-CDEF12-R-9");
    expect(screen.getByTestId("where").textContent).toBe("/staff/returns?code=AB-CDEF12-R-9");
  });
});

describe("Scan QR button", () => {
  const renderButton = () => render(<MemoryRouter><ScanQrButton /></MemoryRouter>);

  it("links staff who handle circulation to the scan page", () => {
    mocks.user = { id: "s1", role: "LIBRARIAN", permissions: ["CIRCULATION"] };
    renderButton();
    expect(screen.getByRole("link", { name: /scan qr/i }).getAttribute("href")).toBe("/staff/scan");
  });

  it("is hidden for staff without circulation access", () => {
    mocks.user = { id: "s1", role: "LIBRARIAN", permissions: ["CATALOG_MANAGE"] };
    renderButton();
    expect(screen.queryByRole("link", { name: /scan qr/i })).toBeNull();
  });
});
