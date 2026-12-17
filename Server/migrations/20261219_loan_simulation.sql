-- Server/migrations/20261219_loan_simulation.sql
-- Demo tools: the real dates of a loan, saved once by its first simulation so "Back to normal" is exact.
-- Cleared on restore and when the loan is returned or lost. Re-runnable.
ALTER TABLE public.borrowed_books
  ADD COLUMN IF NOT EXISTS sim_original_due_date DATE NULL,
  ADD COLUMN IF NOT EXISTS sim_original_borrow_date TIMESTAMPTZ NULL;
