/**
 * Design tokens and helpers for the PRESTAR Chart Kit.
 * Purely brand-aligned: forest greens, warm ambers, cream/paper surfaces, serif headings.
 */

export const CHART_COLORS = {
  forest: "#0b3d32",
  forestDeep: "#07352c",
  forestLight: "#185346",
  green: "#2f6f57",
  sage: "#6f9b78",
  amber: "#b98a4a",
  amberInk: "#8c6430",
  amberSoft: "#f3e7d0",
  teal: "#335c67",
  brick: "#9e2a2b",
  brickSoft: "#f3dedb",
  cream: "#f5f3ea",
  paper: "#fbfaf5",
  line: "#dad8ca",
  lineSoft: "#e7e5d8",
  muted: "#5e6c64",
  heading: "#07352c",
} as const;

/** Colorblind-safe pair for Issued vs Returns */
export const ACTIVITY_COLORS = {
  issued: {
    stroke: "#0b3d32",
    fill: "rgba(11, 61, 50, 0.22)",
    label: "Issued",
    tone: "forest",
  },
  returns: {
    stroke: "#b98a4a",
    fill: "rgba(185, 138, 74, 0.24)",
    label: "Returns",
    tone: "amber",
  },
} as const;

/** Copy Status to brand tone mapping */
export const STATUS_COLORS: Record<string, { color: string; label: string; tone: string }> = {
  AVAILABLE: { color: "#0b3d32", label: "Available", tone: "forest" },
  BORROWED: { color: "#335c67", label: "Borrowed", tone: "teal" },
  RESERVED: { color: "#b98a4a", label: "Reserved", tone: "amber" },
  MAINTENANCE: { color: "#9e2a2b", label: "Maintenance", tone: "brick" },
  IN_REPAIR: { color: "#9e2a2b", label: "In repair", tone: "brick" },
  LOST: { color: "#7a1e20", label: "Lost", tone: "brick" },
  DAMAGED: { color: "#9e2a2b", label: "Damaged", tone: "brick" },
  WITHDRAWN: { color: "#5e6c64", label: "Withdrawn", tone: "muted" },
};

/** Severity thresholds for Overdue Ratio */
export function getOverdueSeverity(ratio: number): {
  color: string;
  tone: "green" | "amber" | "brick";
  label: string;
} {
  if (ratio <= 0.1) {
    return { color: "#2f6f57", tone: "green", label: "Healthy" };
  }
  if (ratio <= 0.25) {
    return { color: "#b98a4a", tone: "amber", label: "Moderate" };
  }
  return { color: "#9e2a2b", tone: "brick", label: "High" };
}
