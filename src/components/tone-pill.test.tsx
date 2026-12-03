import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { INVITE_TONES, TonePill } from "@/components/status-pill";
import { inviteState } from "@/lib/settings";

describe("TonePill", () => {
  it("uses the complaint pill colours for member and invite states", () => {
    render(<><TonePill tone="done">Active</TonePill><TonePill tone="closed">Deactivated</TonePill></>);
    expect(screen.getByText("Active").className).toContain("text-success");
    expect(screen.getByText("Deactivated").className).toContain("text-muted-foreground");
  });

  it("has a colour for every invite state", () => {
    const now = Date.parse("2026-12-03T10:00:00Z");
    const states: Array<keyof typeof INVITE_TONES> = [
      inviteState({ accepted_at: null, revoked_at: null, expires_at: "2026-12-10T00:00:00Z" }, now),
      inviteState({ accepted_at: "2026-12-01T00:00:00Z", revoked_at: null, expires_at: "2026-12-10T00:00:00Z" }, now),
      inviteState({ accepted_at: null, revoked_at: null, expires_at: "2026-12-01T00:00:00Z" }, now),
      inviteState({ accepted_at: null, revoked_at: "2026-12-02T00:00:00Z", expires_at: "2026-12-10T00:00:00Z" }, now),
    ];
    expect(states).toEqual(["Invited", "Accepted", "Expired", "Revoked"]);
    expect(states.map((s) => INVITE_TONES[s])).toEqual(["progress", "done", "wait", "closed"]);
  });
});
