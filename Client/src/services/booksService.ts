import type {
  AuthorSummary,
  BookCopy,
  BookCopyStatus,
  BookDetail,
  BookListParams,
  BookSummary,
  CategorySummary,
  CopyCondition,
  CreateBookRequest,
  CreateCopyRequest,
  Paginated,
  SaveAuthorRequest,
  SaveCategoryRequest,
  StaffCopyRow,
  UpdateBookRequest,
  UpdateCopyRequest,
  UUID,
} from "@/types";
import { ApiError, fail, toApiError } from "@/utils/errors";
import { apiClient, apiGet, apiGetPage, apiPatch, apiPost } from "./apiClient";

export interface ShelfCopy {
  id: UUID;
  bookId: UUID;
  accessionNo: string;
  barcode: string;
  shelfLocation: string | null;
  conditionStatus: string;
  status: string;
  book: {
    title: string;
    isbn: string | null;
    coverImageUrl: string | null;
    publisher: string | null;
    category: string | null;
    author: string;
  };
  activeLoan: { borrowerName: string | null; studentNumber?: string | null; dueDate: string | null } | null;
}

export interface ShelfSummary {
  id: string | null;
  shelfLocation: string | null;
  name: string;
  totalCopies: number;
  availableCopies: number;
  distinctTitles: number;
}

export interface ShelfListResult {
  data: ShelfCopy[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
}

export interface ShelfOverview {
  shelves: ShelfSummary[];
  totalShelves: number;
  unassigned: ShelfSummary;
}

function unwrapLive<T>(value: unknown): T {
  if (isRecord(value) && "data" in value
    && !["copies", "books", "shelves", "copy", "updatedCount", "totalCopies"].some((key) => key in value)) {
    return value.data as T;
  }
  return value as T;
}

function mapShelfCopy(value: unknown): ShelfCopy {
  if (!isRecord(value) || !positiveId(value.id ?? value.copyId)
    || !positiveId(value.bookId) || typeof value.accessionNo !== "string"
    || typeof value.status !== "string" || typeof value.conditionStatus !== "string"
    || !isRecord(value.book) || typeof value.book.title !== "string") {
    throw new ApiError("UNKNOWN", "The Server returned an invalid shelf copy.");
  }
  const book = value.book;
  const author = typeof book.author === "string"
    ? book.author
    : isRecord(book.authorDetails) && typeof book.authorDetails.name === "string"
      ? book.authorDetails.name
      : "";
  let activeLoan: ShelfCopy["activeLoan"] = null;
  if (value.activeLoan !== null && value.activeLoan !== undefined) {
    if (!isRecord(value.activeLoan)) throw new ApiError("UNKNOWN", "The Server returned an invalid active loan.");
    const borrower = value.activeLoan.borrowerName ?? value.activeLoan.studentName ?? value.activeLoan.borrower;
    const dueDate = value.activeLoan.dueDate ?? value.activeLoan.dueAt;
    activeLoan = {
      borrowerName: typeof borrower === "string"
        ? borrower
        : isRecord(borrower) && typeof borrower.name === "string"
          ? borrower.name
          : isRecord(value.activeLoan.student) && typeof value.activeLoan.student.name === "string"
            ? value.activeLoan.student.name
            : null,
      studentNumber: typeof value.activeLoan.studentNumber === "string" ? value.activeLoan.studentNumber : null,
      dueDate: typeof dueDate === "string" ? dueDate : null,
    };
  }
  return {
    id: String(value.id ?? value.copyId),
    bookId: String(value.bookId),
    accessionNo: String(value.accessionNo),
    barcode: typeof value.barcode === "string" ? value.barcode : String(value.accessionNo),
    shelfLocation: typeof value.shelfLocation === "string" && value.shelfLocation ? value.shelfLocation : null,
    conditionStatus: String(value.conditionStatus),
    status: String(value.status),
    book: {
      title: String(book.title),
      isbn: typeof book.isbn === "string" ? book.isbn : null,
      coverImageUrl: typeof book.coverImageUrl === "string" ? book.coverImageUrl : null,
      publisher: typeof book.publisher === "string" ? book.publisher : null,
      category: isRecord(book.category) && typeof book.category.name === "string" ? book.category.name : null,
      author,
    },
    activeLoan,
  };
}

function mapShelfSummary(value: unknown): ShelfSummary {
  if (!isRecord(value)
    || !(typeof value.shelfLocation === "string" || value.shelfLocation === null)
    || typeof value.name !== "string"
    || !["totalCopies", "availableCopies", "distinctTitles"].every((key) => Number.isSafeInteger(value[key]) && Number(value[key]) >= 0)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid shelf summary.");
  }
  return {
    id: typeof value.id === "number" || typeof value.id === "string" ? String(value.id) : null,
    shelfLocation: typeof value.shelfLocation === "string" ? value.shelfLocation : null,
    name: value.name,
    totalCopies: Number(value.totalCopies),
    availableCopies: Number(value.availableCopies),
    distinctTitles: Number(value.distinctTitles),
  };
}

function mapShelfPagination(value: unknown): ShelfListResult["pagination"] {
  if (!isRecord(value)
    || !["total", "page", "limit", "totalPages"].every((key) => Number.isSafeInteger(value[key]) && Number(value[key]) >= 0)
    || Number(value.page) < 1 || Number(value.limit) < 1) {
    throw new ApiError("UNKNOWN", "The Server returned invalid shelf pagination.");
  }
  return {
    total: Number(value.total),
    page: Number(value.page),
    limit: Number(value.limit),
    totalPages: Number(value.totalPages),
  };
}

export async function listShelfLocator(params: {
  search?: string;
  shelfLocation?: string;
  status?: string;
  conditionStatus?: string;
  page?: number;
  limit?: number;
} = {}): Promise<ShelfListResult> {
  const page = params.page ?? 1;
  const limit = params.limit ?? 20;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    fail("VALIDATION_ERROR", "Page must be positive and shelf page size must be from 1 to 100.", 400);
  }
  try {
    const response = (await apiClient.get<unknown>("/shelf-locator", {
      params: {
        search: params.search || undefined,
        shelfLocation: params.shelfLocation || undefined,
        status: params.status || undefined,
        conditionStatus: params.conditionStatus || undefined,
        page,
        limit,
      },
    })).data;
    const body = unwrapLive<unknown>(response);
    if (!isRecord(body) || !Array.isArray(body.copies)) throw new ApiError("UNKNOWN", "The Server returned an invalid shelf-copy list.");
    return {
      data: body.copies.map(mapShelfCopy),
      pagination: mapShelfPagination(body.pagination),
    };
  } catch (error) {
    throw toApiError(error);
  }
}

