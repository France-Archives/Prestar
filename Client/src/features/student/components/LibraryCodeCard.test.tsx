// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getDeskCode = vi.hoisted(() => vi.fn());
vi.mock("@/services/reportsService", () => ({ getDeskCode }));
vi.mock("qrcode", () => ({ default: { toString: vi.fn().mockResolvedValue("<svg xmlns='http://www.w3.org/2000/svg'/>") } }));

import LibraryCodeCard from "./LibraryCodeCard";

const START = new Date("2026-12-04T08:00:00Z").getTime();
const at = (ms: number) => new Date(START + ms).toISOString();
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(START);
  getDeskCode.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("LibraryCodeCard", () => {
  it("shows the code as text and a QR with an accessible name", async () => {
    getDeskCode.mockResolvedValue({ code: "3F-K7P4QX", refreshAt: at(5 * 60_000) });
    render(<LibraryCodeCard kind="loans" ids={["5"]} />);
    await flush();
    expect(screen.getByText("3F-K7P4QX")).toBeTruthy();
    expect(screen.getByRole("img", { name: "QR code for library code 3F-K7P4QX" })).toBeTruthy();
  });

  it("fetches a new code at refreshAt", async () => {
    getDeskCode.mockResolvedValueOnce({ code: "AA-111111", refreshAt: at(60_000) });
    getDeskCode.mockResolvedValueOnce({ code: "BB-222222", refreshAt: at(360_000) });
    render(<LibraryCodeCard kind="loans" ids={["5"]} />);
    await flush();
    await advance(59_000);
    expect(getDeskCode).toHaveBeenCalledTimes(1);
    await advance(1_000);
    expect(getDeskCode).toHaveBeenCalledTimes(2);
    expect(screen.getByText("BB-222222")).toBeTruthy();
  });

  it("refetches when the page becomes visible or focused after the timers slept past refreshAt", async () => {
    getDeskCode.mockResolvedValueOnce({ code: "AA-111111", refreshAt: at(60_000) });
    getDeskCode.mockResolvedValue({ code: "BB-222222", refreshAt: at(600_000) });
    render(<LibraryCodeCard kind="loans" ids={["5"]} />);
    await flush();
    vi.setSystemTime(START + 90_000); // the phone was locked: no timer fired
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await flush();
    expect(getDeskCode).toHaveBeenCalledTimes(2);
    expect(screen.getByText("BB-222222")).toBeTruthy();

    // Not yet due: neither event refetches.
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(getDeskCode).toHaveBeenCalledTimes(2);
    vi.setSystemTime(START + 700_000);
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await flush();
    expect(getDeskCode).toHaveBeenCalledTimes(3);
  });

  it("shows an error with Retry, and stops showing a code that has expired", async () => {
    getDeskCode.mockResolvedValueOnce({ code: "AA-111111", refreshAt: at(60_000) });
    getDeskCode.mockRejectedValue(new Error("Cannot reach the server."));
    render(<LibraryCodeCard kind="loans" ids={["5"]} />);
    await flush();
    await advance(60_000);
    expect(screen.getByText("Cannot reach the server.")).toBeTruthy();
    expect(screen.getByText("AA-111111")).toBeTruthy(); // still valid for 5 more minutes
    await advance(5 * 60_000);
    expect(screen.queryByText("AA-111111")).toBeNull();

    getDeskCode.mockResolvedValue({ code: "CC-333333", refreshAt: at(900_000) });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await flush();
    expect(screen.getByText("CC-333333")).toBeTruthy();
    expect(screen.queryByText("Cannot reach the server.")).toBeNull();
  });

  it("does not refetch in a tight loop when refreshAt is in the past or invalid", async () => {
    getDeskCode.mockResolvedValue({ code: "AA-111111", refreshAt: "not a date" });
    render(<LibraryCodeCard kind="loans" ids={["5"]} />);
    await flush();
    await advance(29_000);
    expect(getDeskCode).toHaveBeenCalledTimes(1);
    await advance(1_000);
    expect(getDeskCode).toHaveBeenCalledTimes(2);
    getDeskCode.mockResolvedValue({ code: "AA-111111", refreshAt: at(-1000) });
    await advance(30_000);
    expect(getDeskCode.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it("clears its timers and listeners on unmount", async () => {
    getDeskCode.mockResolvedValue({ code: "AA-111111", refreshAt: at(60_000) });
    const { unmount } = render(<LibraryCodeCard kind="loans" ids={["5"]} />);
    await flush();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await advance(10 * 60_000);
    expect(getDeskCode).toHaveBeenCalledTimes(1);
  });
});
