// Server/services/loanSimulationService.js
// Demo tool: moves an active loan's due date so overdue behaviour can be shown without waiting.
// The real dates are saved by the first simulation; RESET puts them back exactly.
import { BorrowedBook } from "../models/index.js";
import { DEMO_TOOLS } from "../config/libraryRules.js";
import { addDays, daysBetween, todayInLibraryTz } from "../utils/libraryDate.js";
import withActor from "../utils/withActor.js";
import { recordAuditEntry } from "./auditLogService.js";
import { BorrowFlowError, STAFF_LOAN_ROW_INCLUDE, formatStaffLoanRow } from "./borrowFlowService.js";
import { loadSettings } from "./settingsService.js";
import { runHousekeeping } from "./housekeepingService.js";

// days from today (library timezone) the simulated due date lands on
export const SIMULATION_OFFSETS = { DUE_TOMORROW: 1, OVERDUE_1: -1, OVERDUE_4: -4 };
const DAY_MS = 86400000;

export async function simulateLoan({ borrowId, scenario, actorId }) {
  if (scenario !== "RESET" && !(scenario in SIMULATION_OFFSETS)) {
    throw new BorrowFlowError(400, "INVALID_SCENARIO", "Scenario must be DUE_TOMORROW, OVERDUE_1, OVERDUE_4 or RESET.");
  }
  await loadSettings(); // the switch may have been flipped by another server process
  if (!DEMO_TOOLS) throw new BorrowFlowError(403, "DEMO_TOOLS_OFF", "Demo tools are turned off in System settings.");

  await withActor(actorId, async (transaction) => {
    const loan = await BorrowedBook.findByPk(borrowId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!loan) throw new BorrowFlowError(404, "LOAN_NOT_FOUND", "Borrowed book loan record not found.");
    if (loan.status !== "Borrowed") throw new BorrowFlowError(409, "INVALID_STATE", "Only an active loan can be simulated.");
    const saved = loan.sim_original_due_date !== null;
    if (scenario === "RESET" && !saved) throw new BorrowFlowError(409, "NOT_SIMULATED", "This loan has not been simulated.");

    const originalDue = saved ? loan.sim_original_due_date : loan.due_date;
    const originalBorrow = saved ? loan.sim_original_borrow_date : loan.borrow_date;
    const nextDue = scenario === "RESET" ? originalDue : addDays(todayInLibraryTz(), SIMULATION_OFFSETS[scenario]);
    // keep borrow_date <= due_date: move it back by the same shift when the due date moves earlier
    const shift = Math.min(0, daysBetween(originalDue, nextDue));
    const nextBorrow = new Date(new Date(originalBorrow).getTime() + shift * DAY_MS);
    const oldDue = loan.due_date;

    await loan.update({
      due_date: nextDue,
      borrow_date: nextBorrow,
      sim_original_due_date: scenario === "RESET" ? null : originalDue,
      sim_original_borrow_date: scenario === "RESET" ? null : originalBorrow,
    }, { transaction });
    await recordAuditEntry({
      actorUserId: actorId, action: "LOAN_SIMULATED", entityTable: "borrowed_books", entityId: borrowId,
      summary: `Demo tools: ${scenario} on loan ${borrowId}, due date ${oldDue} -> ${nextDue}.`,
      oldValues: { due_date: oldDue }, newValues: { due_date: nextDue, scenario }, transaction,
    });
  });

  await runHousekeeping(); // same work as the 15-minute job, so notices go out now
  const loan = await BorrowedBook.findByPk(borrowId, { include: STAFF_LOAN_ROW_INCLUDE });
  return formatStaffLoanRow(loan);
}