export async function listShelfOverview(): Promise<ShelfOverview> {
  try {
    const response = (await apiClient.get<unknown>("/shelf-locator/shelves")).data;
    const body = unwrapLive<unknown>(response);
    if (!isRecord(body) || !Array.isArray(body.shelves) || !Number.isSafeInteger(body.totalShelves)) {
      throw new ApiError("UNKNOWN", "The Server returned an invalid shelf overview.");
    }
    return {
      shelves: body.shelves.map(mapShelfSummary),
      totalShelves: Number(body.totalShelves),
      unassigned: mapShelfSummary(body.unassigned),
    };
  } catch (error) {
    throw toApiError(error);
  }
}

export interface ShelfRecord { id: string; name: string; copyCount: number }

function mapShelfRecord(value: unknown): ShelfRecord {
  if (!isRecord(value) || !positiveId(value.id) || typeof value.name !== "string" || !Number.isSafeInteger(value.copyCount)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid shelf.");
  }
  return { id: String(value.id), name: value.name, copyCount: Number(value.copyCount) };
}

export async function createShelf(name: string): Promise<ShelfRecord> {
  if (!name.trim()) fail("VALIDATION_ERROR", "Enter a shelf name.", 422);
  try {
    return mapShelfRecord(await apiPost<unknown>("/shelf-locator/shelves", { name: name.trim() }));
  } catch (error) {
    throw toApiError(error);
  }
}

export async function renameShelf(id: string, name: string): Promise<ShelfRecord> {
  if (!name.trim()) fail("VALIDATION_ERROR", "Enter a shelf name.", 422);
  try {
    return mapShelfRecord(await apiPatch<unknown>(`/shelf-locator/shelves/${apiId(id, "Shelf id")}`, { name: name.trim() }));
  } catch (error) {
    throw toApiError(error);
  }
}

export async function deleteShelf(id: string): Promise<void> {
  try {
    await apiClient.delete(`/shelf-locator/shelves/${apiId(id, "Shelf id")}`);
  } catch (error) {
    throw toApiError(error);
  }
}

