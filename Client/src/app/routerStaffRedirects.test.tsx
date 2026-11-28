// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import RedirectKeepQuery from "@/components/navigation/RedirectKeepQuery";

describe("Staff and Admin route redirects with RedirectKeepQuery", () => {
  afterEach(() => {
    cleanup();
  });

  it("redirects /staff/books-to-release to /staff/requests?tab=release while preserving extra query params", () => {
    const router = createMemoryRouter(
      [
        { path: "/staff/books-to-release", element: <RedirectKeepQuery to="/staff/requests?tab=release" /> },
        { path: "/staff/requests", element: <div data-testid="target">Requests Hub</div> },
      ],
      { initialEntries: ["/staff/books-to-release?search=alice"] },
    );

    render(<RouterProvider router={router} />);
    expect(screen.getByTestId("target")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/staff/requests");
    expect(router.state.location.search).toBe("?tab=release&search=alice");
  });

  it("redirects /staff/payments?fineId=99 to /staff/fines?tab=payments&fineId=99", () => {
    const router = createMemoryRouter(
      [
        { path: "/staff/payments", element: <RedirectKeepQuery to="/staff/fines?tab=payments" /> },
        { path: "/staff/fines", element: <div data-testid="target">Fines Hub</div> },
      ],
      { initialEntries: ["/staff/payments?fineId=99"] },
    );

    render(<RouterProvider router={router} />);
    expect(screen.getByTestId("target")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/staff/fines");
    expect(router.state.location.search).toBe("?tab=payments&fineId=99");
  });

  it("redirects /staff/reservations to /staff/returns?tab=waiting", () => {
    const router = createMemoryRouter(
      [
        { path: "/staff/reservations", element: <RedirectKeepQuery to="/staff/returns?tab=waiting" /> },
        { path: "/staff/returns", element: <div data-testid="target">Circulation Hub</div> },
      ],
      { initialEntries: ["/staff/reservations"] },
    );

    render(<RouterProvider router={router} />);
    expect(screen.getByTestId("target")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/staff/returns");
    expect(router.state.location.search).toBe("?tab=waiting");
  });

  it("redirects /staff/renewals to /staff/returns?tab=extensions", () => {
    const router = createMemoryRouter(
      [
        { path: "/staff/renewals", element: <RedirectKeepQuery to="/staff/returns?tab=extensions" /> },
        { path: "/staff/returns", element: <div data-testid="target">Circulation Hub</div> },
      ],
      { initialEntries: ["/staff/renewals"] },
    );

    render(<RouterProvider router={router} />);
    expect(screen.getByTestId("target")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/staff/returns");
    expect(router.state.location.search).toBe("?tab=extensions");
  });

  it("redirects /staff/categories, authors, shelf-locator, maintenance to /staff/books tabs", () => {
    const routes = [
      { path: "/staff/categories", element: <RedirectKeepQuery to="/staff/books?tab=categories" /> },
      { path: "/staff/authors", element: <RedirectKeepQuery to="/staff/books?tab=authors" /> },
      { path: "/staff/shelf-locator", element: <RedirectKeepQuery to="/staff/books?tab=shelves" /> },
      { path: "/staff/maintenance", element: <RedirectKeepQuery to="/staff/books?tab=maintenance" /> },
      { path: "/staff/books", element: <div data-testid="target">Books Hub</div> },
    ];

    const routerCategories = createMemoryRouter(routes, { initialEntries: ["/staff/categories"] });
    const { unmount: u1 } = render(<RouterProvider router={routerCategories} />);
    expect(routerCategories.state.location.pathname).toBe("/staff/books");
    expect(routerCategories.state.location.search).toBe("?tab=categories");
    u1();

    const routerAuthors = createMemoryRouter(routes, { initialEntries: ["/staff/authors"] });
    const { unmount: u2 } = render(<RouterProvider router={routerAuthors} />);
    expect(routerAuthors.state.location.pathname).toBe("/staff/books");
    expect(routerAuthors.state.location.search).toBe("?tab=authors");
    u2();

    const routerShelves = createMemoryRouter(routes, { initialEntries: ["/staff/shelf-locator"] });
    const { unmount: u3 } = render(<RouterProvider router={routerShelves} />);
    expect(routerShelves.state.location.pathname).toBe("/staff/books");
    expect(routerShelves.state.location.search).toBe("?tab=shelves");
    u3();

    const routerMaintenance = createMemoryRouter(routes, { initialEntries: ["/staff/maintenance"] });
    render(<RouterProvider router={routerMaintenance} />);
    expect(routerMaintenance.state.location.pathname).toBe("/staff/books");
    expect(routerMaintenance.state.location.search).toBe("?tab=maintenance");
  });

  it("redirects /admin/fines and /admin/payments to /staff/fines", () => {
    const routes = [
      { path: "/admin/fines", element: <RedirectKeepQuery to="/staff/fines" /> },
      { path: "/admin/payments", element: <RedirectKeepQuery to="/staff/fines?tab=payments" /> },
      { path: "/staff/fines", element: <div data-testid="target">Fines Hub</div> },
    ];

    const routerFines = createMemoryRouter(routes, { initialEntries: ["/admin/fines?status=UNPAID"] });
    const { unmount: u1 } = render(<RouterProvider router={routerFines} />);
    expect(routerFines.state.location.pathname).toBe("/staff/fines");
    expect(routerFines.state.location.search).toBe("?status=UNPAID");
    u1();

    const routerPayments = createMemoryRouter(routes, { initialEntries: ["/admin/payments?fineId=42"] });
    render(<RouterProvider router={routerPayments} />);
    expect(routerPayments.state.location.pathname).toBe("/staff/fines");
    expect(routerPayments.state.location.search).toBe("?tab=payments&fineId=42");
  });

  it("leaves detail routes /staff/handover/:requestId and /staff/books/:bookId/copies unredirected", () => {
    const routes = [
      { path: "/staff/handover/:requestId", element: <div data-testid="handover">Handover Details</div> },
      { path: "/staff/books/:bookId/copies", element: <div data-testid="copies">Book Copies</div> },
    ];

    const routerHandover = createMemoryRouter(routes, { initialEntries: ["/staff/handover/req-123"] });
    const { unmount } = render(<RouterProvider router={routerHandover} />);
    expect(screen.getByTestId("handover")).toBeTruthy();
    expect(routerHandover.state.location.pathname).toBe("/staff/handover/req-123");
    unmount();

    const routerCopies = createMemoryRouter(routes, { initialEntries: ["/staff/books/book-456/copies"] });
    render(<RouterProvider router={routerCopies} />);
    expect(screen.getByTestId("copies")).toBeTruthy();
    expect(routerCopies.state.location.pathname).toBe("/staff/books/book-456/copies");
  });
});
