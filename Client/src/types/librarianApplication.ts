export const APPLICATION_STATUSES = ["Pending", "Approved", "Rejected"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_ROLE_CODES = ["LIBRARIAN_CIRCULATION", "LIBRARIAN_FULL"] as const;
export type ApplicationRoleCode = (typeof APPLICATION_ROLE_CODES)[number];

/** Admin list row: the applicant is an existing student account. */
export interface LibrarianApplication {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  studentNumber: string | null;
  note: string | null;
  status: ApplicationStatus;
  submittedAt: string;
  reviewedAt: string | null;
  reviewedBy: { id: string; name: string } | null;
  reason: string | null;
  roleCode: string | null;
  employeeNumber: string | null;
  userId: string | null;
}

/** The signed-in student's own latest application (GET /me/librarian-application). */
export interface MyLibrarianApplication {
  id: string;
  status: ApplicationStatus;
  note: string | null;
  submittedAt: string;
  reviewReason: string | null;
  approvedRoleCode: string | null;
}

export interface ApplicationReviewResult {
  application: LibrarianApplication;
  emailSent: boolean;
}