export async function getBookCopies(bookId: UUID): Promise<{ bookTitle: string; copies: ShelfCopy[]; totalCopies: number; availableCopies: number }> {
  try {
    const response = (await apiClient.get<unknown>(`/books/${apiId(bookId, "Book id")}/copies`)).data;
    const body = unwrapLive<unknown>(response);
    const liveBook = isRecord(body) ? body.book : undefined;
    if (!isRecord(body) || !isRecord(liveBook) || typeof liveBook.title !== "string" || !Array.isArray(body.copies)
      || !Number.isSafeInteger(body.totalCopies) || !Number.isSafeInteger(body.availableCopies)) {
      throw new ApiError("UNKNOWN", "The Server returned an invalid book-copy list.");
    }
    return {
      bookTitle: liveBook.title,
      copies: body.copies.map((copy) => mapShelfCopy({
        ...(isRecord(copy) ? copy : {}),
        bookId,
        book: {
          title: liveBook.title,
          isbn: liveBook.isbn,
          coverImageUrl: liveBook.coverImageUrl,
          publisher: liveBook.publisher,
          category: typeof liveBook.category === "string" ? { name: liveBook.category } : liveBook.category,
          author: liveBook.author,
        },
      })),
      totalCopies: Number(body.totalCopies),
      availableCopies: Number(body.availableCopies),
    };
  } catch (error) {
    throw toApiError(error);
  }
}

export async function updateCopyShelf(copyId: UUID, shelfLocation: string): Promise<void> {
  if (!shelfLocation.trim()) fail("VALIDATION_ERROR", "Choose a shelf location. To unassign a copy, use the Unassigned option if supported by your Server.", 422);
  try {
    const id = apiId(copyId, "Copy id");
    const response = (await apiClient.patch<unknown>(`/shelf-locator/copies/${id}`, { shelfLocation: shelfLocation.trim() })).data;
    const body = unwrapLive<unknown>(response);
    const updated = isRecord(body) ? body.copy : undefined;
    if (!isRecord(updated) || !positiveId(updated.id ?? updated.copyId)
      || typeof updated.accessionNo !== "string"
      || updated.shelfLocation !== shelfLocation.trim()
      || typeof updated.status !== "string"
      || typeof (updated.conditionStatus ?? updated.condition) !== "string") {
      throw new ApiError("UNKNOWN", "The Server returned an invalid copy update.");
    }
  } catch (error) {
    throw toApiError(error);
  }
}

export async function updateCopiesShelf(input: { copyIds?: UUID[]; bookId?: UUID; shelfLocation: string }): Promise<number> {
  if (!input.shelfLocation.trim()) fail("VALIDATION_ERROR", "Choose a shelf location.", 422);
  const hasCopyIds = Boolean(input.copyIds?.length);
  const hasBookId = input.bookId !== undefined;
  if (hasCopyIds === hasBookId) {
    fail("VALIDATION_ERROR", "Choose copies or a book to move.", 422);
  }
  try {
    const payload = {
      ...(input.copyIds ? { copyIds: input.copyIds.map((id) => apiId(id, "Copy id")) } : { bookId: apiId(input.bookId!, "Book id") }),
      shelfLocation: input.shelfLocation.trim(),
    };
    const response = (await apiClient.patch<unknown>("/shelf-locator/bulk", payload)).data;
    const body = unwrapLive<unknown>(response);
    if (!isRecord(body) || !Number.isSafeInteger(body.updatedCount) || Number(body.updatedCount) < 0) {
      throw new ApiError("UNKNOWN", "The Server returned an invalid bulk copy update.");
    }
    return Number(body.updatedCount);
  } catch (error) {
    throw toApiError(error);
  }
}

interface BackendBookRecord {
  id: number | string;
  title: string;
  isbn?: string | null;
  description?: string | null;
  publisher?: string | null;
  publicationYear?: number | null;
  language?: string | null;
  price?: string | null;
  coverImageUrl?: string | null;
  status?: string;
  isArchived?: boolean;
  author?: BackendAuthor | null;
  authors?: BackendAuthor[];
  category?: BackendBookCategory | null;
  availability?: BackendAvailability;
  availableCopies?: number;
}

interface BackendAuthor {
  id: number | string;
  name: string | null;
}

interface BackendBookCategory {
  id: number | string;
  name: string;
}

