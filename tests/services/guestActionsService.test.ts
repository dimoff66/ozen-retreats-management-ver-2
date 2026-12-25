import { describe, expect, it, vi } from "vitest";
import { getAvailableGuestActions } from "@/services/guestActionsService";

vi.mock("@/services/database", () => ({ default: {} }));

describe("give_key action", () => {
  it.each(["admin", "manager", "organizer"])("is available to %s", role => {
    expect(getAvailableGuestActions(role, "booked", true, "none")).toContain("give_key");
  });

  it("is hidden without a room, for not coming guests, key holders and taxi", () => {
    expect(getAvailableGuestActions("admin", "booked", false, "none")).not.toContain("give_key");
    expect(getAvailableGuestActions("admin", "not_coming", true, "none")).not.toContain("give_key");
    expect(getAvailableGuestActions("admin", "checked_in", true, "issued")).not.toContain("give_key");
    expect(getAvailableGuestActions("taxi", "checked_in", true, "none")).not.toContain("give_key");
  });

  it("offers return only to the key holder", () => {
    expect(getAvailableGuestActions("admin", "checked_in", true, "issued")).toContain("return_key");
    expect(getAvailableGuestActions("admin", "checked_in", true, "returned")).toContain("give_key");
    expect(getAvailableGuestActions("admin", "checked_in", true, "returned")).not.toContain("return_key");
  });
});
