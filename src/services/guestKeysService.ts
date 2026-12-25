// Room key rules. Pure functions: they receive the guests of one retreat and return the flags to change.
import type { Guest } from "./database";
import type { LatestGuestStatus } from "./guestStatusesService";

// none: never had a key in this room; issued: holds it; returned: handed it back.
export type KeyStatus = "none" | "issued" | "returned";
export type GuestKeyChange = { id: number; key_status: KeyStatus };
export type GuestRoomMove = { guestId: number; roomId: number };

type Statuses = Map<number, LatestGuestStatus>;

const isHolder = (guest: Guest): boolean => guest.key_status === "issued";

// The checked-in guest who has been checked in the longest, then the lowest id.
function findSuccessor(guests: Guest[], statuses: Statuses, roomId: number, excluded: number[]): Guest | undefined {
  const checkedInAt = (guest: Guest) => Date.parse(statuses.get(guest.id)?.changedAt ?? "");

  return guests
    .filter(guest => guest.room_id === roomId && !excluded.includes(guest.id))
    .filter(guest => guest.key_status !== "returned" && statuses.get(guest.id)?.status === "checked_in")
    .sort((left, right) => checkedInAt(left) - checkedInAt(right) || left.id - right.id)[0];
}

const hasHolder = (guests: Guest[], roomId: number): boolean =>
  guests.some(guest => guest.room_id === roomId && isHolder(guest));

// Returns only real differences between the current and the planned guests.
const diff = (before: Guest[], after: Guest[]): GuestKeyChange[] =>
  after
    .filter((guest, index) => guest.key_status !== before[index].key_status)
    .map(guest => ({ id: guest.id, key_status: guest.key_status }));

export function planKeyOnCheckIn(guests: Guest[], statuses: Statuses, guestId: number): GuestKeyChange[] {
  const roomId = guests.find(guest => guest.id === guestId)?.room_id;

  return roomId && !hasHolder(guests, roomId) ? [{ id: guestId, key_status: "issued" }] : [];
}

export function planKeyRelease(guests: Guest[], statuses: Statuses, leavingGuestIds: number[]): GuestKeyChange[] {
  const after = guests.map(guest => ({ ...guest }));

  after
    .filter(guest => leavingGuestIds.includes(guest.id) && isHolder(guest))
    .forEach(leaving => {
      leaving.key_status = "none";

      if (leaving.room_id && !hasHolder(after, leaving.room_id)) {
        const successor = findSuccessor(after, statuses, leaving.room_id, leavingGuestIds);

        if (successor) {
          successor.key_status = "issued";
        }
      }
    });

  return diff(guests, after);
}

// Moved guests leave their keys behind. A checked-in arrival takes the new room key only if nobody holds it.
export function planKeyMove(guests: Guest[], statuses: Statuses, moves: GuestRoomMove[]): GuestKeyChange[] {
  const movedIds = moves.map(move => move.guestId);
  const vacatedRoomIds = guests
    .filter(guest => movedIds.includes(guest.id) && isHolder(guest))
    .map(guest => guest.room_id);
  const after: Guest[] = guests.map(guest => {
    const move = moves.find(item => item.guestId === guest.id);

    return move ? { ...guest, room_id: move.roomId, key_status: "none" } : { ...guest };
  });

  vacatedRoomIds.forEach(roomId => {
    if (roomId && !hasHolder(after, roomId)) {
      const successor = findSuccessor(after, statuses, roomId, movedIds);

      if (successor) {
        successor.key_status = "issued";
      }
    }
  });

  moves.forEach(({ guestId, roomId }) => {
    const arrival = after.find(guest => guest.id === guestId);

    if (arrival && statuses.get(guestId)?.status === "checked_in" && !hasHolder(after, roomId)) {
      arrival.key_status = "issued";
    }
  });

  // Moved guests are always reported: their old flag says nothing about the new room.
  return after
    .filter((guest, index) => movedIds.includes(guest.id) || guest.key_status !== guests[index].key_status)
    .map(guest => ({ id: guest.id, key_status: guest.key_status }));
}

export function planKeyGive(guests: Guest[], statuses: Statuses, guestId: number): GuestKeyChange[] {
  const target = guests.find(guest => guest.id === guestId);

  if (!target?.room_id) {
    throw new Error("Assign a room before giving a key.");
  }

  if (statuses.get(guestId)?.status === "not_coming") {
    throw new Error("A key cannot be given to a guest who is not coming.");
  }

  return diff(guests, guests.map((guest): Guest => {
    if (guest.id === guestId) {
      return { ...guest, key_status: "issued" };
    }

    return guest.room_id === target.room_id && isHolder(guest) ? { ...guest, key_status: "none" } : guest;
  }));
}

// A returned key goes to nobody else.
export function planKeyReturn(guests: Guest[], guestId: number): GuestKeyChange[] {
  if (!guests.some(guest => guest.id === guestId && isHolder(guest))) {
    throw new Error("This guest does not hold a key. Reload the list.");
  }

  return [{ id: guestId, key_status: "returned" }];
}
