import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ConfirmHost, confirmAction } from "@/components/confirm-dialog";

describe("confirmAction", () => {
  it("resolves false without a mounted host so nothing runs unanswered", async () => {
    await expect(confirmAction({ title: "Delete?" })).resolves.toBe(false);
  });

  it("shows the styled dialog and resolves true on confirm", async () => {
    render(<ConfirmHost />);
    let result!: Promise<boolean>;
    act(() => {
      result = confirmAction({ title: "Delete Christmas Day?", description: "Existing deadlines are unchanged.", confirmLabel: "Delete holiday", destructive: true });
    });
    expect(await screen.findByRole("alertdialog", { name: "Delete Christmas Day?" })).toBeInTheDocument();
    expect(screen.getByText("Existing deadlines are unchanged.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete holiday" }));
    await expect(result).resolves.toBe(true);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("resolves false on cancel and on Escape", async () => {
    render(<ConfirmHost />);
    let first!: Promise<boolean>;
    act(() => {
      first = confirmAction({ title: "Leave setup?", cancelLabel: "Stay" });
    });
    fireEvent.click(await screen.findByRole("button", { name: "Stay" }));
    await expect(first).resolves.toBe(false);

    let second!: Promise<boolean>;
    act(() => {
      second = confirmAction({ title: "Leave setup?" });
    });
    fireEvent.keyDown(await screen.findByRole("alertdialog"), { key: "Escape" });
    await expect(second).resolves.toBe(false);
  });

  it("cancels an open request when a newer one arrives", async () => {
    render(<ConfirmHost />);
    let older!: Promise<boolean>;
    act(() => {
      older = confirmAction({ title: "First" });
    });
    act(() => {
      void confirmAction({ title: "Second" });
    });
    await expect(older).resolves.toBe(false);
    expect(await screen.findByRole("alertdialog", { name: "Second" })).toBeInTheDocument();
  });
});
