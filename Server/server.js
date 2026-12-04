// Server/server.js
import app from "./app.js";
import { startOtpCleanup } from "./services/otpService.js";
import { expireStalePickups } from "./services/borrowFlowService.js";
import { expireOverdueVerifications } from "./services/academicTermService.js";
import { loadSettings } from "./services/settingsService.js";
import { liftEndedSuspensions } from "./services/suspensionService.js";

const PORT = Number(process.env.PORT || 3000);
const HOUSEKEEPING_MS = 15 * 60 * 1000;

startOtpCleanup();

// Releases copies of unclaimed pickups (and serves the queue) and expires CORs even when nobody calls the API.
async function housekeeping() {
  try {
    await loadSettings(); // picks up limits the admin saved, also from other server processes
    await expireStalePickups();
    await expireOverdueVerifications(new Date());
  } catch (error) {
    console.error("[Housekeeping]:", error.message);
  }
  try {
    await liftEndedSuspensions(); // notifies students whose suspension end date has passed
  } catch (error) {
    console.error("[Housekeeping] suspensions:", error.message);
  }
}
housekeeping();
setInterval(housekeeping, HOUSEKEEPING_MS);

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
