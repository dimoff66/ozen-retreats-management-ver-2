import db from "./database";
import { getAvailableGuestActions } from "./guestActionsService";
import type { GuestAction } from "./guestActionsService";
import roomsService from "./roomsService";
import { planKeyGive, planKeyMove, planKeyRelease, planKeyReturn } from "./guestKeysService";
import type { GuestKeyChange } from "./guestKeysService";
import type {
  CreateGuest,
  CreateGuestStatus,
  CreateGuestStatusForNewGuest,
  Guest,
  SwapGuestRoomsResult,
  UpdateGuest,
} from "./database";
import { getLatestGuestStatuses } from "./guestStatusesService";
import type { GuestStatusValue } from "./guestStatusesService";

export type GuestMenuAction = {
  id: GuestAction;
  caption: string;
  action: () => void;
};

const guestActionCaptions: Record<GuestAction, string> = {
  move_room: "Change room",
  swap_room: "Swap rooms",
  give_key: "Give key",
  return_key: "Return key",
  mark_arrived: "Mark arrived",
  not_coming: "Not coming",
  check_in: "Check in",
  cancel_check_in: "Cancel check-in",
  cancel_arrival: "Cancel arrival",
};


function canManageGuestRecords(role: string): boolean {
  return role === "admin" || role === "organizer";
}

// Проверяет, можно ли выбрать второго гостя для обмена комнатами.
function canSwapGuests(
  firstGuest: Guest,
  secondGuest: Guest,
  firstStatus: GuestStatusValue,
  secondStatus: GuestStatusValue
): boolean {
  if (firstGuest.id === secondGuest.id) {
    return false;
  }

  if (!firstGuest.room_id || !secondGuest.room_id) {
    return false;
  }

  if (firstGuest.room_id === secondGuest.room_id) {
    return false;
  }

  return firstStatus !== "not_coming" && secondStatus !== "not_coming";
}

