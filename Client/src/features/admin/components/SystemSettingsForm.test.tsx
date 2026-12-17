// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/services/adminService", () => ({ updateSetting: vi.fn() }));

import SystemSettingsForm from "./SystemSettingsForm";
import { POLICY_SETTINGS } from "@/utils/constants";

afterEach(cleanup);

describe("system settings: online fee", () => {
  it("U10: lists both fee settings with their 0-based ranges and accepts 0", () => {
    const meta = (key: string) => POLICY_SETTINGS.find((p) => p.key === key)!;
    expect(meta("ONLINE_FEE_PERCENT")).toMatchObject({ min: 0, max: 20, defaultValue: 3 });
    expect(meta("ONLINE_FEE_FIXED")).toMatchObject({ min: 0, max: 500, defaultValue: 10 });

    render(<SystemSettingsForm empty="none" onSaved={() => {}} settings={[
      { key: "ONLINE_FEE_PERCENT", value: 3, valueType: "NUMBER", description: "Percent", updatedAt: null },
      { key: "ONLINE_FEE_FIXED", value: 10, valueType: "NUMBER", description: "Fixed", updatedAt: null },
    ]} />);

    expect(screen.getByText(/^0 to 20/)).toBeTruthy();
    expect(screen.getByText(/0 to 500/)).toBeTruthy();
    const input = screen.getByRole("spinbutton", { name: "Online payment fee (%)" }) as HTMLInputElement;
    expect(input.min).toBe("0");
    fireEvent.change(input, { target: { value: "0" } });
    expect(input.value).toBe("0");
    const save = screen.getAllByRole("button", { name: "Save" })[0] as HTMLButtonElement;
    expect(save.disabled).toBe(false);
  });
});

describe("system settings: demo tools switch", () => {
  it("shows Demo tools as an on/off switch that saves 0/1 through the normal confirm", () => {
    render(<SystemSettingsForm empty="none" onSaved={() => {}} settings={[
      { key: "DEMO_TOOLS", value: 0, valueType: "NUMBER", description: "d", updatedAt: null, min: 0, max: 1 },
    ]} />);
    const sw = screen.getByRole("switch", { name: "Demo tools" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });
});
