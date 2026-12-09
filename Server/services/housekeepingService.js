// Server/services/housekeepingService.js
// Circulation housekeeping, run by server.js every 15 minutes and after a demo loan simulation.
import { expireStalePickups } from "./borrowFlowService.js";
import { expireOverdueVerifications, syncAcademicTermStatuses } from "./academicTermService.js";
import { loadSettings } from "./settingsService.js";
import { sendLoanNotices } from "./loanNoticeService.js";
import { liftEndedSuspensions } from "./suspensionService.js";

// Releases copies of unclaimed pickups (including Ready reservations past their hold, via their linked
// request) and serves the queue, expires CORs, sends due-soon / overdue notices and lifts ended
// suspensions. Each step runs even if another fails.
export async function runHousekeeping() {
  const steps = {
    loadSettings, // picks up limits the admin saved, also from other server processes
    syncAcademicTermStatuses: () => syncAcademicTermStatuses(new Date()),
    expireStalePickups,
    expireOverdueVerifications: () => expireOverdueVerifications(new Date()),
    sendLoanNotices: () => sendLoanNotices(new Date()),
    liftEndedSuspensions, // notifies students whose suspension end date has passed
  };
  for (const [name, step] of Object.entries(steps)) {
    try {
      await step();
    } catch (error) {
      console.error(`[Housekeeping] ${name}:`, error.message);
    }
  }
}
