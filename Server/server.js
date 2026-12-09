// Server/server.js
import app from "./app.js";
import { startOtpCleanup } from "./services/otpService.js";
import { expireStalePickups } from "./services/borrowFlowService.js";
import { expireOverdueVerifications, syncAcademicTermStatuses } from "./services/academicTermService.js";
import { loadSettings } from "./services/settingsService.js";
import { sendLoanNotices } from "./services/loanNoticeService.js";
import { liftEndedSuspensions } from "./services/suspensionService.js";

const PORT = Number(process.env.PORT || 3000);
const HOUSEKEEPING_MS = 15 * 60 * 1000;

startOtpCleanup();

// Circulation housekeeping, also when nobody calls the API: releases copies of unclaimed pickups
// (including Ready reservations past their hold, via their linked request) and serves the queue,
// expires CORs, sends due-soon / overdue notices and lifts ended suspensions. Each step runs even if another fails.
async function housekeeping() {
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
housekeeping();
setInterval(housekeeping, HOUSEKEEPING_MS);

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
