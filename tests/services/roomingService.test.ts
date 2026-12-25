import { describe, expect, it, vi } from "vitest";
import type { Guest } from "@/services/database";
import roomingService from "@/services/roomingService";
import type { RoomingSource } from "@/services/roomingService";

vi.mock("@/services/database", () => ({ default: {} }));

const guest = (id: number, name: string, room_id: number | null): Guest => ({
  id, name, room_id, retreat_id: 1, is_organizer: false, key_status: "none",
  arrival_date: null, diet_notes: null, created_at: "",
});
const room = (id: number, room_number: string, house_id: number, is_available = true) =>
  ({ id, room_number, house_id, is_available, created_at: "" });
const retreatRoom = (room_id: number) => ({ id: room_id, retreat_id: 1, room_id, max_guests: 2 });

const source: RoomingSource = {
  houses: [{ id: 2, name: "Cones", parent_id: null, created_at: "" }, { id: 1, name: "Cubes", parent_id: null, created_at: "" }],
  rooms: [room(10, "A10", 1), room(2, "A2", 1), room(3, "A3", 1, false), room(4, "A4", 1), room(5, "1", 2)],
  retreatRooms: [retreatRoom(10), retreatRoom(2), retreatRoom(5)],
  guests: [guest(1, "Zoe", 2), guest(2, "Ana", 2), guest(3, "Luis", 3), guest(4, "Mia", null), guest(5, "Eva", null)],
  latestStatuses: new Map(
    [1, 4].map(id => [id, { guestId: id, status: "not_coming", room: null, changedAt: "" }])
  ),
};

describe("roomingService", () => {
  const result = roomingService.buildRooming(source);

  it("sorts houses, rooms and guests", () => {
    expect(result.houses.map(house => house.name)).toEqual(["Cubes", "Cones"]);
    expect(result.houses[0].rooms.map(item => item.id)).toEqual([2, 3, 10]);
    expect(result.houses[0].rooms[0].guests.map(item => item.name)).toEqual(["Ana", "Zoe"]);
    expect(result.notAssigned.map(item => item.name)).toEqual(["Eva", "Mia"]);
  });

  it("keeps an occupied unavailable room and skips an empty one", () => {
    expect(result.houses[0].rooms[1].isUnavailable).toBe(true);
    expect(result.houses[0].rooms.some(item => item.id === 4)).toBe(false);
  });

  it("shows not_coming guests without giving them a place", () => {
    expect(result.houses[0].rooms[0]).toMatchObject({ occupied: 1, maxGuests: 2 });
    expect(result.houses[0].guestCount).toBe(3);
  });

  it("takes arrival from the taxi and ignores arrival_date", () => {
    const item = { ...guest(1, "Zoe", null), arrival_date: "2027-01-11" };
    const taxiGuests = [{ id: 1, ride_id: 7, guest_id: 1, unbooked_guest_name: null }];
    const ride = { id: 7, retreat_id: 1, arrival_datetime: "2027-01-12T09:15:00", driver_name: null, created_at: "" };

    expect(roomingService.getArrivalText(item, taxiGuests, [ride])).toBe("12-jan-27 09:15");
    expect(roomingService.getArrivalText(item, [], [ride])).toBe("11-jan-27");
    expect(roomingService.getArrivalText(item, taxiGuests, [{ ...ride, arrival_datetime: "" }])).toBe("11-jan-27");
    expect(roomingService.getArrivalText(guest(2, "Ana", null), [], [])).toBe("");
  });

  it("counts vacant places and none in an unavailable room", () => {
    expect(result.houses[0].rooms.map(item => item.vacantCount)).toEqual([1, 0, 2]);
  });

  it("lists assignable guests alphabetically and respects the role", () => {
    expect(roomingService.getAssignableGuests(source, "admin").map(item => item.name)).toEqual(["Eva"]);
    expect(roomingService.getAssignableGuests(source, "manager")).toEqual([]);
  });

  it("searches from two characters and keeps roommates", () => {
    expect(roomingService.filterRooming(result, "z").isSearching).toBe(false);

    const found = roomingService.filterRooming(result, "  ZO ");

    expect(found.houses.map(house => house.name)).toEqual(["Cubes"]);
    expect(found.houses[0].rooms.map(item => item.id)).toEqual([2]);
    expect(found.houses[0].rooms[0].guests).toHaveLength(2);
    expect([...found.matchedIds]).toEqual([1]);
    expect(found.notAssigned).toEqual([]);
  });

  it("finds unassigned guests and Cyrillic names, or nothing", () => {
    expect(roomingService.filterRooming(result, "mi").notAssigned.map(item => item.name)).toEqual(["Mia"]);

    const cyrillic = { notAssigned: [guest(9, "Анна", null)], houses: [] };

    expect(roomingService.filterRooming(cyrillic, "АН").notAssigned).toHaveLength(1);
    expect(roomingService.filterRooming(result, "qq")).toMatchObject({ notAssigned: [], houses: [] });
  });

  it("counts the retreat totals", () => {
    const latestStatuses = new Map([
      [1, { guestId: 1, status: "checked_in" as const, room: null, changedAt: "" }],
      [2, { guestId: 2, status: "arrived" as const, room: null, changedAt: "" }],
    ]);

    expect(roomingService.buildRoomingSummary({ guests: source.guests, latestStatuses }))
      .toEqual({ guests: 5, assigned: 3, arrived: 2, checkedIn: 1 });
  });
});
