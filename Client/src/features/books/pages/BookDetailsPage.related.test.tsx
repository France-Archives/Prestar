// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const svc = vi.hoisted(() => ({ getBook: vi.fn(), listBooks: vi.fn() }));
vi.mock("@/services/booksService", () => svc);
vi.mock("../components/BookDetailsModal", () => ({ BookDetailsContent: () => null }));

import BookDetailsPage from "./BookDetailsPage";
import { ROUTES } from "@/app/routeConfig";

const book = (id: string, title: string) => ({
  id, title, authors: [{ id: "a1", name: "Robert Martin" }], coverImageUrl: null, category: { id: "c1", name: "Software" },
});

describe("book details: more in this category", () => {
  it("lists the other books of the category from the catalog page data, each linking to its details", async () => {
    svc.getBook.mockResolvedValue(book("1", "Clean Code"));
    svc.listBooks.mockResolvedValue({ data: [book("1", "Clean Code"), book("2", "The Clean Coder"), book("3", "Clean Architecture")], meta: { page: 1, pageSize: 6, total: 3 } });
    render(
      <MemoryRouter initialEntries={["/app/books/1"]}>
        <Routes><Route path="/app/books/:bookId" element={<BookDetailsPage />} /></Routes>
      </MemoryRouter>,
    );
    const section = await screen.findByRole("region", { name: "More in Software" });
    expect(svc.listBooks).toHaveBeenCalledWith({ categoryId: "c1", pageSize: 6 });
    const links = [...section.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
    expect(links).toContain(ROUTES.student.bookDetails("2"));
    expect(links).toContain(ROUTES.student.bookDetails("3"));
    expect(links).not.toContain(ROUTES.student.bookDetails("1"));
    expect(section.textContent).toContain("The Clean Coder");
  });
});
