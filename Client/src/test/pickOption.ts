import { screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/** Drives the custom dropdown: open the combobox, click the option by its visible label. */
export async function pickOption(user: UserEvent, combobox: HTMLElement, label: string | RegExp) {
  // jsdom has no scrollIntoView; CustomSelect scrolls the active option into view.
  Element.prototype.scrollIntoView ??= () => {};
  await user.click(combobox);
  await user.click(await screen.findByRole("option", { name: label }));
}