const guestsService = {
  getGuests: async (): Promise<Guest[]> => {
    return db.guests.getAll();
  },

  getGuestById: async (id: number): Promise<Guest | null> => {
    return db.guests.getById(id);
  },

  getGuestsByRetreatId: async (retreatId: number): Promise<Guest[]> => {
    return db.guests.getByRetreatId(retreatId);
  },

  getGuestsByRoomId: async (roomId: number): Promise<Guest[]> => {
    return db.guests.getByRoomId(roomId);
  },

  canManageGuestRecords: (role: string): boolean => {
    return canManageGuestRecords(role);
  },

  canSwapGuests: (
    firstGuest: Guest,
    secondGuest: Guest,
    firstStatus: GuestStatusValue,
    secondStatus: GuestStatusValue
  ): boolean => {
    return canSwapGuests(firstGuest, secondGuest, firstStatus, secondStatus);
  },

  // Готовит пункты меню гостя из разрешённых действий и привязывает их к одному обработчику.
  getGuestMenuActions: (
    guest: Guest,
    role: string,
    status: GuestStatusValue,
    onAction: (guest: Guest, action: GuestAction) => void
  ): GuestMenuAction[] => {
    return getAvailableGuestActions(role, status, guest.room_id !== null, guest.key_status).map(id => ({
      id,
      caption: id === "move_room" && guest.room_id === null
        ? "Assign room"
        : guestActionCaptions[id],
      action: () => onAction(guest, id),
    }));
  },

  createGuest: async (guest: CreateGuest, updatedBy: number): Promise<Guest> => {
    const data = { ...normalizeGuest(guest), key_status: "none" as const };
    const status = data.room_id
      ? await prepareRoomStatus(data.retreat_id, data.room_id, updatedBy)
      : undefined;

    return db.guests.create(data, status);
  },

  updateGuest: async (id: number, changes: UpdateGuest, updatedBy: number): Promise<Guest> => {
    const currentGuest = await db.guests.getById(id);

    if (!currentGuest) {
      throw new Error("Guest no longer exists. Reload the list.");
    }

    const data = normalizeGuest({
      retreat_id: changes.retreat_id ?? currentGuest.retreat_id,
      name: changes.name ?? currentGuest.name,
      is_organizer: changes.is_organizer ?? currentGuest.is_organizer,
      key_status: changes.key_status ?? currentGuest.key_status,
      arrival_date: changes.arrival_date ?? currentGuest.arrival_date,
      diet_notes: changes.diet_notes ?? currentGuest.diet_notes,
      room_id: changes.room_id ?? currentGuest.room_id,
    });
    const roomChanged = currentGuest.room_id !== data.room_id;
    const givesKey = !roomChanged && changes.key_status === "issued" && currentGuest.key_status !== "issued";
    let status: CreateGuestStatus | undefined;
    let keyChanges: GuestKeyChange[] = [];

    if (roomChanged && data.room_id) {
      const { guests, latestStatuses } = await loadKeyContext(data.retreat_id);
      const currentStatus = latestStatuses.get(id)?.status ?? "booked";

      if (currentStatus !== "not_coming") {
        await assertRoomHasPlace(data.retreat_id, data.room_id, id, guests, latestStatuses);
      }

      status = {
        ...(await prepareRoomStatus(data.retreat_id, data.room_id, updatedBy, currentStatus)),
        guest_id: id,
      };
      keyChanges = planKeyMove(guests, latestStatuses, [{ guestId: id, roomId: data.room_id }]);
      data.key_status = keyChanges.find(change => change.id === id)?.key_status ?? "none";
    } else if (givesKey) {
      const { guests, latestStatuses } = await loadKeyContext(data.retreat_id);

      keyChanges = planKeyGive(guests, latestStatuses, id);
    } else if (!data.room_id) {
      data.key_status = "none";
    }

    return db.guests.update(id, data, status, keyChanges.filter(change => change.id !== id));
  },

  // Отмечает ключ сданным; другому гостю он не передаётся.
  returnKey: async (guestId: number): Promise<void> => {
    const guest = await db.guests.getById(guestId);

    if (!guest) {
      throw new Error("Guest no longer exists. Reload the list.");
    }

    await db.guests.setKeys(planKeyReturn(await db.guests.getByRetreatId(guest.retreat_id), guestId));
  },

  // Выдаёт ключ гостю и снимает его у соседей по комнате.
  giveKey: async (guestId: number): Promise<void> => {
    const guest = await db.guests.getById(guestId);

    if (!guest) {
      throw new Error("Guest no longer exists. Reload the list.");
    }

    const { guests, latestStatuses } = await loadKeyContext(guest.retreat_id);

    await db.guests.setKeys(planKeyGive(guests, latestStatuses, guestId));
  },

  // Готовит обе стороны обмена комнатами и записи статусов до передачи одной атомарной операции адаптеру.
  swapRooms: async (firstGuestId: number, secondGuestId: number, updatedBy: number): Promise<SwapGuestRoomsResult> => {
    if (firstGuestId === secondGuestId) {
      throw new Error("Choose another guest for the room swap.");
    }

    const [firstGuest, secondGuest] = await Promise.all([
      db.guests.getById(firstGuestId),
      db.guests.getById(secondGuestId),
    ]);

    if (!firstGuest || !secondGuest) {
      throw new Error("One of the guests no longer exists. Reload the list.");
    }

    if (firstGuest.retreat_id !== secondGuest.retreat_id) {
      throw new Error("Guests from different retreats cannot swap rooms.");
    }

    if (!firstGuest.room_id || !secondGuest.room_id) {
      throw new Error("Both guests must have rooms before swapping.");
    }

    if (firstGuest.room_id === secondGuest.room_id) {
      throw new Error("Guests already have the same room.");
    }

    const retreatStatuses = await db.guestStatuses.getByRetreatId(firstGuest.retreat_id);
    const latestStatuses = getLatestGuestStatuses(retreatStatuses);
    const firstCurrentStatus = latestStatuses.get(firstGuest.id)?.status ?? "booked";
    const secondCurrentStatus = latestStatuses.get(secondGuest.id)?.status ?? "booked";

    if (firstCurrentStatus === "not_coming" || secondCurrentStatus === "not_coming") {
      throw new Error("Guests marked as not coming cannot swap rooms.");
    }

    const [firstStatusData, secondStatusData] = await Promise.all([
      prepareRoomStatus(firstGuest.retreat_id, secondGuest.room_id, updatedBy, firstCurrentStatus),
      prepareRoomStatus(secondGuest.retreat_id, firstGuest.room_id, updatedBy, secondCurrentStatus),
    ]);
    const guests = await db.guests.getByRetreatId(firstGuest.retreat_id);
    const keyChanges = planKeyMove(guests, latestStatuses, [
      { guestId: firstGuest.id, roomId: secondGuest.room_id },
      { guestId: secondGuest.id, roomId: firstGuest.room_id },
    ]);
    const getOwnKey = (guestId: number) => keyChanges.find(change => change.id === guestId)?.key_status ?? "none";
    const firstStatus: CreateGuestStatus = {
      ...firstStatusData,
      guest_id: firstGuest.id,
    };
    const secondStatus: CreateGuestStatus = {
      ...secondStatusData,
      guest_id: secondGuest.id,
    };

    return db.guests.swapRooms({
      firstGuestId: firstGuest.id,
      firstGuestChanges: { room_id: secondGuest.room_id, key_status: getOwnKey(firstGuest.id) },
      firstStatus,
      secondGuestId: secondGuest.id,
      secondGuestChanges: { room_id: firstGuest.room_id, key_status: getOwnKey(secondGuest.id) },
      secondStatus,
      keyChanges: keyChanges.filter(change => change.id !== firstGuest.id && change.id !== secondGuest.id),
    });
  },

  deleteGuest: async (id: number): Promise<void> => {
    const guest = await db.guests.getById(id);

    if (guest?.key_status !== "issued") {
      return db.guests.delete(id);
    }

    const { guests, latestStatuses } = await loadKeyContext(guest.retreat_id);
    const keyChanges = planKeyRelease(guests, latestStatuses, [id]);

    return db.guests.delete(id, keyChanges.filter(change => change.id !== id));
  },
};

