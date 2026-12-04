import Alert from "@/components/feedback/Alert";
import type { AccountStatus, AccountSuspension } from "@/types";
import { formatDate } from "@/utils/formatDate";

const LIMITS = "You can browse and see your history, but you can't borrow, reserve or renew.";

/** Why a signed-in student can't borrow: an active suspension or a deactivated account. */
export default function AccountRestrictionAlert({ accountStatus, suspension }: { accountStatus: AccountStatus; suspension?: AccountSuspension | null }) {
  if (accountStatus === "DISABLED") {
    return <Alert kind="warn">Your account is deactivated. {LIMITS} Contact the library to reactivate it.</Alert>;
  }
  if (suspension) {
    const until = suspension.endDate ? formatDate(suspension.endDate) : "the library lifts it";
    const reason = /[.!?]$/.test(suspension.reason) ? suspension.reason : `${suspension.reason}.`;
    return <Alert kind="warn">Your account is suspended until {until}. Reason: {reason} {LIMITS}</Alert>;
  }
  if (accountStatus === "SUSPENDED") return <Alert kind="warn">Your account is suspended. {LIMITS}</Alert>;
  return null;
}
