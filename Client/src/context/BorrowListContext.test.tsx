// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BorrowListProvider, useBorrowList } from "./BorrowListContext";
import type { BookSummary } from "@/types";

const auth = vi.hoisted(() => ({ user: { id: "u1" } as { id: string } | null }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: auth.user }) }));

const book = (id: string): BookSummary => ({
  id, isbn: null, title: `Book ${id}`, description: null, category: null, authors: [], coverImageUrl: null,
  availability: { availableCopies: 1, totalUsableCopies: 1 },
} as unknown as BookSummary);

let list: ReturnType<typeof useBorrowList>;
function Probe() {
  list = useBorrowList();
  return null;
}
const mount = () => render(<BorrowListProvider><Probe /></BorrowListProvider>);
const stored = (id = "u1") => sessionStorage.getItem(`prestar.borrowList.${id}`);

beforeEach(() => {
  auth.user = { id: "u1" };
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("BorrowListContext", () => {
  it("does not add the same title twice", () => {
    mount();
    let first = false;
    let second = true;
    act(() => { first = list.addBook(book("1")); });
    act(() => { second = list.addBook(book("1")); });
    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(list.items).toHaveLength(1);
  });

  it("restores items and their duration after a remount for the same user", () => {
    const view = mount();
    act(() => { list.addBook(book("1")); list.addBook(book("2")); });
    act(() => list.updateItem("2", { requestedDurationDays: 30 }));
    view.unmount();
    mount();
    expect(list.items.map((item) => [item.book.id, item.requestedDurationDays])).toEqual([["1", 7], ["2", 30]]);
  });

  it("shows another user an empty list and removes the previous user's stored list", () => {
    const view = mount();
    act(() => { list.addBook(book("1")); });
    auth.user = { id: "u2" };
    view.rerender(<BorrowListProvider><Probe /></BorrowListProvider>);
    expect(list.items).toEqual([]);
    expect(stored("u1")).toBeNull();
    auth.user = null;
    view.rerender(<BorrowListProvider><Probe /></BorrowListProvider>);
    expect(list.items).toEqual([]);
  });

  it("removes the stored list on logout", () => {
    const view = mount();
    act(() => { list.addBook(book("1")); });
    expect(stored()).not.toBeNull();
    auth.user = null;
    view.rerender(<BorrowListProvider><Probe /></BorrowListProvider>);
    expect(stored()).toBeNull();
  });

  it.each([
    ["invalid JSON", "{nope"],
    ["an object", JSON.stringify({ book: book("1") })],
    ["null entries", JSON.stringify([null, 3])],
  ])("ignores corrupted storage: %s", (_name, raw) => {
    sessionStorage.setItem("prestar.borrowList.u1", raw);
    mount();
    expect(list.items).toEqual([]);
  });

  it("keeps valid items and cleans old-format ones", () => {
    sessionStorage.setItem("prestar.borrowList.u1", JSON.stringify([
      { book: book("1"), quantity: 2, requestedDurationDays: 14 },
      { book: { title: "no id", authors: [] }, requestedDurationDays: 7 },
      { book: book("3"), requestedDurationDays: 99 },
      { book: book("1"), requestedDurationDays: 3 },
    ]));
    mount();
    expect(list.items.map((item) => [item.book.id, item.requestedDurationDays])).toEqual([["1", 14], ["3", 7]]);
    expect(JSON.stringify(list.items)).not.toContain("quantity");
    expect(stored()).not.toContain("quantity");
  });

  it("keeps working in memory when storage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("denied"); });
    mount();
    act(() => { list.addBook(book("1")); });
    expect(list.items).toHaveLength(1);
    act(() => list.clear());
    expect(list.items).toEqual([]);
  });

  it("clears storage when the last item is removed or the list is cleared", () => {
    mount();
    act(() => { list.addBook(book("1")); list.addBook(book("2")); });
    act(() => list.removeItem("1"));
    expect(stored()).not.toBeNull();
    act(() => list.removeItem("2"));
    expect(stored()).toBeNull();
    act(() => { list.addBook(book("3")); });
    act(() => list.clear());
    expect(stored()).toBeNull();
  });
});
