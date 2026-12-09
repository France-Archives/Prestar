// Server/server.js
import app from "./app.js";
import { startOtpCleanup } from "./services/otpService.js";
import { runHousekeeping } from "./services/housekeepingService.js";

const PORT = Number(process.env.PORT || 3000);
const HOUSEKEEPING_MS = 15 * 60 * 1000;

startOtpCleanup();

runHousekeeping();
setInterval(runHousekeeping, HOUSEKEEPING_MS);

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
