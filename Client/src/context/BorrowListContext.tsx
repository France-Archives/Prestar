import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { ALLOWED_DURATION_DAYS, type AllowedDurationDays, type BookSummary, type UUID } from "@/types";

export interface BorrowListItem {
  book: BookSummary;
  requestedDurationDays: AllowedDurationDays;
  quantity: number;
  selected: boolean;
}

interface BorrowListContextValue {
  items: BorrowListItem[];
  totalQuantity: number;
  addBook: (book: BookSummary, quantity?: number, requestedDurationDays?: AllowedDurationDays) => boolean;
  upsertBook: (book: BookSummary, quantity: number, requestedDurationDays?: AllowedDurationDays) => "added" | "updated";
  updateItem: (bookId: UUID, updates: Partial<Pick<BorrowListItem, "requestedDurationDays" | "quantity" | "selected">>) => void;
  setSelectedIds: (bookIds: UUID[]) => void;
  removeItem: (bookId: UUID) => void;
  restoreItem: (item: BorrowListItem, index: number) => void;
  clear: () => void;
}

const BorrowListContext = createContext<BorrowListContextValue | null>(null);

// sessionStorage, not localStorage: the list survives a refresh but dies with the tab, so it is never left on a shared PC.
const storageKey = (userId: UUID) => `prestar.borrowList.${userId}`;

function forget(userId: UUID | undefined) {
  if (!userId) return;
  try { sessionStorage.removeItem(storageKey(userId)); } catch { /* storage unavailable: the list stays in memory only */ }
}

// Storage is untrusted (old format, hand-edited): keep only well-formed items and rebuild them without stray fields.
function read(userId: UUID | undefined): BorrowListItem[] {
  if (!userId) return [];
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(storageKey(userId)) ?? "null");
    if (!Array.isArray(stored)) return [];
    const seen = new Set<string>();
    return stored.flatMap((entry: { book?: BookSummary; requestedDurationDays?: unknown; quantity?: unknown; selected?: unknown } | null) => {
      const book = entry?.book;
      if (!book || typeof book.id !== "string" || !book.id || typeof book.title !== "string" || !Array.isArray(book.authors) || seen.has(book.id)) return [];
      seen.add(book.id);
      const days = ALLOWED_DURATION_DAYS.find((allowed) => allowed === entry.requestedDurationDays);
      const rawQty = Number(entry.quantity);
      const quantity = Number.isInteger(rawQty) && rawQty >= 1 ? rawQty : 1;
      const selected = typeof entry.selected === "boolean" ? entry.selected : true;
      return [{ book, requestedDurationDays: days ?? 7, quantity, selected }];
    });
  } catch {
    return [];
  }
}

function write(userId: UUID | undefined, items: BorrowListItem[]) {
  if (!userId) return;
  if (items.length === 0) return forget(userId);
  try { sessionStorage.setItem(storageKey(userId), JSON.stringify(items)); } catch { /* quota or private mode: keep working in memory */ }
}

export function BorrowListProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;
  const [list, setList] = useState(() => ({ owner: userId, items: read(userId) }));

  // Logout or another user on the same tab: drop the previous user's list in the same render so it is never shown to the next one.
  if (list.owner !== userId) {
    forget(list.owner);
    setList({ owner: userId, items: read(userId) });
  }

  useEffect(() => write(list.owner, list.items), [list]);

  const { items } = list;
  const setItems = useCallback((change: (current: BorrowListItem[]) => BorrowListItem[]) =>
    setList((current) => ({ ...current, items: change(current.items) })), []);

  const addBook = useCallback((book: BookSummary, quantity = 1, requestedDurationDays: AllowedDurationDays = 7) => {
    const qty = Math.max(1, Math.trunc(quantity) || 1);
    const days = ALLOWED_DURATION_DAYS.find((allowed) => allowed === requestedDurationDays) ?? 7;
    let added = false;
    setList((current) => {
      if (current.items.some((item) => item.book.id === book.id)) return current;
      added = true;
      return { ...current, items: [...current.items, { book, requestedDurationDays: days, quantity: qty, selected: true }] };
    });
    return added;
  }, []);

  const upsertBook = useCallback((book: BookSummary, quantity: number, requestedDurationDays?: AllowedDurationDays): "added" | "updated" => {
    const qty = Math.max(1, Math.trunc(quantity) || 1);
    const validDays = requestedDurationDays !== undefined
      ? ALLOWED_DURATION_DAYS.find((allowed) => allowed === requestedDurationDays)
      : undefined;
    let outcome: "added" | "updated" = "added";
    setList((current) => {
      const exists = current.items.some((item) => item.book.id === book.id);
      if (exists) {
        outcome = "updated";
        return {
          ...current,
          items: current.items.map((item) =>
            item.book.id === book.id
              ? { ...item, quantity: qty, requestedDurationDays: validDays ?? item.requestedDurationDays, selected: true }
              : item,
          ),
        };
      }
      outcome = "added";
      return {
        ...current,
        items: [...current.items, { book, requestedDurationDays: validDays ?? 7, quantity: qty, selected: true }],
      };
    });
    return outcome;
  }, []);

  const updateItem: BorrowListContextValue["updateItem"] = useCallback((bookId, updates) => {
    setItems((current) => current.map((item) => {
      if (item.book.id !== bookId) return item;
      const nextQty = updates.quantity !== undefined ? Math.max(1, Math.trunc(updates.quantity) || 1) : item.quantity;
      return { ...item, ...updates, quantity: nextQty };
    }));
  }, [setItems]);

  const setSelectedIds = useCallback((bookIds: UUID[]) => {
    const allowed = new Set(bookIds);
    setItems((current) => current.map((item) => ({ ...item, selected: allowed.has(item.book.id) })));
  }, [setItems]);

  const removeItem = useCallback((bookId: UUID) => {
    setItems((current) => current.filter((item) => item.book.id !== bookId));
  }, [setItems]);

  const restoreItem = useCallback((item: BorrowListItem, index: number) => {
    setItems((current) => {
      if (current.some((existing) => existing.book.id === item.book.id)) return current;
      const clamped = Math.max(0, Math.min(index, current.length));
      const next = [...current];
      next.splice(clamped, 0, item);
      return next;
    });
  }, [setItems]);

  const clear = useCallback(() => setItems(() => []), [setItems]);

  const totalQuantity = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items],
  );

  const value = useMemo<BorrowListContextValue>(
    () => ({ items, totalQuantity, addBook, upsertBook, updateItem, setSelectedIds, removeItem, restoreItem, clear }),
    [items, totalQuantity, addBook, upsertBook, updateItem, setSelectedIds, removeItem, restoreItem, clear],
  );

  return <BorrowListContext.Provider value={value}>{children}</BorrowListContext.Provider>;
}

export function useBorrowList(): BorrowListContextValue {
  const value = useContext(BorrowListContext);
  if (!value) throw new Error("useBorrowList must be used within BorrowListProvider.");
  return value;
}