interface BackendAvailability {
  availableCopies: number;
  totalUsableCopies: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveId(value: unknown): value is number | string {
  return (typeof value === "number" && Number.isSafeInteger(value) && value > 0)
    || (typeof value === "string" && /^[1-9]\d*$/.test(value));
}

function mapBackendBook(value: unknown): BookDetail {
  if (!isRecord(value) || !positiveId(value.id) || typeof value.title !== "string" || !value.title.trim()) {
    throw new ApiError("UNKNOWN", "The Server returned a book with invalid fields.");
  }
  const availability = value.availability;
  if (!isRecord(availability)
    || typeof availability.availableCopies !== "number"
    || !Number.isSafeInteger(availability.availableCopies)
    || availability.availableCopies < 0
    || typeof availability.totalUsableCopies !== "number"
    || !Number.isSafeInteger(availability.totalUsableCopies)
    || availability.totalUsableCopies < availability.availableCopies) {
    throw new ApiError("UNKNOWN", "The Server returned a book with invalid availability.");
  }
  const authorValues = value.authors ?? (value.author ? [value.author] : []);
  if (!Array.isArray(authorValues)) {
    throw new ApiError("UNKNOWN", "The Server returned invalid book authors.");
  }
  const authors: BackendAuthor[] = authorValues.map((author) => {
    if (!isRecord(author) || !positiveId(author.id) || typeof author.name !== "string") {
      throw new ApiError("UNKNOWN", "The Server returned invalid book authors.");
    }
    return { id: author.id, name: author.name };
  });
  const category = value.category;
  let mappedCategory: BackendBookCategory | null = null;
  if (category !== null && category !== undefined) {
    if (!isRecord(category) || !positiveId(category.id) || typeof category.name !== "string") {
      throw new ApiError("UNKNOWN", "The Server returned an invalid book status.");
    }
    mappedCategory = { id: category.id, name: category.name };
  }
  if (value.isArchived !== undefined && typeof value.isArchived !== "boolean") {
    throw new ApiError("UNKNOWN", "The Server returned an invalid book status.");
  }
  if (value.price !== undefined && value.price !== null
    && (typeof value.price !== "string" || !Number.isFinite(Number(value.price)) || Number(value.price) < 0)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid book price.");
  }
  for (const field of ["isbn", "description", "publisher", "language", "coverImageUrl"] as const) {
    if (value[field] !== undefined && value[field] !== null && typeof value[field] !== "string") {
      throw new ApiError("UNKNOWN", `The Server returned an invalid book ${field}.`);
    }
  }
  if (value.publicationYear !== undefined && value.publicationYear !== null
    && (typeof value.publicationYear !== "number" || !Number.isInteger(value.publicationYear)
      || value.publicationYear < 1000 || value.publicationYear > 3000)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid book publication year.");
  }
  if (value.status !== undefined && value.status !== "Active" && value.status !== "Archived") {
    throw new ApiError("UNKNOWN", "The Server returned an invalid book status.");
  }
  if (typeof value.isArchived !== "boolean" && value.status !== "Active" && value.status !== "Archived") {
    throw new ApiError("UNKNOWN", "The Server returned a book without a status.");
  }
  if (typeof value.isArchived === "boolean" && value.status
    && value.isArchived !== (value.status === "Archived")) {
    throw new ApiError("UNKNOWN", "The Server returned inconsistent book status fields.");
  }

  const record: BackendBookRecord = {
    id: value.id,
    title: value.title,
    isbn: typeof value.isbn === "string" ? value.isbn : null,
    description: typeof value.description === "string" ? value.description : null,
    publisher: typeof value.publisher === "string" ? value.publisher : null,
    publicationYear: typeof value.publicationYear === "number" ? value.publicationYear : null,
    language: typeof value.language === "string" ? value.language : null,
    price: typeof value.price === "string" ? value.price : null,
    coverImageUrl: typeof value.coverImageUrl === "string" ? value.coverImageUrl : null,
    authors,
    category: mappedCategory,
    availability: {
      availableCopies: availability.availableCopies,
      totalUsableCopies: availability.totalUsableCopies,
    },
    isArchived: typeof value.isArchived === "boolean" ? value.isArchived : value.status === "Archived",
    status: typeof value.status === "string" ? value.status : undefined,
  };
  return { ...mapBackendBookSummary(record), publisher: record.publisher ?? null,
    publicationYear: record.publicationYear ?? null, language: record.language ?? null,
    price: record.price ?? null, isArchived: record.isArchived ?? false };
}

interface BackendCategoryOption {
  id?: string | number;
  categoryId?: string | number;
  category_id?: string | number;
  name?: string;
  category_name?: string;
  description?: string | null;
}

function mapBackendCategory(value: unknown): CategorySummary {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid category.");
  }
  const row = value as BackendCategoryOption;
  const id = row.id ?? row.categoryId ?? row.category_id;
  const name = row.name ?? row.category_name;
  if (!positiveId(id) || typeof name !== "string" || !name.trim()
    || (row.description !== undefined && row.description !== null && typeof row.description !== "string")) {
    throw new ApiError("UNKNOWN", "The Server returned a category without an ID or name.");
  }
  return {
    id: String(id),
    name,
    description: row.description ?? null,
  };
}

