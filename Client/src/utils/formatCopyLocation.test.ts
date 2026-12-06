import { describe, expect, it } from "vitest";

import { formatCopyLocation } from "@/utils/formatCopyLocation";

const empty = { section: null, shelfCode: null, levelOrRow: null, locationNotes: null, shelfLocation: null };

describe("formatCopyLocation", () => {
  it("joins section, shelf and row", () => {
    expect(formatCopyLocation({ ...empty, section: "Filipiniana", shelfCode: "F2", levelOrRow: "Row 3" })).toBe(
      "Filipiniana / F2 / Row 3",
    );
  });

  it("falls back to the old shelf location and adds the note", () => {
    expect(formatCopyLocation({ ...empty, shelfLocation: "Shelf A", locationNotes: "top" })).toBe("Shelf A — top");
  });

  it("uses notes when there are no location notes", () => {
    expect(formatCopyLocation({ ...empty, section: "Reserve", notes: "ask the desk" })).toBe("Reserve — ask the desk");
  });

  it("says when nothing is recorded", () => {
    expect(formatCopyLocation(empty)).toBe("No shelf location recorded");
    expect(formatCopyLocation({ ...empty, locationNotes: "missing" })).toBe("No shelf location recorded — missing");
  });
});
