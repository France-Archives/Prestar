import test from "node:test";
import assert from "node:assert/strict";
import { BorrowRequest, BorrowedBook, Reservation } from "../models/index.js";
import { getBooksToReleaseList } from "../services/staffDashboardService.js";

test("books-to-release sorts Sequelize Date pickup deadlines chronologically", async () => {
  const originalBorrowRequestFindAll = BorrowRequest.findAll;
  const originalBorrowedBookFindAll = BorrowedBook.findAll;
  const originalReservationFindAll = Reservation.findAll;

  BorrowRequest.findAll = async () => [
    {
      request_id: 1,
      book_id: 101,
      status: "Approved",
      pickup_deadline: new Date("2026-10-29T12:00:00.000Z"),
      student: { user: { user_id: 1, first_name: "Alex", last_name: "Late" }, student_number: "S1" },
      book: { title: "Later book" },
    },
    {
      request_id: 2,
      book_id: 102,
      status: "Approved",
      pickup_deadline: new Date("2026-10-27T12:00:00.000Z"),
      student: { user: { user_id: 2, first_name: "Sam", last_name: "Early" }, student_number: "S2" },
      book: { title: "Earlier book" },
    },
  ];
  BorrowedBook.findAll = async () => [];
  Reservation.findAll = async () => [];

  try {
    const result = await getBooksToReleaseList();
    assert.deepEqual(result.map((entry) => entry.requestId), ["2", "1"]);
  } finally {
    BorrowRequest.findAll = originalBorrowRequestFindAll;
    BorrowedBook.findAll = originalBorrowedBookFindAll;
    Reservation.findAll = originalReservationFindAll;
  }
});