function mapBackendBookSummary(book: BackendBookRecord): BookSummary {
  const authors = book.authors ?? (book.author ? [book.author] : []);
  const availableCopies = Number(book.availability?.availableCopies ?? book.availableCopies ?? 0);
  return {
    id: String(book.id),
    title: book.title,
    isbn: book.isbn ?? null,
    description: book.description ?? null,
    category: book.category
      ? { id: String(book.category.id), name: book.category.name }
      : null,
    authors: authors.map((author) => ({ id: String(author.id), name: author.name ?? "" })),
    availability: {
      availableCopies,
      totalUsableCopies: Number(book.availability?.totalUsableCopies ?? availableCopies),
    },
    coverImageUrl: book.coverImageUrl ?? null,
  };
}

function mapBackendBookDetail(value: unknown): BookDetail {
  return mapBackendBook(value);
}

function liveBookQuery(params: BookListParams, page: number, limit: number) {
  const categoryId = params.categoryId === undefined ? undefined : Number(params.categoryId);
  if (categoryId !== undefined && (!Number.isSafeInteger(categoryId) || categoryId <= 0)) {
    fail("VALIDATION_ERROR", "Category id must be a positive integer.", 400);
  }
  return {
    page,
    limit,
    ...(categoryId === undefined ? {} : { category_id: categoryId }),
    ...(params.search?.trim() ? { search: params.search.trim() } : {}),
  };
}

function apiId(id: UUID, label: string): number {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
    fail("VALIDATION_ERROR", `${label} must be a positive integer.`, 400);
  }
  return Number(id);
}

function bookRequestFields(req: Partial<UpdateBookRequest>, includeInitialCopies: boolean): Record<string, string | number | boolean | null> {
  const fields: Record<string, string | number | boolean | null> = {};
  if (req.title !== undefined) fields.title = req.title;
  if (req.isbn !== undefined) fields.isbn = req.isbn;
  if (req.authorName !== undefined) fields.authorName = req.authorName;
  if (req.categoryId !== undefined) fields.categoryId = req.categoryId === null ? null : apiId(req.categoryId, "Category id");
  if (req.publisher !== undefined) fields.publisher = req.publisher;
  if (req.publicationYear !== undefined) fields.publicationYear = req.publicationYear;
  if (req.language !== undefined) fields.language = req.language;
  if (req.price !== undefined) fields.price = req.price;
  if (req.description !== undefined) fields.description = req.description;
  if (req.coverImageUrl !== undefined) fields.coverImageUrl = req.coverImageUrl;
  if (includeInitialCopies && req.initialCopies !== undefined) fields.initialCopies = req.initialCopies;
  if ("isArchived" in req && req.isArchived !== undefined) fields.isArchived = req.isArchived;
  return fields;
}

function appendFormFields(form: FormData, fields: Record<string, string | number | boolean | null>): void {
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, value === null ? "" : String(value));
  }
}

function mapBackendAuthor(value: unknown): AuthorSummary {
  if (!isRecord(value)) throw new ApiError("UNKNOWN", "The Server returned an invalid author.");
  const id = value.id ?? value.authorId;
  if (!positiveId(id) || typeof value.name !== "string") {
    throw new ApiError("UNKNOWN", "The Server returned an author without an ID or name.");
  }
  return { id: String(id), name: value.name };
}

async function listLiveStaffBooks(params: BookListParams, path = "/books"): Promise<Paginated<BookDetail>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    fail("VALIDATION_ERROR", "Page must be positive and page size must be from 1 to 100.", 400);
  }
  let response: Paginated<unknown>;
  try {
    response = await apiGetPage<unknown>(path, liveBookQuery(params, page, pageSize));
  } catch (error) {
    throw toApiError(error);
  }
  if (!response || !Array.isArray(response.data) || !isRecord(response.meta)
    || typeof response.meta.page !== "number"
    || typeof response.meta.pageSize !== "number"
    || typeof response.meta.total !== "number"
    || !Number.isFinite(response.meta.page)
    || !Number.isFinite(response.meta.pageSize)
    || !Number.isFinite(response.meta.total)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid book list.");
  }
  return {
    data: response.data.map(mapBackendBook),
    meta: {
      page: response.meta.page,
      pageSize: response.meta.pageSize,
      total: response.meta.total,
    },
  };
}

