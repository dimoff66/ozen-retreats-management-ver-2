'use client';

import { useState } from "react";
import type { ChangeEvent } from "react";
import GuestForm from "@/components/guests/GuestForm";
import HouseMapView from "@/components/houseMaps/HouseMapView";
import RoomingGuestCard from "@/components/rooming/RoomingGuestCard";
import RoomingVacantCard from "@/components/rooming/RoomingVacantCard";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { useRetreat } from "@/contexts/RetreatContext";
import type { CreateGuest, Guest, Room } from "@/services/database";
import type { GuestAction } from "@/services/guestActionsService";
import guestsService from "@/services/guestsService";
import guestStatusesService from "@/services/guestStatusesService";
import roomingService from "@/services/roomingService";

type RoomingPanelProps = {
  showTitle: boolean;
};

const notAssignedKey = "not-assigned";

export default function RoomingPanel(props: RoomingPanelProps) {
  const strTitle = "Rooming";
  const strLoading = "Loading guests...";
  const strLoadError = "Failed to load guests.";
  const strNotAssigned = "NOT ASSIGNED";
  const strUnavailable = "Unavailable";
  const strEmpty = "No rooms are available for this retreat.";

  const strNoValue = "—";
  const strSearch = "Search guests";
  const strNoMatches = "No guests found";
  const strAssigned = "assigned";
  const strArrived = "arrived";
  const strCheckedIn = "checked in";
  const strActionError = "Failed to update the guest.";

  const retreatContext = useRetreat();
  const { currentUser } = useCurrentUser();
  const [mapSelection, setMapSelection] = useState<{ guest: Guest; mode: "room" | "guest" } | null>(null);
  const [pendingGuestIds, setPendingGuestIds] = useState<Set<number>>(new Set());
  const [actionError, setActionError] = useState("");
  const [isAssigning, setIsAssigning] = useState(false);
  // guest is null for a new guest; roomId presets the room of a new one.
  const [guestForm, setGuestForm] = useState<{ guest: Guest | null; roomId: number | null } | null>(null);
  const [query, setQuery] = useState("");
  // Separate from `collapsed`, so clearing the search restores the previous state.
  const [searchCollapsed, setSearchCollapsed] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const snapshot = retreatContext.snapshot;

  if (retreatContext.error) {
    return <div className="project-state-message project-state-error">{strLoadError}</div>;
  }

  if (retreatContext.isLoading || !snapshot) {
    return <div className="project-state-message">{strLoading}</div>;
  }

  const fullRooming = roomingService.buildRooming(snapshot);
  const rooming = roomingService.filterRooming(fullRooming, query);
  const closedKeys = rooming.isSearching ? searchCollapsed : collapsed;
  const formatCount = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  const summary = roomingService.buildRoomingSummary(snapshot);
  const summaryItems = [
    formatCount(summary.guests, "guest"),
    `${summary.assigned} ${strAssigned}`,
    `${summary.arrived} ${strArrived}`,
    `${summary.checkedIn} ${strCheckedIn}`,
  ];
  // Totals come from the unfiltered data.
  const roomCounts = new Map(fullRooming.houses.map(house => [house.id, house.rooms.length]));

  const onQueryChange = (event: ChangeEvent<HTMLInputElement>) => {
    setQuery(event.target.value);
    setSearchCollapsed(new Set());
  };

  const toggle = (key: string) => {
    const setKeys = rooming.isSearching ? setSearchCollapsed : setCollapsed;

    setKeys(current => {
      const next = new Set(current);

      if (!next.delete(key)) {
        next.add(key);
      }

      return next;
    });
  };

  const runGuestAction = async (guestId: number, action: () => Promise<void>) => {
    if (pendingGuestIds.has(guestId)) {
      return;
    }

    setPendingGuestIds(current => new Set(current).add(guestId));
    setActionError("");

    try {
      await action();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : strActionError);
    } finally {
      setPendingGuestIds(current => {
        const next = new Set(current);
        next.delete(guestId);
        return next;
      });
    }
  };

  const onGuestAction = (guest: Guest, action: GuestAction) => {
    if (action === "move_room" || action === "swap_room") {
      setActionError("");
      setMapSelection({ guest, mode: action === "move_room" ? "room" : "guest" });
    } else if (action === "give_key" || action === "return_key") {
      void runGuestAction(guest.id, () => action === "give_key" ? retreatContext.giveKey(guest.id) : retreatContext.returnKey(guest.id));
    } else if (guestStatusesService.isStatusAction(action)) {
      const status = snapshot.latestStatuses.get(guest.id)?.status ?? "booked";

      void runGuestAction(guest.id, () => retreatContext.applyStatusAction(guest.id, status, action, guest.room_id));
    }
  };

  const onVacantGuestSelect = async (guestId: number, roomId: number) => {
    setIsAssigning(true);

    await runGuestAction(guestId, () => retreatContext.updateGuest(guestId, { room_id: roomId }));
    setIsAssigning(false);
  };

  const onFormCancelActionClick = () => {
    setGuestForm(null);
    setActionError("");
  };

  const onFormSaveActionClick = async (data: CreateGuest) => {
    setActionError("");

    try {
      if (guestForm?.guest) {
        await retreatContext.updateGuest(guestForm.guest.id, data);
      } else {
        await retreatContext.createGuest(data);
      }

      setGuestForm(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : strActionError);
    }
  };

  const onRoomSelectActionClick = async (room: Room) => {
    if (mapSelection) {
      await retreatContext.updateGuest(mapSelection.guest.id, { room_id: room.id });
      setMapSelection(null);
    }
  };

  const onGuestSwapActionClick = async (targetGuest: Guest) => {
    if (mapSelection) {
      await retreatContext.swapRooms(mapSelection.guest.id, targetGuest.id);
      setMapSelection(null);
    }
  };

  const onMapCancelActionClick = () => {
    setMapSelection(null);
  };

  const canEdit = currentUser ? guestsService.canManageGuestRecords(currentUser.role) : false;

  const openGuestForm = (guest: Guest | null, roomId: number | null) => {
    setActionError("");
    setGuestForm({ guest, roomId });
  };

  const prepareGuest = (guest: Guest) => {
    const status = snapshot.latestStatuses.get(guest.id)?.status ?? "booked";

    return {
      id: guest.id,
      name: guest.name,
      isDimmed: rooming.isSearching && !rooming.matchedIds.has(guest.id),
      isOrganizer: guest.is_organizer,
      keyStatus: guest.key_status,
      arrivalText: roomingService.getArrivalText(guest, snapshot.taxiGuests, snapshot.taxiRides) || strNoValue,
      dietText: guest.diet_notes || strNoValue,
      isPending: pendingGuestIds.has(guest.id),
      onEdit: canEdit ? () => openGuestForm(guest, guest.room_id) : undefined,
      menuActions: currentUser
        ? guestsService.getGuestMenuActions(guest, currentUser.role, status, onGuestAction)
        : [],
      statusLabel: guestStatusesService.getStatusLabel(status),
      statusClassName: guestStatusesService.getStatusBadgeClassName(status),
    };
  };

  const role = currentUser?.role ?? "";
  const canAssign = roomingService.canAssignRooms(role);
  const assignableGuests = roomingService.getAssignableGuests(snapshot, role);
  const notAssigned = {
    guests: rooming.notAssigned.map(prepareGuest),
    isOpen: !closedKeys.has(notAssignedKey),
    onToggle: () => toggle(notAssignedKey),
  };
  const houses = rooming.houses.map(house => {
    const key = `house-${house.id}`;

    return {
      id: house.id,
      name: house.name,
      summary: `${formatCount(roomCounts.get(house.id) ?? 0, "room")} · ${formatCount(house.guestCount, "guest")}`,
      isOpen: !closedKeys.has(key),
      onToggle: () => toggle(key),
      rooms: house.rooms.map(room => ({
        ...room,
        guests: room.guests.map(prepareGuest),
        vacantPlaces: Array.from({ length: room.vacantCount }, (_, index) => ({
          key: `vacant-${index}`,
          onGuestSelect: (guestId: number) => void onVacantGuestSelect(guestId, room.id),
          onNewGuest: () => openGuestForm(null, room.id),
        })),
      })),
    };
  });

  const renderChevron = () => (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="project-rooming-chevron">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );

  const renderGuest = (guest: ReturnType<typeof prepareGuest>) => (
    <RoomingGuestCard key={guest.id} guest={guest} />
  );

  if (mapSelection) {
    return (
      <HouseMapView
        openMode="selection"
        guest={mapSelection.guest}
        initialSelectionMode={mapSelection.mode}
        onRoomSelectActionClick={onRoomSelectActionClick}
        onGuestSwapActionClick={onGuestSwapActionClick}
        onCancelActionClick={onMapCancelActionClick}
      />
    );
  }

  return (
    <div className="project-rooming">
      {props.showTitle && <div className="project-section-heading"><h2>{strTitle}</h2></div>}
      <input
        type="search"
        value={query}
        onChange={onQueryChange}
        placeholder={strSearch}
        aria-label={strSearch}
        className="project-rooming-search"
      />
      <div className="project-rooming-summary">
        {summaryItems.map(item => <span key={item}>{item}</span>)}
      </div>
      {actionError && <div role="alert" className="text-red-600">{actionError}</div>}
      {notAssigned.guests.length > 0 && (
        <section>
          <button type="button" aria-expanded={notAssigned.isOpen} onClick={notAssigned.onToggle} className="project-rooming-toggle project-rooming-unassigned">
            <h3>{strNotAssigned} · {notAssigned.guests.length} {renderChevron()}</h3>
          </button>
          {notAssigned.isOpen && <div className="project-rooming-grid">{notAssigned.guests.map(renderGuest)}</div>}
        </section>
      )}
      {houses.length === 0 && !rooming.isSearching && <p className="project-empty-message">{strEmpty}</p>}
      {houses.length === 0 && notAssigned.guests.length === 0 && rooming.isSearching && (
        <p className="project-empty-message">{strNoMatches}</p>
      )}
      {houses.map(house => (
        <section key={house.id}>
          <button type="button" aria-expanded={house.isOpen} onClick={house.onToggle} className="project-rooming-toggle">
            <h3>{house.name} {renderChevron()}</h3>
            <small>{house.summary}</small>
          </button>
          {house.isOpen && (
            <div className="project-rooming-rooms">
              {house.rooms.map(room => (
                <div key={room.id} className="project-rooming-room">
                  <div className="project-rooming-room-heading">
                    <strong>{room.name}</strong>
                    {room.isUnavailable && <em>{strUnavailable}</em>}
                    <span>{room.occupied} / {room.maxGuests}</span>
                  </div>
                  {room.guests.map(renderGuest)}
                  {room.vacantPlaces.map(place => (
                    <RoomingVacantCard
                      key={place.key}
                      roomName={room.name}
                      guests={assignableGuests}
                      canAssign={canAssign}
                      isDimmed={rooming.isSearching}
                      isDisabled={isAssigning}
                      onGuestSelect={place.onGuestSelect}
                      onNewGuest={place.onNewGuest}
                    />
                  ))}
                </div>
              ))}
            </div>
          )}
        </section>
      ))}
      {guestForm && retreatContext.retreat && (
        <GuestForm
          guest={guestForm.guest}
          retreatId={retreatContext.retreat.id}
          initialRoomId={guestForm.roomId}
          onSaveActionClick={onFormSaveActionClick}
          onCancelActionClick={onFormCancelActionClick}
        />
      )}
    </div>
  );
}
