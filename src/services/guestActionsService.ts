import type { KeyStatus } from "./guestKeysService";
import guestStatusesService from "./guestStatusesService";
import type { GuestStatusAction, GuestStatusValue } from "./guestStatusesService";

export type GuestAction =
  | "move_room"
  | "swap_room"
  | "give_key"
  | "return_key"
  | GuestStatusAction;

// Определяет допустимые действия с гостем по роли, текущему статусу и наличию комнаты и ключа.
export function getAvailableGuestActions(
  role: string,
  status: GuestStatusValue,
  hasRoom: boolean,
  keyStatus: KeyStatus
): GuestAction[] {
  const actions: GuestAction[] = [];
  const canManageRooms = role === "admin" || role === "organizer";
  const canManageStatus = role === "admin" || role === "manager";

  if (canManageRooms && status !== "not_coming") {
    actions.push("move_room");

    if (hasRoom) {
      actions.push("swap_room");
    }
  }

  if (canManageStatus) {
    actions.push(...guestStatusesService.getAvailableStatusActions(status));
  }

  const canGiveKey = role === "admin" || role === "manager" || role === "organizer";

  if (canGiveKey && hasRoom && keyStatus !== "issued" && status !== "not_coming") {
    actions.push("give_key");
  }

  if (canGiveKey && hasRoom && keyStatus === "issued") {
    actions.push("return_key");
  }

  return actions;
}