// Проверяет по свежим данным, что в комнате ретрита есть место для переезжающего гостя.
async function assertRoomHasPlace(
  retreatId: number, roomId: number, guestId: number,
  guests: Guest[], latestStatuses: ReturnType<typeof getLatestGuestStatuses>
): Promise<void> {
  const retreatRooms = await db.retreatRooms.getByRetreatId(retreatId);
  const maxGuests = retreatRooms.find(item => item.room_id === roomId)?.max_guests ?? 0;
  const occupied = guests.filter(guest => guest.room_id === roomId
    && guest.id !== guestId
    && latestStatuses.get(guest.id)?.status !== "not_coming").length;

  if (occupied >= maxGuests) {
    throw new Error("No free places in this room. Reload the list.");
  }
}

// Свежие гости и статусы ретрита для правил ключа.
async function loadKeyContext(retreatId: number) {
  const [guests, statuses] = await Promise.all([
    db.guests.getByRetreatId(retreatId),
    db.guestStatuses.getByRetreatId(retreatId),
  ]);

  return { guests, latestStatuses: getLatestGuestStatuses(statuses) };
}

// Готовит запись статуса для назначенной комнаты. booked используется, только если статуса ещё не было.
async function prepareRoomStatus(
  retreatId: number, roomId: number, updatedBy: number, status: GuestStatusValue = "booked"
): Promise<CreateGuestStatusForNewGuest> {
  const room = await db.rooms.getById(roomId);

  if (!room) {
    throw new Error("Room no longer exists.");
  }

  const house = await db.houses.getById(room.house_id);

  if (!house) {
    throw new Error("House no longer exists.");
  }

  return {
    retreat_id: retreatId,
    status,
    room: roomsService.getRoomDisplayName(room, house),
    updated_by: updatedBy,
  };
}

// Нормализует ввод гостя перед записью и не допускает пустое имя после trim.
function normalizeGuest(guest: CreateGuest): CreateGuest {
  const name = guest.name.trim();

  if (!name) {
    throw new Error("Enter a guest name.");
  }

  return {
    retreat_id: guest.retreat_id,
    name,
    is_organizer: guest.is_organizer ?? false,
    arrival_date: guest.arrival_date || null,
    diet_notes: guest.diet_notes?.trim() || null,
    room_id: guest.room_id ?? null,
    key_status: guest.key_status ?? "none",
  };
}

export default guestsService;