async function listLiveBooks(params: BookListParams): Promise<Paginated<BookSummary>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;

  if (!params.availability) {
    const result = await apiGetPage<BackendBookRecord>(
      "/books",
      liveBookQuery(params, page, pageSize),
    );
    return {
      data: result.data.map(mapBackendBookSummary),
      meta: result.meta,
    };
  }

  const firstPage = await apiGetPage<BackendBookRecord>("/books", liveBookQuery(params, 1, 100));
  const allBooks = [...firstPage.data];
  const pageCount = Math.ceil(firstPage.meta.total / firstPage.meta.pageSize);
  for (let currentPage = 2; currentPage <= pageCount; currentPage += 1) {
    const result = await apiGetPage<BackendBookRecord>(
      "/books",
      liveBookQuery(params, currentPage, 100),
    );
    allBooks.push(...result.data);
  }

  const filtered = allBooks
    .map(mapBackendBookSummary)
    .filter((book) => params.availability === "AVAILABLE"
      ? book.availability.availableCopies > 0
      : book.availability.availableCopies === 0);
  const start = (page - 1) * pageSize;
  return {
    data: filtered.slice(start, start + pageSize),
    meta: { page, pageSize, total: filtered.length },
  };
}

/** C1 GET /books. Archived titles are hidden from the catalog. */
export async function listBooks(params: BookListParams = {}): Promise<Paginated<BookSummary>> {
  return listLiveBooks(params);
}

/** Maps the compact personalized-recommendation book shape to the shared book-card type. */
export function mapRecommendedBook(value: unknown): BookSummary {
  if (!isRecord(value)) throw new ApiError("UNKNOWN", "The Server returned an invalid recommended book.");
  const id = value.id ?? value.bookId;
  const availability = value.availability;
  const category = value.category;
  if (
    (typeof id !== "string" && typeof id !== "number")
    || typeof value.title !== "string"
    || !isRecord(availability)
    || typeof availability.availableCopies !== "number"
    || typeof availability.totalUsableCopies !== "number"
    || (category !== null && category !== undefined
      && (!isRecord(category) || (typeof category.id !== "string" && typeof category.id !== "number") || typeof category.name !== "string"))
  ) {
    throw new ApiError("UNKNOWN", "The Server returned a recommended book with invalid fields.");
  }
  const authors = value.authors;
  if (authors !== undefined && (!Array.isArray(authors) || authors.some((author) => !isRecord(author) || (typeof author.id !== "string" && typeof author.id !== "number") || typeof author.name !== "string"))) {
    throw new ApiError("UNKNOWN", "The Server returned invalid recommended book authors.");
  }
  return mapBackendBookSummary({
    ...value,
    id,
    title: value.title,
    authors: authors as BackendBookRecord["authors"],
    availability: {
      availableCopies: availability.availableCopies,
      totalUsableCopies: availability.totalUsableCopies,
    },
  } as BackendBookRecord);
}

/** GET /api/me/recommended-books. */
export async function getRecommendedBooks(): Promise<BookSummary[]> {
  const response = await apiGet<unknown>("/me/recommended-books");
  if (!Array.isArray(response)) throw new ApiError("UNKNOWN", "The Server returned an invalid recommended book list.");
  return response.map(mapRecommendedBook);
}

/** C1 for staff screens: includes archived titles and the staff-only fields. */
export async function listBooksForStaff(params: BookListParams = {}): Promise<Paginated<BookDetail>> {
  return listLiveStaffBooks(params);
}

/** GET /books/archived (catalog staff): archived titles, restored with updateBook(id, { isArchived: false }). */
export async function listArchivedBooks(params: BookListParams = {}): Promise<Paginated<BookDetail>> {
  return listLiveStaffBooks(params, "/books/archived");
}

/** C2 GET /books/:bookId */
export async function getBook(bookId: UUID): Promise<BookDetail> {
  if (!/^[1-9]\d*$/.test(bookId) || !Number.isSafeInteger(Number(bookId))) {
    fail("VALIDATION_ERROR", "Book id must be a positive integer.", 400);
  }
  return mapBackendBookDetail(await apiGet<unknown>(`/books/${bookId}`));
}

