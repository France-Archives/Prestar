export const APPLICATION_STATUSES = ["Pending", "Approved", "Rejected"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_ROLE_CODES = ["LIBRARIAN_CIRCULATION", "LIBRARIAN_FULL"] as const;
export type ApplicationRoleCode = (typeof APPLICATION_ROLE_CODES)[number];

export interface LibrarianApplication {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  employeeNumber: string;
  status: ApplicationStatus;
  submittedAt: string;
  reviewedAt: string | null;
  reviewedBy: { id: string; name: string } | null;
  reason: string | null;
  roleCode: string | null;
  userId: string | null;
}

export interface ApplyAsLibrarianRequest {
  firstName: string;
  lastName: string;
  email: string;
  employeeNumber: string;
  password: string;
}

export interface ApplicationCodeSent {
  message: string;
  email: string;
  cooldownSeconds: number;
}

export interface ApplicationReviewResult {
  application: LibrarianApplication;
  emailSent: boolean;
}
