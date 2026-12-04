// Server/utils/accountStatus.js

/** users.status as the API's account status: ACTIVE, SUSPENDED or DISABLED (Inactive). */
export function accountStatusCode(status) {
  return status === "Active" ? "ACTIVE" : status === "Suspended" ? "SUSPENDED" : "DISABLED";
}

/**
 * Who may sign in and keep a session. Suspended and deactivated students still can on purpose,
 * so they can see why they can't borrow (the eligibility check blocks borrowing, reserving and
 * renewing). Staff accounts must be Active.
 */
export function canSignIn(user) {
  const status = user?.status?.toLowerCase();
  if (status === "active") return true;
  return user?.role === "Student" && (status === "inactive" || status === "suspended");
}
