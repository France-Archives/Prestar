# Prestar API Reference

Base URL: `http://localhost:<PORT>/api` (`PORT` defaults to 3000).

This file lists every route the server mounts (see `Server/app.js` and `Server/routes/`), who may call it, and what it is for. For exact request and response fields, read the route's validator (`Server/validators/`) and controller (`Server/controllers/`).

## Conventions

- **Authentication.** `POST /api/auth/login` sets an HTTP-only cookie, `auth_token` (a JWT valid for 6 hours). The server also accepts `Authorization: Bearer <token>`. The cookie is `Secure` only when `NODE_ENV=production`.
- **Session checks.** Every authenticated request reloads the user. A token is refused if the account cannot sign in (see below) or if its `token_version` is out of date (a password reset bumps it, which signs out every older session).
- **Who can sign in.** Active accounts. Students whose account is deactivated (Inactive) or suspended can also sign in (and reset their password) on purpose, to see why they can't borrow; the borrowing checks refuse them. Staff accounts must be Active.
- **Login lockout.** Five failed logins lock the account for 15 minutes. Unknown, inactive staff, locked and wrong-password logins all get the same 401.
- **Permissions.** "Login" in the tables below means any signed-in user. Otherwise the user needs at least one of the listed permissions (see [Access control](#access-control)). Missing login: 401. Missing permission: 403.
- **Responses.** Successful responses are JSON, usually `{ data, meta? }`. Errors are `{ error }`; business-rule errors from the circulation services also carry `code`, `message` and sometimes `reasons: [{ code, message }]`.
- **Aliases.** Some routes have older aliases that call the same handler. They are listed in the "Also" column.

## Access control

Authorization is role-based and stored in the database (`migrations/20261203_rbac.sql`): tables `roles`, `permissions`, `role_permissions` and `user_roles`. A user can hold several roles; their permissions are the union. `users.role` is only the account type (Student, Librarian, Admin), which picks the profile table and home page. Routes check permissions with `requirePermission(...)`, never role names.

### The 14 permissions

| Permission | Grants |
|---|---|
| `STUDENT_SELF` | Borrow, reserve, renew, upload a COR, see own records |
| `CIRCULATION` | Desk work: requests, handover, returns, lost books, reservations, renewals, staff dashboard |
| `COR_REVIEW` | COR queue, approve or reject, view COR images |
| `FINE_PAYMENT` | Fines list, payment history, record cash payments |
| `FINE_WAIVE` | Waive fines, void payments |
| `CATALOG_MANAGE` | Add and edit books, copies, categories and authors; archive books; withdraw copies |
| `SHELF_MANAGE` | Add, rename and delete shelves; move copies between shelves |
| `USER_MANAGE` | User list, create staff accounts, assign roles, account status, suspensions |
| `ROLE_MANAGE` | Create, edit and delete roles |
| `TERM_MANAGE` | Create and edit academic terms |
| `SETTINGS_MANAGE` | System settings (borrowing limits) |
| `REPORTS_VIEW` | Admin dashboard and reports |
| `AUDIT_VIEW` | Audit log |
| `NOTIFY_BROADCAST` | See all notifications, send announcements |

### Default roles

| Role code | Name | Permissions | Editable |
|---|---|---|---|
| `STUDENT` | Student | `STUDENT_SELF` | No (system role) |
| `LIBRARIAN_CIRCULATION` | Librarian – Circulation | `CIRCULATION`, `COR_REVIEW`, `FINE_PAYMENT`, `SHELF_MANAGE` | Yes |
| `LIBRARIAN_FULL` | Librarian – Everything | the above plus `CATALOG_MANAGE` | Yes |
| `ADMIN` | Administrator | every permission except `STUDENT_SELF` | No (system role) |

- New accounts get the default role for their type unless `roles: [codes]` is sent: Student → `STUDENT`, Librarian → `LIBRARIAN_CIRCULATION`, Admin → `ADMIN`. (The migration itself gave librarians that already existed `LIBRARIAN_FULL`.)
- System roles cannot be edited or deleted. A role still assigned to a user cannot be deleted. The last administrator cannot lose the `ADMIN` role.
- `GET /api/auth/me` returns the user's `roles: [{ id, code, name }]` and `permissions: [codes]`.

## Endpoints

### Auth and account

| Method | Path | Access | Also | Purpose |
|---|---|---|---|---|
| POST | /api/auth/signup | Public, rate limited | /api/auth/register | Start student signup. Needs a `@wmsu.edu.ph` email and accepted terms and privacy policy. Emails a 6-digit code. |
| POST | /api/auth/signup/verify-otp | Public, rate limited | | Verify the code and create the Active student account |
| POST | /api/auth/signup/resend-otp | Public, rate limited | | Send a new code (2-minute cooldown, limited resends) |
| POST | /api/auth/login | Public, rate limited | | Sign in; sets the `auth_token` cookie |
| POST | /api/auth/logout | Public | | Clear the cookie |
| GET | /api/auth/me | Login | | Current user, profile, roles and permissions. `accountTypes` lists every type held (`STUDENT`, `LIBRARIAN`, `ADMIN`); `role` is the primary one. `accountStatus` is `ACTIVE`, `SUSPENDED` or `DISABLED` (Inactive); `suspension` is the student's active suspension `{ reason, startDate, endDate }` (`endDate` null until lifted) or null |
| GET | /api/me/librarian-application | Login | | The caller's latest librarian application `{ data: { id, status, note, submittedAt, reviewReason, approvedRoleCode } | null }` |
| POST | /api/me/librarian-application | STUDENT_SELF | | Apply for librarian access with optional `{ note }` (max 500). 201 `{ data }`; 403 not a student, 409 already a librarian or already Pending. Admins are notified |
| PATCH | /api/auth/me | Login | /api/auth/profile | Update own profile |
| POST | /api/auth/me/avatar | Login | | Upload a profile photo (multipart field `avatar`, JPEG/PNG/WebP, max 2 MB). Stored on Google Drive (`Prestar/Avatars`); replaces and deletes the old one. Returns `avatarUrl`. 503 when Drive is unavailable |
| DELETE | /api/auth/me/avatar | Login | | Remove the profile photo |
| GET | /api/auth/avatar/:userId | Login | | The user's profile photo, streamed from Drive; 404 when there is none. `avatarUrl` in `/auth/me` points here |
| POST | /api/auth/forgot-password | Public, rate limited | | Email a password reset code |
| POST | /api/auth/reset-password | Public, rate limited | | Set a new password with the emailed code; signs out every older session |
| POST | /api/otp/request | Public, rate limited | | Request an email verification code |
| POST | /api/otp/verify | Public, rate limited | | Verify that code |
| GET | /api/colleges | Public | | Colleges and their courses, for the signup form |

### Reading interests and recommendations

| Method | Path | Access | Also | Purpose |
|---|---|---|---|---|
| GET | /api/interests | Login | | Interest options |
| GET | /api/me/interests | Login | /api/interests/mine, /api/interests/me | Own interests |
| PUT | /api/me/interests | Login | POST on the same paths | Replace own interests |
| GET | /api/me/recommended-books | Login | /api/interests/recommended | Books matching own interests |

### Books and catalog

| Method | Path | Access | Also | Purpose |
|---|---|---|---|---|
| GET | /api/books | Login | /api/books/category/:id, /api/categories/:id/books | Search active books (`search`, `category`, `page`, `limit`) |
| GET | /api/books/top | Login | | Most borrowed books |
| GET | /api/books/archived | CATALOG_MANAGE | | Archived books |
| GET | /api/books/:id | Login | | Book details |
| GET | /api/books/:id/cover | Public | | The book's cover image, streamed from Google Drive (404 if the book has no Drive cover) |
| GET | /api/books/:id/copies | Login | /api/shelf-locator/books/:bookId/copies | Copies of a book |
| POST | /api/books | CATALOG_MANAGE | | Create a book; optional cover image (multipart, JPEG/PNG/WebP, 5 MB). A cover link in the request must be an http(s) URL or this API's own cover URL. `coverImageUrl` in responses may be an API URL (`/api/books/:id/cover?v=...`, prefixed with `SERVER_PUBLIC_URL` when set). |
| PATCH | /api/books/:id | CATALOG_MANAGE | PUT | Edit a book, or archive/restore it (`isArchived`). A title with active loans, pickups or reservations cannot be archived. |
| POST | /api/books/:id/copies | CATALOG_MANAGE | | Add 1 to 50 copies (`count`, `condition`, `shelfLocation` from the shelf list); accession numbers are generated |
| PATCH | /api/books/copies/:copyId/status | CATALOG_MANAGE | | Set a copy to Available, Maintenance or Withdrawn, and/or its condition (Good, Damaged). Reserved, Borrowed and Withdrawn copies are locked; withdrawal is permanent. A copy made Available is offered to the reservation queue. |
| PATCH | /api/books/copies/:copyId/shelf-location | SHELF_MANAGE | /api/books/copies/:copyId | Move a copy |
| PATCH | /api/books/:id/shelf-location | SHELF_MANAGE | | Move every copy of a book |
| GET | /api/categories | Login | | Categories |
| POST | /api/categories | CATALOG_MANAGE | | Create a category |
| PATCH | /api/categories/:id | CATALOG_MANAGE | | Rename a category |
| DELETE | /api/categories/:id | CATALOG_MANAGE | | Delete a category; 409 while any book (archived included) uses it |
| GET | /api/authors | Login | | Authors |
| POST | /api/authors | CATALOG_MANAGE | | Create an author |
| PATCH | /api/authors/:id | CATALOG_MANAGE | | Edit an author |
| DELETE | /api/authors/:id | CATALOG_MANAGE | | Delete an author; 409 while any book (archived included) uses it |

### Shelf locator

Mounted at both `/api/shelf-locator` and `/api/shelf-locations`.

Every endpoint that sets a copy's shelf (the moves below, adding copies, and `shelfLocation` on a return) accepts only a name from the shelf list, matched ignoring case and saved with the list's spelling; anything else is 400 "Choose a shelf from the list.". An empty value or null clears the shelf. Shelf changes are written to the audit log (`SHELF_ADDED`, `SHELF_RENAMED`, `SHELF_DELETED`).

| Method | Path | Access | Also | Purpose |
|---|---|---|---|---|
| GET | /api/shelf-locator | Login | /copies | Search copies by shelf, title or accession number |
| GET | /api/shelf-locator/books | Login | | Search books with their copies grouped |
| GET | /api/shelf-locator/shelves | Login | | The shelf list, empty shelves included: `{ shelves, data, totalShelves, unassigned }`; each shelf is `{ id, name, shelfLocation, totalCopies, availableCopies, distinctTitles }` |
| POST | /api/shelf-locator/shelves | SHELF_MANAGE | | Add a shelf (`name`, 1 to 100 chars, unique ignoring case). 201 `{ data: { id, name, copyCount: 0 } }`; 409 on a duplicate |
| PATCH | /api/shelf-locator/shelves/:id | SHELF_MANAGE | | Rename a shelf; every copy on it moves to the new name in the same transaction. 200 `{ data: { id, name, copyCount } }`; 409 on a duplicate, 404 unknown |
| DELETE | /api/shelf-locator/shelves/:id | SHELF_MANAGE | | Delete an empty shelf. 204; 409 "Move the N copies off this shelf first."; 404 unknown |
| GET | /api/shelf-locator/books/:bookId/copies | Login | /books/:id/copies | Copies of a book |
| PATCH | /api/shelf-locator/copies/:copyId | SHELF_MANAGE | PUT | Move a copy |
| PATCH | /api/shelf-locator/books/:bookId | SHELF_MANAGE | | Move every copy of a book |
| PATCH | /api/shelf-locator/bulk | SHELF_MANAGE | POST | Move several copies |

### Borrow requests

Mounted at both `/api/borrow-requests` and `/api/borrowing-requests`.

A request that passes every check is approved at once, a copy is reserved, and the student has `PICKUP_HOLD_DAYS` to collect it. Checks: active account, no active suspension, an approved COR for the Active term, no unpaid fines, no loan more than `OVERDUE_GRACE_DAYS` overdue, a borrowable copy, and the `MAX_ACTIVE_COMMITMENTS` / `MAX_ACTIVE_SAME_TITLE` limits.

| Method | Path | Access | Also | Purpose |
|---|---|---|---|---|
| POST | /api/borrow-requests | STUDENT_SELF | | Request a book (`bookId`, `requestedDays`) |
| GET | /api/borrow-requests/mine | STUDENT_SELF | | Own requests |
| POST | /api/borrow-requests/:id/cancel | STUDENT_SELF | | Cancel own request |
| GET | /api/borrow-requests | CIRCULATION | | Staff request list, newest first. `status` is a comma list (default `Pending`; unknown value = 400), `search` (student name or number, book title, copy code), `id`, `page`, `limit` (max 50). Returns `{ requests, pagination: { total, page, limit, totalPages } }`; `total` counts the filtered rows. Each request carries `copy` and `borrowId` when a loan holds a copy |
| POST | /api/borrow-requests/:id/staff-cancel | CIRCULATION | | Cancel a Pending or Approved request with a `reason`; the student is notified |
| GET | /api/borrow-requests/:id/available-copies | CIRCULATION | | Copies that could fill the request |
| POST | /api/borrow-requests/:id/review | CIRCULATION | | Approve or reject a pending request |
| POST | /api/borrow-requests/:id/approve | CIRCULATION | | Approve a pending request |
| POST | /api/borrow-requests/:id/reject | CIRCULATION | | Reject a pending request |
| GET | /api/borrow-requests/:id/pickup-check | CIRCULATION | | Eligibility and copy details before handover |
| POST | /api/borrow-requests/batch-handover | CIRCULATION | | Hand over several of ONE student's books. Body `{ items: [{ requestId, copyBarcode }] }` (1-10, distinct, barcode required). Each item goes through the normal pickup on its own, so one failure does not stop the others. Returns `{ data: { results: [{ requestId, ok: true, loan } \| { requestId, ok: false, code, message }], released, failed } }`. 400 bad shape, 422 `BATCH_MIXED_STUDENTS` (nothing released) |
| POST | /api/borrow-requests/:id/confirm-handover | CIRCULATION | /:id/pickup | Hand the book over (optional barcode check). After the pickup deadline this returns 409 `PICKUP_EXPIRED` and the reservation stays expired. |
| POST | /api/borrow-requests/:id/reject-handover | CIRCULATION | | Refuse the handover (`reason_code` and/or `reason`) |

### Loans (borrowed books)

Mounted at both `/api/borrowed-books` and `/api/staff/loans`.

| Method | Path | Access | Also | Purpose |
|---|---|---|---|---|
| GET | /api/borrowed-books/mine | STUDENT_SELF | | Own loans |
| POST | /api/borrowed-books/:id/renew | STUDENT_SELF | /api/renewals/loan/:loanId | Renew own loan (extends from the current due date; refused when overdue or past `RENEWAL_LIMIT`) |
| GET | /api/borrowed-books | CIRCULATION | | Loans, newest first. `status` is a comma list (`Reserved,Borrowed,Returned,Lost,Cancelled`; unknown value = 400), `search` (student name or number, book title, copy code), `page`, `limit` (max 50). Returns `{ loans, pagination: { total, page, limit, totalPages } }` |
| GET | /api/borrowed-books/:id | CIRCULATION | | Loan details |
| GET | /api/borrowed-books/:id/pickup-check | CIRCULATION | | Eligibility and copy details before handover |
| POST | /api/borrowed-books/:id/pickup | CIRCULATION | | Hand over a reserved loan (same rules as confirm-handover) |
| POST | /api/borrowed-books/:id/reject-pickup | CIRCULATION | /:id/reject | Refuse the handover |
| POST | /api/borrowed-books/:id/return | CIRCULATION | | Receive a return (`condition`: NEW, GOOD, FAIR, DAMAGED or UNUSABLE; optional `notes`, `fineType`, `fineAmount`). A DAMAGED or UNUSABLE return with a `fineType` charges `fineAmount`, or else the `DAMAGE_FINE_MINOR` / `DAMAGE_FINE_MAJOR` setting |
| POST | /api/borrowed-books/:id/mark-lost | CIRCULATION or STUDENT_SELF | /:id/report-lost | Mark a loan lost and charge the book's price, or `LOST_BOOK_FINE_DEFAULT` when it has none. Students may only report their own loans. |

### Renewals

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /api/renewals/mine | STUDENT_SELF | Own renewals |
| GET | /api/renewals | CIRCULATION | All renewals |
| GET | /api/renewals/loan/:loanId | Login (own loan, or staff) | Renewals of one loan |
| POST | /api/renewals/loan/:loanId | STUDENT_SELF | Renew own loan |

### Reservations (waiting queue)

When no copy is free, a student can join a first-come queue for the title. When a copy comes back, the next student gets an Approved request held for `RESERVATION_HOLD_DAYS`.

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | /api/reservations | STUDENT_SELF | Join the queue (`bookId`, `requestedDays`) |
| GET | /api/reservations/mine | STUDENT_SELF | Own reservations |
| POST | /api/reservations/:id/cancel | STUDENT_SELF | Leave the queue |
| GET | /api/reservations | CIRCULATION | Every queue |

### Fines and payments

Mounted at both `/api/fines` and `/api/penalties`. Payments are cash, recorded by staff.

| Method | Path | Access | Also | Purpose |
|---|---|---|---|---|
| GET | /api/me/fines | Login | /api/me/penalties, /api/fines/my | Own fines. Also returns `onlinePayment` (`enabled`, `feePercent`, `feeFixed`). Each fine has `paymentMethod` (`Cash`, `Online` or null) and `onlinePending`; Unpaid fines also have `onlineFee` and `onlineTotal`. Opening this page confirms any online payment that finished without a webhook. |
| POST | /api/fines/:id/pay-online | STUDENT_SELF | /api/penalties/:id/pay-online | Open (or reuse) a Xendit checkout for the student's own fine. 200 `{ checkoutUrl, paymentId, amount, fee, total, expiresAt }`. 400 bad id, 404 not found or not yours, 409 already paid or waived, 502 Xendit unreachable, 503 online payment unavailable. |
| POST | /api/payments/xendit/webhook | Callback token | | Xendit webhook (`x-callback-token` header must equal `XENDIT_WEBHOOK_TOKEN`, else 401). The session is re-fetched from Xendit before anything changes. 200 `{ ok }` or `{ ignored }`, 400 no session id, 502 Xendit unreachable (Xendit retries). |
| GET | /api/fines | FINE_PAYMENT | | All fines |
| GET | /api/fines/payments | FINE_PAYMENT | | Payment history: completed and voided payments (`paymentMethod`, `feeAmount`, `paymentStatus`, plus `voidedAt`, `voidedByName`, `voidReason` when voided) |
| POST | /api/fines/:id/payments | FINE_PAYMENT | | Record a cash payment |
| POST | /api/fines/:id/waive | FINE_WAIVE | | Waive a fine |
| POST | /api/fines/payments/:paymentId/void | FINE_WAIVE | | Void a completed payment recorded by mistake (required `reason`, up to 2000 characters). The payment stays in the history as `Voided` (with `voidedAt`, `voidedByName`, `voidReason`), its fine is `Unpaid` again and the student is notified. 404 unknown payment, 409 not Completed, 422 missing reason. A voided payment's receipt number can be used again. |

### Academic terms and COR verification

There is at most one Active term. A student needs an approved COR (certificate of registration) for the Active term to borrow. CORs are uploaded as an image (multipart field `file`, or a base64 data URL in `image`; JPEG, PNG or WebP, 10 MB) and stored under `Server/storage/cor/`. Uploading fails with 409 when there is no Active term.

| Method | Path | Access | Also | Purpose |
|---|---|---|---|---|
| GET | /api/academic-terms | Login | | Terms |
| GET | /api/academic-terms/:id | Login | | One term |
| POST | /api/academic-terms | TERM_MANAGE | /api/admin/academic-terms | Create a term |
| PATCH | /api/academic-terms/:id | TERM_MANAGE | PUT; /api/admin/academic-terms/:id | Edit a term |
| GET | /api/admin/academic-terms | TERM_MANAGE | | Terms (admin view) |
| GET | /api/admin/academic-terms/:id | TERM_MANAGE | | One term (admin view) |
| POST | /api/me/verifications | STUDENT_SELF | POST /api/verifications | Upload own COR |
| GET | /api/me/verifications | Login | /api/verifications/me | Own CORs |
| GET | /api/me/verifications/:id | Login | /api/verifications/me/:id | One own COR |
| GET | /api/me/verifications/:id/document | Login | | Own COR image |
| GET | /api/staff/verifications | COR_REVIEW | /api/librarian/…, /api/admin/…, GET /api/verifications | COR review queue |
| GET | /api/staff/verifications/:id | COR_REVIEW | same prefixes | One COR |
| POST | /api/staff/verifications/:id/approve | COR_REVIEW | same prefixes | Approve |
| POST | /api/staff/verifications/:id/reject | COR_REVIEW | same prefixes | Reject (with a reason) |
| GET | /api/staff/verifications/:id/document | COR_REVIEW | same prefixes | COR image |

### Dashboards

| Method | Path | Access | Also | Purpose |
|---|---|---|---|---|
| GET | /api/me/dashboard | STUDENT_SELF | /api/student-dashboard | Student dashboard. Includes `accountStatus` (`ACTIVE`, `SUSPENDED` or `DISABLED`) and `suspension` (`{ reason, startDate, endDate }` or null), as in `/api/auth/me` |
| GET | /api/me/desk-code | STUDENT_SELF | | A signed QR code for the caller's own books (there is no per-student code). Exactly one query: `?requests=12,15` (pickup: 1-10 distinct ids, each the caller's own `Approved` request) or `?loans=5,6` (return: 1-10 distinct borrowed_books ids, each the caller's own loan with status `Borrowed`). No query, both, bad or duplicate ids -> 400; not the caller's or wrong status -> 400 `One of the books is not ready for pickup.` / `One of the books is not on loan to you.`. Returns `{ data: { code, refreshAt } }`; the code is `<user>-<MAC6>-<P or R>-<id>-<id>...` (P = pickup, R = return, ids sorted, base32), e.g. `3F-K7P4QX-P-C-F`, signed over user, kind and ids, valid 5-10 minutes; `refreshAt` (ISO) is when to fetch a new one |
| GET | /api/staff/dashboard | CIRCULATION | | Desk dashboard |
| GET | /api/staff/books-to-release | CIRCULATION | | Approved requests waiting for pickup |
| GET | /api/staff/students | CIRCULATION | | Student lookup |
| GET | /api/staff/desk-code/:code | CIRCULATION | | Resolves a book code (typed or scanned; case, spaces, dash and O/0 I/L/1 mix-ups are forgiven) to `{ data: { id, studentNumber, firstName, lastName, program, email, accountStatus, kind, requestIds, loanIds } }`. `kind` is `PICKUP` (then `requestIds` is the string ids in the code, `loanIds` is `null`) or `RETURN` (`loanIds` set, `requestIds` `null`). 404 `{ error, code: "DESK_CODE_INVALID" }` if the code is invalid, expired, edited, a plain per-student code, or not a student's |
| GET | /api/staff/students/:studentId/penalty-check | CIRCULATION | | A student's fines and borrowing eligibility |

### Notifications

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /api/notifications | Login | Own notifications (`page`, `pageSize`, `unreadOnly`) |
| GET | /api/notifications/unread-count | Login | Unread count |
| POST | /api/notifications/:id/read | Login | Mark one read |
| POST | /api/notifications/read-all | Login | Mark all read |
| GET | /api/admin/notifications | NOTIFY_BROADCAST | Every notification (`page`, `pageSize`, `type`, `search`) |
| POST | /api/admin/notifications/broadcast | NOTIFY_BROADCAST | Send `{ audience: ALL_STUDENTS \| ALL_STAFF \| EVERYONE, title, message }` |

### Users, roles and suspensions

| Method | Path | Access | Also | Purpose |
|---|---|---|---|---|
| GET | /api/admin/users | USER_MANAGE | /api/users | Users with their roles |
| GET | /api/admin/librarian-applications | USER_MANAGE | | Applications with applicant `firstName`, `lastName`, `email`, `studentNumber`, `note`, newest first (`status` Pending/Approved/Rejected/all, default Pending; `page`, `pageSize`) as `{ data, meta }` |
| POST | /api/admin/librarian-applications/:id/approve | USER_MANAGE | | Approve a Pending application with `{ roleCode }` (`LIBRARIAN_CIRCULATION` or `LIBRARIAN_FULL`): adds that role and a `librarians` row (auto employee number `LIB-000123`) to the applicant, who keeps the student role; notifies and emails them. Returns `{ data, emailSent }` |
| POST | /api/admin/librarian-applications/:id/reject | USER_MANAGE | | Reject a Pending application with `{ reason }` (1-500 chars); emails the reason. Returns `{ data, emailSent }` |
| PATCH | /api/admin/users/:id/status | USER_MANAGE | PUT | Set account status (`ACTIVE`, `SUSPENDED` or `DISABLED`) with a `reason`; not on your own account |
| PUT | /api/admin/users/:id/roles | USER_MANAGE | | Replace a user's roles (`{ roles: [codes] }`) |
| POST | /api/admin/librarians | USER_MANAGE | /api/admin/create-librarian | Create a librarian (optional `roles`) |
| POST | /api/admin/admins | USER_MANAGE | /api/admin/create-admin | Create an administrator (optional `roles`) |
| GET | /api/admin/students/:studentId | USER_MANAGE | | Student details |
| GET | /api/admin/permissions | ROLE_MANAGE or USER_MANAGE | | The permission list |
| GET | /api/admin/roles | ROLE_MANAGE or USER_MANAGE | | Roles with permissions and user counts |
| POST | /api/admin/roles | ROLE_MANAGE | | Create a role (`name`, `description`, `permissions`) |
| PATCH | /api/admin/roles/:id | ROLE_MANAGE | | Edit a role; 409 for system roles |
| DELETE | /api/admin/roles/:id | ROLE_MANAGE | | Delete a role; 409 if system or still assigned |
| POST | /api/admin/users/:id/suspensions | USER_MANAGE | | Suspend a student (`reason`, optional `endDate` YYYY-MM-DD, inclusive) |
| GET | /api/admin/users/:id/suspensions | USER_MANAGE | | A student's suspensions, newest first |
| GET | /api/admin/suspensions | USER_MANAGE | | Every Active suspension |
| POST | /api/admin/suspensions/:id/lift | USER_MANAGE | | Lift a suspension (optional `remarks`) |

**Suspensions.** While a suspension is Active, the student cannot borrow, reserve or renew (`ACTIVE_SUSPENSION`, message e.g. "Your account is suspended until Jan 15, 2027: <reason>." or "… until the library lifts it: <reason>."). A deactivated (Inactive) student gets `USER_NOT_ACTIVE`, "Your account is deactivated. Contact the library." A student can have one Active suspension at a time (409 otherwise). A suspension with no end date lasts until lifted. Once its end date has passed it becomes Expired, either through the housekeeping job or the next create or list call. Creating, lifting and expiry are written to the audit log and notify the student.

### Settings, reports and audit log

| Method | Path | Access | Also | Purpose |
|---|---|---|---|---|
| GET | /api/admin/settings | SETTINGS_MANAGE | | Editable settings with value, range and last change |
| PATCH | /api/admin/settings/:key | SETTINGS_MANAGE | | Set `{ value }`; 404 unknown key, 422 out of range |
| GET | /api/admin/dashboard | REPORTS_VIEW | | Admin dashboard |
| GET | /api/admin/reports/borrowing | REPORTS_VIEW | | Borrowing report (`from`, `to`) |
| GET | /api/admin/reports/overdue | REPORTS_VIEW | | Overdue report |
| GET | /api/admin/reports/fines | REPORTS_VIEW | | Fines report |
| GET | /api/admin/reports/popular-books | REPORTS_VIEW | | Most borrowed books (`from`, `to`, `limit` 1–50) |
| GET | /api/admin/audit-logs | AUDIT_VIEW | /api/audit-logs | Audit log |

**Settings.** Saved values live in `system_settings` (`migrations/20261206_system_settings.sql`); a missing row means the default below, which an environment variable of the name in brackets can override. A change applies at once in the process that saved it and within 15 minutes in other server processes. Every change is audited.

| Key | Range | Default | Meaning |
|---|---|---|---|
| `MAX_ACTIVE_COMMITMENTS` | 1–50 | 10 (`MAX_ACTIVE_BORROWS`) | Requests, loans and reservations a student may have at once |
| `MAX_ACTIVE_SAME_TITLE` | 1–10 | 2 (`MAX_COPIES_PER_BOOK`) | Same, for one title |
| `PICKUP_HOLD_DAYS` | 1–14 | 3 (`PICKUP_WINDOW_DAYS`) | Days an approved request is held for pickup |
| `RESERVATION_HOLD_DAYS` | 1–14 | 3 | Days an offered copy is held for the next student in the queue |
| `OVERDUE_GRACE_DAYS` | 0–14 | 3 | Borrowing and renewal are blocked once a loan is more than this many days overdue |
| `RENEWAL_LIMIT` | 0–5 | 1 | Renewals per loan |
| `LOST_BOOK_FINE_DEFAULT` | 1–100000 | 500 | Lost-book fine in pesos when the book has no price |
| `DAMAGE_FINE_MINOR` | 1–100000 | 100 | Fine in pesos for a copy returned with minor damage (`fineType` DAMAGE_MINOR) |
| `DAMAGE_FINE_MAJOR` | 1–100000 | 200 | Fine in pesos for a copy returned with major damage (`fineType` DAMAGE_MAJOR) |
| `ONLINE_FEE_PERCENT` | 0–20 | 3 | Percent added on top of a fine paid online |
| `ONLINE_FEE_FIXED` | 0–500 | 10 | Fixed pesos added on top of a fine paid online |

`MAX_REQUEST_DAYS` (60) and `DEFAULT_LOAN_DAYS` (7) can be set only through the environment.

## Housekeeping job

`server.js` runs a housekeeping pass at start-up and then every 15 minutes, so time-based changes happen even when nobody calls the API. Each step runs even if another fails:

1. Reload saved settings (picks up changes made by other server processes).
2. Expire approved requests whose pickup deadline has passed (including copies offered from the reservation queue), free their copies and offer them to the next student in the queue.
3. Expire approved CORs whose validity date has passed.
4. Send due-soon notices (at most once per loan per due date, so a renewed loan gets one for its new date) and overdue notices (at most once per loan).
5. Mark suspensions whose end date has passed as Expired and notify the student.

Several of these also run on demand: for example, borrow and pickup calls expire stale pickups first. The server also clears expired email codes on its own timer.
