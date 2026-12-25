import { describe, expect, it } from "vitest";
import type { Guest } from "@/services/database";
import type { LatestGuestStatus } from "@/services/guestStatusesService";
import type { KeyStatus } from "@/services/guestKeysService";
import { planKeyGive, planKeyMove, planKeyOnCheckIn, planKeyRelease, planKeyReturn } from "@/services/guestKeysService";

const guest = (id: number, room_id: number | null, key_status: KeyStatus = "none"): Guest => ({
  id, room_id, key_status, retreat_id: 1, name: `Guest ${id}`, is_organizer: false,
  arrival_date: null, diet_notes: null, created_at: "",
});

const checkedIn = (...entries: [number, string][]) => new Map<number, LatestGuestStatus>(
  entries.map(([guestId, changedAt]) => [guestId, { guestId, status: "checked_in", room: null, changedAt }])
);

describe("guestKeysService", () => {
  it("gives a key on check-in only when the room has none", () => {
    expect(planKeyOnCheckIn([guest(1, 5), guest(2, 5)], new Map(), 1)).toEqual([{ id: 1, key_status: "issued" }]);
    expect(planKeyOnCheckIn([guest(1, 5, "issued"), guest(2, 5)], new Map(), 2)).toEqual([]);
  });

  it("picks the successor by check-in time, then by id", () => {
    const guests = [guest(1, 5, "issued"), guest(2, 5), guest(3, 5)];

    expect(planKeyRelease(guests, checkedIn([2, "2026-01-02"], [3, "2026-01-01"]), [1]))
      .toEqual([{ id: 1, key_status: "none" }, { id: 3, key_status: "issued" }]);
    expect(planKeyRelease(guests, checkedIn([2, "2026-01-01"], [3, "2026-01-01"]), [1]))
      .toEqual([{ id: 1, key_status: "none" }, { id: 2, key_status: "issued" }]);
  });

  it("leaves the room without a key when nobody else is checked in", () => {
    expect(planKeyRelease([guest(1, 5, "issued"), guest(2, 5)], new Map(), [1])).toEqual([{ id: 1, key_status: "none" }]);
    expect(planKeyRelease([guest(1, 5), guest(2, 5)], new Map(), [1])).toEqual([]);
  });

  it("moves a checked-in guest into an empty room with a new key", () => {
    const guests = [guest(1, 5, "issued"), guest(2, 5)];

    expect(planKeyMove(guests, checkedIn([1, "2026-01-01"], [2, "2026-01-02"]), [{ guestId: 1, roomId: 6 }]))
      .toEqual([{ id: 1, key_status: "issued" }, { id: 2, key_status: "issued" }]);
  });

  it("gives the arriving guest the key after a swap of single rooms", () => {
    const guests = [guest(1, 5, "issued"), guest(2, 6)];

    expect(planKeyMove(guests, checkedIn([2, "2026-01-01"]), [{ guestId: 1, roomId: 6 }, { guestId: 2, roomId: 5 }]))
      .toEqual([{ id: 1, key_status: "none" }, { id: 2, key_status: "issued" }]);
  });

  it("gives a key manually and takes it from roommates only", () => {
    const guests = [guest(1, 5, "issued"), guest(2, 5), guest(3, 6, "issued")];

    expect(planKeyGive(guests, new Map(), 2)).toEqual([{ id: 1, key_status: "none" }, { id: 2, key_status: "issued" }]);
    expect(() => planKeyGive([guest(1, null)], new Map(), 1)).toThrow();
  });

  it("returns a key to nobody and never auto-gives it back to that guest", () => {
    expect(planKeyReturn([guest(1, 5, "issued"), guest(2, 5)], 1)).toEqual([{ id: 1, key_status: "returned" }]);
    expect(() => planKeyReturn([guest(1, 5)], 1)).toThrow();

    const guests = [guest(1, 5, "issued"), guest(2, 5, "returned")];

    expect(planKeyRelease(guests, checkedIn([2, "2026-01-01"]), [1])).toEqual([{ id: 1, key_status: "none" }]);
  });
});