/** C3 GET /categories */
export async function listCategories(): Promise<CategorySummary[]> {
  const response = await apiGet<unknown>("/categories");
  if (!Array.isArray(response)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid category list.");
  }
  return response.map(mapBackendCategory);
}

/** C3.7 POST /categories */
export async function createCategory(req: SaveCategoryRequest): Promise<CategorySummary> {
  try {
    const category = await apiPost<unknown>("/categories", {
      name: req.name,
      ...(req.description?.trim() ? { description: req.description.trim() } : {}),
    });
    return mapBackendCategory(category);
  } catch (error) {
    throw toApiError(error);
  }
}

export async function listAuthors(): Promise<AuthorSummary[]> {
  const response = await apiGet<unknown>("/authors");
  if (!Array.isArray(response)) throw new ApiError("UNKNOWN", "The Server returned an invalid author list.");
  return response.map(mapBackendAuthor);
}

/** C4 POST /books (Admin, or Librarian with catalog permission) */
export async function createBook(req: CreateBookRequest): Promise<BookDetail> {
  const fields = bookRequestFields(req, true);
  if (!req.authorName?.trim()) fail("VALIDATION_ERROR", "Enter the author.", 422);
  try {
    if (req.coverImage) {
      const form = new FormData();
      appendFormFields(form, fields);
      form.append("coverImage", req.coverImage);
      const response = await apiClient.post<{ data: unknown }>("/books", form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return mapBackendBookDetail(response.data.data);
    }
    return mapBackendBookDetail(await apiPost<unknown>("/books", fields));
  } catch (error) {
    throw toApiError(error);
  }
}

/** C5 PATCH /books/:bookId */
export async function updateBook(bookId: UUID, req: UpdateBookRequest): Promise<BookDetail> {
  apiId(bookId, "Book id");
  const fields = bookRequestFields(req, false);
  try {
    if (req.coverImage) {
      const form = new FormData();
      appendFormFields(form, fields);
      form.append("coverImage", req.coverImage);
      const response = await apiClient.patch<{ data: unknown }>(`/books/${bookId}`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return mapBackendBookDetail(response.data.data);
    }
    return mapBackendBookDetail(await apiPatch<unknown>(`/books/${bookId}`, fields));
  } catch (error) {
    throw toApiError(error);
  }
}

// ---------- copies ----------

export function mapBookCopy(value: unknown): BookCopy {
  if (!isRecord(value)) throw new ApiError("UNKNOWN", "The Server returned an invalid book copy.");
  const id = value.id ?? value.copyId ?? value.copy_id;
  const bookId = value.bookId ?? value.book_id;
  const accessionNo = value.accessionNo ?? value.accession_no ?? value.barcode ?? "";
  const status = value.status;
  const condition = value.conditionStatus ?? value.condition_status ?? value.condition ?? "Good";
  const normStatus = typeof status === "string" ? status.trim().toUpperCase() : "AVAILABLE";
  const mappedStatus: BookCopyStatus = normStatus === "ON_LOAN" || normStatus === "BORROWED" ? "ON_LOAN"
    : normStatus === "RESERVED" ? "RESERVED"
    : normStatus === "MAINTENANCE" ? "MAINTENANCE"
    : normStatus === "LOST" ? "LOST"
    : normStatus === "WITHDRAWN" ? "WITHDRAWN"
    : "AVAILABLE";
  const normCondition = typeof condition === "string" ? condition.trim().toUpperCase() : "GOOD";
  const mappedCondition: CopyCondition = normCondition === "NEW" ? "NEW"
    : normCondition === "FAIR" ? "FAIR"
    : normCondition === "DAMAGED" ? "DAMAGED"
    : normCondition === "UNUSABLE" ? "UNUSABLE"
    : "GOOD";
  return {
    id: String(id),
    bookId: String(bookId),
    barcode: String(accessionNo),
    status: mappedStatus,
    condition: mappedCondition,
    shelfLocation: typeof value.shelfLocation === "string" ? value.shelfLocation : (typeof value.shelf_location === "string" ? value.shelf_location : null),
    section: typeof value.section === "string" ? value.section : null,
    shelfCode: typeof value.shelfCode === "string" ? value.shelfCode : null,
    levelOrRow: typeof value.levelOrRow === "string" ? value.levelOrRow : null,
    locationNotes: typeof value.locationNotes === "string" ? value.locationNotes : null,
    acquisitionDate: typeof value.acquisitionDate === "string" ? value.acquisitionDate : null,
    notes: typeof value.notes === "string" ? value.notes : null,
  };
}

/** Staff view of the copies of one title. */
export async function listBookCopies(bookId: UUID): Promise<BookCopy[]> {
  try {
    const id = apiId(bookId, "Book id");
    const response = (await apiClient.get<unknown>(`/books/${id}/copies`)).data;
    const body = unwrapLive<unknown>(response);
    const copies = isRecord(body) && Array.isArray(body.copies) ? body.copies : Array.isArray(body) ? body : [];
    return copies.map(mapBookCopy);
  } catch (error) {
    throw toApiError(error);
  }
}

/** Maintenance page copy list: queries shelf locator for cross-title copy inspection. */
export async function listAllCopies(params: { search?: string; status?: BookCopyStatus } = {}): Promise<StaffCopyRow[]> {
  try {
    const response = (await apiClient.get<unknown>("/shelf-locator/copies", {
      params: {
        search: params.search || undefined,
        status: params.status || undefined,
        limit: 100,
      },
    })).data;
    const body = unwrapLive<unknown>(response);
    const copies = isRecord(body) && Array.isArray(body.copies) ? body.copies : [];
    return copies.map((c) => {
      const copy = mapShelfCopy(c);
      return {
        ...mapBookCopy({ ...c, barcode: copy.barcode }),
        bookTitle: copy.book.title,
      };
    });
  } catch (error) {
    throw toApiError(error);
  }
}

/** C6 POST /books/:bookId/copies: adds `count` copies (default 1); the Server numbers them. */
export async function createCopy(bookId: UUID, req: CreateCopyRequest): Promise<BookCopy[]> {
  const id = apiId(bookId, "Book id");
  try {
    const copies = await apiPost<unknown>(`/books/${id}/copies`, {
      count: req.count ?? 1,
      condition: req.condition,
      ...(req.shelfLocation?.trim() ? { shelfLocation: req.shelfLocation.trim() } : {}),
    });
    if (!Array.isArray(copies)) throw new ApiError("UNKNOWN", "The Server returned an invalid copy list.");
    return copies.map(mapBookCopy);
  } catch (error) {
    throw toApiError(error);
  }
}

/** C7 PATCH /books/copies/:copyId/status for status and condition; shelf moves use the shelf endpoint. */
export async function updateCopy(copyId: UUID, req: UpdateCopyRequest): Promise<BookCopy | null> {
  const id = apiId(copyId, "Copy id");
  try {
    if (req.shelfLocation !== undefined) await updateCopyShelf(copyId, req.shelfLocation ?? "");
    if (req.status === undefined && req.condition === undefined) return null;
    return mapBookCopy(await apiPatch<unknown>(`/books/copies/${id}/status`, {
      ...(req.status ? { status: req.status } : {}),
      ...(req.condition ? { condition: req.condition } : {}),
    }));
  } catch (error) {
    throw toApiError(error);
  }
}

// ---------- categories and authors ----------

export async function saveCategory(req: SaveCategoryRequest, id?: UUID): Promise<CategorySummary> {
  if (!id) return createCategory(req);
  try {
    return mapBackendCategory(await apiPatch<unknown>(`/categories/${apiId(id, "Category id")}`, {
      name: req.name,
      ...(req.description !== undefined ? { description: req.description } : {}),
    }));
  } catch (error) {
    throw toApiError(error);
  }
}

export async function deleteCategory(id: UUID): Promise<void> {
  try {
    await apiClient.delete(`/categories/${apiId(id, "Category id")}`);
  } catch (error) {
    throw toApiError(error);
  }
}

export async function saveAuthor(req: SaveAuthorRequest, id?: UUID): Promise<AuthorSummary> {
  try {
    return mapBackendAuthor(id
      ? await apiPatch<unknown>(`/authors/${apiId(id, "Author id")}`, { name: req.name })
      : await apiPost<unknown>("/authors", { name: req.name }));
  } catch (error) {
    throw toApiError(error);
  }
}

export async function deleteAuthor(id: UUID): Promise<void> {
  try {
    await apiClient.delete(`/authors/${apiId(id, "Author id")}`);
  } catch (error) {
    throw toApiError(error);
  }
}

/** A real cover for the public landing page. No sign-in needed. */
export interface PublicCover {
  id: string;
  title: string;
  author: string | null;
  coverUrl: string;
}

export function listPublicCovers(): Promise<PublicCover[]> {
  return apiGet<PublicCover[]>("/books/covers");
}
