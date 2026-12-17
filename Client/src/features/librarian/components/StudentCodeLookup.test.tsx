// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/utils/errors";

const lookupDeskCode = vi.hoisted(() => vi.fn());
vi.mock("@/services/librarianService", () => ({ lookupDeskCode }));

import StudentCodeLookup, { type FoundStudent } from "./StudentCodeLookup";

const student = (n: string, first: string): FoundStudent => ({
  id: n, studentNumber: n, firstName: first, lastName: "Reyes", program: null, email: `${n}@x.test`, accountStatus: "ACTIVE", kind: "PICKUP", requestIds: ["1"], loanIds: null,
});

function Harness() {
  const [s, setS] = useState<FoundStudent | null>(null);
  return <StudentCodeLookup student={s} onFound={setS} onClear={() => setS(null)} />;
}

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
};
const box = () => screen.getByLabelText("Scan or type the student's code") as HTMLInputElement;

beforeEach(() => lookupDeskCode.mockReset());
afterEach(cleanup);

describe("StudentCodeLookup", () => {
  it("does not search an empty code", async () => {
    render(<Harness />);
    expect((screen.getByRole("button", { name: "Find" }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(box(), "   {Enter}");
    expect(lookupDeskCode).not.toHaveBeenCalled();
  });

  it("trims a scanner's code and submits once on Enter", async () => {
    lookupDeskCode.mockResolvedValue(student("2024-1", "Ana"));
    render(<Harness />);
    await userEvent.type(box(), "  3F-K7P4QX {Enter}");
    expect(lookupDeskCode).toHaveBeenCalledTimes(1);
    expect(lookupDeskCode).toHaveBeenCalledWith("3F-K7P4QX");
    expect(await screen.findByText("Ana Reyes")).toBeTruthy();
  });

  it("sends one request for a double Enter while the lookup is in flight", async () => {
    const d = deferred<FoundStudent>();
    lookupDeskCode.mockReturnValue(d.promise);
    render(<Harness />);
    await userEvent.type(box(), "3F-K7P4QX{Enter}{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Find" }));
    expect(lookupDeskCode).toHaveBeenCalledTimes(1);
    await act(async () => d.resolve(student("2024-1", "Ana")));
  });

  it("shows the last code's student when responses arrive out of order", async () => {
    const a = deferred<FoundStudent>();
    const b = deferred<FoundStudent>();
    lookupDeskCode.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    render(<Harness />);
    await userEvent.type(box(), "AAAA{Enter}");
    await userEvent.clear(box());
    await userEvent.type(box(), "BBBB{Enter}");
    await act(async () => b.resolve(student("B-1", "Bea")));
    await act(async () => a.resolve(student("A-1", "Abe")));
    expect(screen.getByText("Bea Reyes")).toBeTruthy();
    expect(screen.queryByText("Abe Reyes")).toBeNull();
  });

  it("shows the server message inline, keeps the text selected and clears the previous student", async () => {
    lookupDeskCode.mockResolvedValueOnce(student("2024-1", "Ana"));
    lookupDeskCode.mockRejectedValueOnce(new ApiError("DESK_CODE_INVALID", "This code is not valid or has expired.", 404));
    render(<Harness />);
    await userEvent.type(box(), "GOOD{Enter}");
    await screen.findByText("Ana Reyes");
    await userEvent.clear(box());
    await userEvent.type(box(), "OLD-CODE{Enter}");
    expect((await screen.findByRole("alert")).textContent).toContain("This code is not valid or has expired.");
    expect(box().value).toBe("OLD-CODE");
    expect(document.activeElement).toBe(box());
    expect(box().selectionStart).toBe(0);
    expect(box().selectionEnd).toBe("OLD-CODE".length);
    expect(screen.queryByText("Ana Reyes")).toBeNull();
  });

  it("Clear empties the input and the shown student", async () => {
    lookupDeskCode.mockResolvedValue(student("2024-1", "Ana"));
    render(<Harness />);
    await userEvent.type(box(), "GOOD{Enter}");
    await screen.findByText("Ana Reyes");
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(box().value).toBe("");
    expect(screen.queryByText("Ana Reyes")).toBeNull();
  });
});

describe("a code from the camera scan page", () => {
  it("is looked up once when the page opens, and shows that student", async () => {
    lookupDeskCode.mockResolvedValue(student("2025-0001", "Ana"));
    render(<StudentCodeLookup student={null} onFound={() => {}} onClear={() => {}} initialCode=" 3F-K7P4QX " />);
    expect(box().value).toBe("3F-K7P4QX");
    await act(async () => {});
    expect(lookupDeskCode).toHaveBeenCalledTimes(1);
    expect(lookupDeskCode).toHaveBeenCalledWith("3F-K7P4QX");
  });

  it("without one, nothing is looked up on open", async () => {
    render(<Harness />);
    await act(async () => {});
    expect(lookupDeskCode).not.toHaveBeenCalled();
  });
});
