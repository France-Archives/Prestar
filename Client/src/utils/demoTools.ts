import type { Setting } from "@/types";

export const DEMO_TOOLS_KEY = "DEMO_TOOLS";

/** The 0/1 "Demo tools" setting from GET /admin/settings (admins only); anything else means off. */
export const demoToolsOn = (settings: Setting[] | null | undefined): boolean =>
  Number(settings?.find((s) => s.key.toLowerCase() === DEMO_TOOLS_KEY.toLowerCase())?.value) === 1;
