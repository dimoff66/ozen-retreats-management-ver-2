// Prepares the Rooming tab from the retreat snapshot. Pure: no database access.
import type { Guest, House, Room, TaxiGuest, TaxiRide } from "./database";
import dateService from "./dateService";
import { getAvailableGuestActions } from "./guestActionsService";
import type { RetreatSnapshot } from "./retreatSnapshotService";
import roomsService from "./roomsService";

export type RoomingRoom = {
  id: number;
  name: string;
  guests: Guest[];
  occupied: number;
  maxGuests: number;
  vacantCount: number;
  isUnavailable: boolean;
};

export type RoomingHouse = {
  id: number;
  name: string;
  rooms: RoomingRoom[];
  guestCount: number;
};

export type Rooming = {
  notAssigned: Guest[];
  houses: RoomingHouse[];
};

export type RoomingSearchResult = Rooming & {
  isSearching: boolean;
  matchedIds: Set<number>;
};

export type RoomingSummary = {
  guests: number;
  assigned: number;
  arrived: number;
  checkedIn: number;
};

export type RoomingSource = Pick<RetreatSnapshot, "guests" | "latestStatuses" | "retreatRooms" | "houses" | "rooms">;

const byName = (left: Guest, right: Guest) => left.name.localeCompare(right.name);

function buildRoom(source: RoomingSource, room: Room, house: House): RoomingRoom | null {
  const retreatRoom = source.retreatRooms.find(item => item.room_id === room.id);
  const guests = source.guests.filter(guest => guest.room_id === room.id).sort(byName);
  const isAvailable = room.is_available && retreatRoom !== undefined;

  if (!isAvailable && guests.length === 0) {
    return null;
  }

  // not_coming guests are shown but do not take a place.
  const occupied = guests.filter(guest => source.latestStatuses.get(guest.id)?.status !== "not_coming").length;
  const maxGuests = retreatRoom?.max_guests ?? 0;

  return {
    id: room.id,
    name: roomsService.getRoomDisplayName(room, house),
    guests,
    occupied,
    maxGuests,
    vacantCount: isAvailable ? Math.max(0, maxGuests - occupied) : 0,
    isUnavailable: !isAvailable,
  };
}

const roomingService = {
  // An assigned taxi with a time wins over the guest arrival_date.
  getArrivalText: (guest: Guest, taxiGuests: TaxiGuest[], taxiRides: TaxiRide[]): string => {
    const rideId = taxiGuests.find(taxiGuest => taxiGuest.guest_id === guest.id)?.ride_id;
    const rideTime = taxiRides.find(ride => ride.id === rideId)?.arrival_datetime;

    return rideTime
      ? dateService.formatDateTime(rideTime)
      : dateService.formatDate(guest.arrival_date);
  },

  // From two characters: keeps only rooms with a matching guest, roommates included. Counts stay untouched.
  filterRooming: (rooming: Rooming, query: string): RoomingSearchResult => {
    const text = query.trim().toLocaleLowerCase();
    const isSearching = text.length > 1;
    const isMatch = (guest: Guest) => isSearching && guest.name.toLocaleLowerCase().includes(text);
    const allGuests = [
      ...rooming.notAssigned,
      ...rooming.houses.flatMap(house => house.rooms.flatMap(room => room.guests)),
    ];
    const matchedIds = new Set(allGuests.filter(isMatch).map(guest => guest.id));

    if (!isSearching) {
      return { ...rooming, isSearching, matchedIds };
    }

    return {
      isSearching,
      matchedIds,
      notAssigned: rooming.notAssigned.filter(isMatch),
      houses: rooming.houses
        .map(house => ({ ...house, rooms: house.rooms.filter(room => room.guests.some(isMatch)) }))
        .filter(house => house.rooms.length > 0),
    };
  },

  // Totals for the whole retreat; search and collapsing do not affect them.
  buildRoomingSummary: (source: Pick<RoomingSource, "guests" | "latestStatuses">): RoomingSummary => {
    const statuses = source.guests.map(guest => source.latestStatuses.get(guest.id)?.status ?? "booked");

    return {
      guests: source.guests.length,
      assigned: source.guests.filter(guest => guest.room_id !== null).length,
      arrived: statuses.filter(status => status === "arrived" || status === "checked_in").length,
      checkedIn: statuses.filter(status => status === "checked_in").length,
    };
  },

  canAssignRooms: (role: string): boolean =>
    getAvailableGuestActions(role, "booked", false, "none").includes("move_room"),

  // Guests without a room whom this role may assign, in alphabetical order.
  getAssignableGuests: (source: RoomingSource, role: string): Guest[] =>
    source.guests
      .filter(guest => guest.room_id === null)
      .filter(guest => getAvailableGuestActions(
        role, source.latestStatuses.get(guest.id)?.status ?? "booked", false, "none"
      ).includes("move_room"))
      .sort(byName),

  buildRooming: (source: RoomingSource): Rooming => {
    const sortedRooms = roomsService.sortRooms(source.rooms, source.houses);
    const houses = [...source.houses]
      .sort((left, right) => left.id - right.id)
      .map(house => {
        const rooms = sortedRooms
          .filter(room => room.house_id === house.id)
          .map(room => buildRoom(source, room, house))
          .filter(room => room !== null);

        return {
          id: house.id,
          name: house.name,
          rooms,
          guestCount: rooms.reduce((total, room) => total + room.guests.length, 0),
        };
      })
      .filter(house => house.rooms.length > 0);

    return { notAssigned: source.guests.filter(guest => guest.room_id === null).sort(byName), houses };
  },
};

export default roomingService;
