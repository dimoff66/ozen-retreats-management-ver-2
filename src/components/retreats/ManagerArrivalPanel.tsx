'use client';

import { useEffect, useState } from "react";
import type { Guest, Room, TaxiRide } from "@/services/database";
import guestStatusesService from "@/services/guestStatusesService";
import type { GuestStatusAction, GuestStatusValue } from "@/services/guestStatusesService";
import type { GuestAction } from "@/services/guestActionsService";
import HouseMapView from "@/components/houseMaps/HouseMapView";
import GuestsCards from "@/components/retreats/GuestsCards";
import type { GuestCardRow } from "@/components/retreats/GuestsCards";
import type { GuestMenuAction } from "@/services/guestsService";
import dateService from "@/services/dateService";
import guestsService from "@/services/guestsService";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { useRetreat } from "@/contexts/RetreatContext";

type ManagerArrivalPanelProps = {
  mode: "meeting" | "check-in";
  showTitle?: boolean;
};

type GuestRow = {
  guest: Guest;
  roomName: string;
  houseName: string;
  houseId: number | null;
  taxiNumber: string;
  taxiRideId: number | null;
  status: GuestStatusValue;
};

type MeetingTaxiRide = {
  ride: TaxiRide;
  number: number;
  arrivalTime: string;
  arrivalTimestamp: number;
};

type MeetingTaxiGroup = {
  rides: MeetingTaxiRide[];
  firstArrivalTimestamp: number;
  label: string;
};

type ArrivalGuestCardRow = GuestCardRow & Pick<GuestRow, "houseName" | "houseId" | "taxiRideId" | "status">;

export default function ManagerArrivalPanel(props: ManagerArrivalPanelProps) {
  const strTitle = props.mode === "meeting" ? "Meeting" : "Check in";
  const strLoading = "Loading...";
  const strLoadError = "Failed to load meeting data.";
  const strKeyError = "Failed to update the key.";
  const strStatusError = "Failed to update guest status.";
  const strNoRides = "No taxi rides for this retreat.";
  const strNoGuests = "No guests available.";
  const strTaxi = "Taxi";
  const strDriver = "Driver";
  const strPassengers = "guests";
  const strRoomUnknown = "-";
  const strNoHouse = "No assigned house";
  const strNoTaxi = "No taxi assigned";
  const strSetArrived = "SET ARRIVED";
  const strCheckIn = "Check in";
  const { currentUser } = useCurrentUser();
  const retreatContext = useRetreat();
  const guests = retreatContext.snapshot?.guests ?? [];
  const rides = retreatContext.snapshot?.taxiRides ?? [];
  const taxiGuests = retreatContext.snapshot?.taxiGuests ?? [];
  const houses = retreatContext.snapshot?.houses ?? [];
  const statuses = new Map(
    Array.from(retreatContext.snapshot?.latestStatuses ?? [], ([guestId, status]) => [guestId, status.status])
  );
  const isSnapshotLoading = retreatContext.isLoading || !retreatContext.snapshot;
  const [selectedRideId, setSelectedRideId] = useState<number | null>(null);
  const [pendingGuestIds, setPendingGuestIds] = useState<Set<number>>(new Set());
  const [mapGuest, setMapGuest] = useState<Guest | null>(null);
  const [mapSelectionMode, setMapSelectionMode] = useState<"room" | "guest">("room");
  const [error, setError] = useState("");
  const sortedRides = [...rides].sort((left, right) => {
    const timeDifference = Date.parse(left.arrival_datetime) - Date.parse(right.arrival_datetime);

    return timeDifference || left.id - right.id;
  });
  const systemNow = new Date();
  const retreatClock = retreatContext.retreat
    ? new Date(`${retreatContext.retreat.start_date}T${String(systemNow.getHours()).padStart(2, "0")}:${String(systemNow.getMinutes()).padStart(2, "0")}:${String(systemNow.getSeconds()).padStart(2, "0")}`)
    : null;
  const nearestRideId = retreatClock && sortedRides.length > 0
    ? sortedRides.reduce((nearestRide, ride) => {
        const nearestDifference = Math.abs(Date.parse(nearestRide.arrival_datetime) - retreatClock.getTime());
        const rideDifference = Math.abs(Date.parse(ride.arrival_datetime) - retreatClock.getTime());

        return rideDifference < nearestDifference ? ride : nearestRide;
      }).id
    : null;
  const selectedRideIsAvailable = selectedRideId !== null
    && sortedRides.some(ride => ride.id === selectedRideId);
  const activeSelectedRideId = selectedRideIsAvailable ? selectedRideId : nearestRideId;

  useEffect(() => {
    if (!selectedRideIsAvailable && selectedRideId !== nearestRideId) {
      setSelectedRideId(nearestRideId);
    }
  }, [nearestRideId, selectedRideId, selectedRideIsAvailable]);

  const onRideSelect = (rideId: number) => {
    setSelectedRideId(rideId);
  };

  const onGuestStatusAction = async (
    guestRow: GuestRow,
    action: GuestStatusAction
  ) => {
    if (!currentUser || pendingGuestIds.has(guestRow.guest.id)) {
      return;
    }

    setPendingGuestIds(current => new Set(current).add(guestRow.guest.id));
    setError("");

    try {
      await retreatContext.applyStatusAction(
        guestRow.guest.id,
        guestRow.status,
        action,
        guestRow.guest.room_id
      );
    } catch {
      setError(strStatusError);
    } finally {
      setPendingGuestIds(current => {
        const next = new Set(current);
        next.delete(guestRow.guest.id);
        return next;
      });
    }
  };

  const onKeyAction = async (guestId: number, command: (id: number) => Promise<void>) => {
    if (pendingGuestIds.has(guestId)) {
      return;
    }

    setPendingGuestIds(current => new Set(current).add(guestId));
    setError("");

    try {
      await command(guestId);
    } catch {
      setError(strKeyError);
    } finally {
      setPendingGuestIds(current => {
        const next = new Set(current);
        next.delete(guestId);
        return next;
      });
    }
  };

  const onGuestMenuAction = (
    guestRow: GuestRow,
    action: GuestAction
  ) => {
    if (action === "move_room" || action === "swap_room") {
      setMapGuest(guestRow.guest);
      setMapSelectionMode(action === "move_room" ? "room" : "guest");
      return;
    }

    if (action === "give_key" || action === "return_key") {
      void onKeyAction(guestRow.guest.id, action === "give_key" ? retreatContext.giveKey : retreatContext.returnKey);
      return;
    }

    if (guestStatusesService.isStatusAction(action)) {
      void onGuestStatusAction(guestRow, action);
    }
  };

  const onRoomSelectActionClick = async (room: Room) => {
    if (!mapGuest) {
      throw new Error(strStatusError);
    }

    await retreatContext.updateGuest(mapGuest.id, { room_id: room.id });
    setMapGuest(null);
  };

  const onGuestSwapActionClick = async (targetGuest: Guest) => {
    if (!mapGuest?.room_id || !targetGuest.room_id) {
      throw new Error(strStatusError);
    }

    await retreatContext.swapRooms(mapGuest.id, targetGuest.id);
    setMapGuest(null);
  };

  const onMapCancelActionClick = () => {
    setMapGuest(null);
  };

  const meetingTaxiRides: MeetingTaxiRide[] = sortedRides.map((ride, index) => {
    const arrivalDate = new Date(ride.arrival_datetime);
    const arrivalTime = arrivalDate.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });

    return {
      ride,
      number: index + 1,
      arrivalTime,
      arrivalTimestamp: arrivalDate.getTime(),
    };
  });
  const meetingTaxiGroups: MeetingTaxiGroup[] = [];

  meetingTaxiRides.forEach(taxiRide => {
    const currentGroup = meetingTaxiGroups[meetingTaxiGroups.length - 1];
    const belongsToCurrentGroup = currentGroup
      && taxiRide.arrivalTimestamp - currentGroup.firstArrivalTimestamp <= 15 * 60 * 1000;

    if (currentGroup && belongsToCurrentGroup) {
      currentGroup.rides.push(taxiRide);
      return;
    }

    meetingTaxiGroups.push({
      rides: [taxiRide],
      firstArrivalTimestamp: taxiRide.arrivalTimestamp,
      label: "",
    });
  });

  const meetingGroupColorByRideId = new Map<number, number>();

  meetingTaxiGroups.forEach((group, groupIndex) => {
    const firstRide = group.rides[0];
    const lastRide = group.rides[group.rides.length - 1];
    const taxiNumbers = group.rides.map(taxiRide => taxiRide.number).join(",");
    const timeLabel = firstRide.arrivalTime === lastRide.arrivalTime
      ? firstRide.arrivalTime
      : `${firstRide.arrivalTime}-${lastRide.arrivalTime}`;

    group.label = `${strTaxi} ${taxiNumbers}: ${timeLabel}`;
    group.rides.forEach(taxiRide => {
      meetingGroupColorByRideId.set(taxiRide.ride.id, groupIndex % 6);
    });
  });

  const selectedMeetingGroupIndex = meetingTaxiGroups.findIndex(group => (
    group.rides.some(taxiRide => taxiRide.ride.id === activeSelectedRideId)
  ));
  const orderedMeetingTaxiGroups = selectedMeetingGroupIndex > 0
    ? [
        ...meetingTaxiGroups.slice(selectedMeetingGroupIndex),
        ...meetingTaxiGroups.slice(0, selectedMeetingGroupIndex),
      ]
    : meetingTaxiGroups;
  const meetingGroupByRideId = new Map<number, { label: string; order: number }>();

  orderedMeetingTaxiGroups.forEach((group, order) => {
    group.rides.forEach(taxiRide => {
      meetingGroupByRideId.set(taxiRide.ride.id, { label: group.label, order });
    });
  });

  const rideRows = meetingTaxiRides.map(taxiRide => {
    const rideGuestAssignments = taxiGuests.filter(taxiGuest => taxiGuest.ride_id === taxiRide.ride.id);
    const passengerCount = rideGuestAssignments.length;
    const isSelected = taxiRide.ride.id === activeSelectedRideId;
    const onChange = () => {
      onRideSelect(taxiRide.ride.id);
    };

    const groupColorIndex = meetingGroupColorByRideId.get(taxiRide.ride.id) ?? 0;
    const groupClassName = `project-meeting-taxi-group-${groupColorIndex}`;
    const cardClassName = isSelected
      ? `project-meeting-taxi-card ${groupClassName} project-meeting-taxi-card-selected`
      : `project-meeting-taxi-card ${groupClassName}`;

    return {
      id: taxiRide.ride.id,
      number: `${strTaxi} ${taxiRide.number}`,
      arrivalTime: taxiRide.arrivalTime,
      arrivalDate: dateService.formatDate(taxiRide.ride.arrival_datetime),
      driver: taxiRide.ride.driver_name || strDriver,
      passengerCount: `${passengerCount} ${strPassengers}`,
      isSelected,
      cardClassName,
      onChange,
    };
  });
  const taxiNumberById = new Map(meetingTaxiRides.map(taxiRide => [
    taxiRide.ride.id,
    `${strTaxi} ${taxiRide.number}`,
  ]));
  const sortedHouseIds = [...houses].sort((left, right) => left.id - right.id).map(house => house.id);
  const houseOrderById = new Map(sortedHouseIds.map((houseId, index) => [houseId, index]));
  const meetingGroupStride = houses.length + 1;
  const guestRows = guests.map((guest): GuestRow => {
    const room = retreatContext.findRoom(guest.room_id);
    const house = retreatContext.findHouse(room?.house_id);
    const roomName = retreatContext.getRoomDisplayNameById(guest.room_id) || strRoomUnknown;
    const taxiAssignment = retreatContext.findTaxiGuest(guest.id);

    return {
      guest,
      roomName,
      houseName: house?.name ?? strNoHouse,
      houseId: house?.id ?? null,
      taxiNumber: taxiAssignment
        ? taxiNumberById.get(taxiAssignment.ride_id) ?? strNoTaxi
        : strNoTaxi,
      taxiRideId: taxiAssignment?.ride_id ?? null,
      status: statuses.get(guest.id) ?? "booked",
    };
  }).sort((left, right) => (left.houseId ?? Number.MAX_SAFE_INTEGER) - (right.houseId ?? Number.MAX_SAFE_INTEGER)
    || left.roomName.localeCompare(right.roomName)
    || left.guest.name.localeCompare(right.guest.name));
  const guestCardRows: ArrivalGuestCardRow[] = guestRows.map(guestRow => {
    const menuActions: GuestMenuAction[] = currentUser
      ? guestsService.getGuestMenuActions(
          guestRow.guest,
          currentUser.role,
          guestRow.status,
          (_guest, action) => onGuestMenuAction(guestRow, action)
        )
      : [];

    return {
      ...guestRow,
      statusLabel: guestStatusesService.getStatusLabel(guestRow.status),
      statusBadgeClassName: guestStatusesService.getStatusBadgeClassName(guestRow.status),
      isPending: pendingGuestIds.has(guestRow.guest.id),
      showStatus: true,
      keyStatus: guestRow.guest.key_status,
      fallbackCaption: props.mode === "check-in"
        && guestRow.houseId !== null
        && guestRow.status === "checked_in"
        ? guestStatusesService.getStatusLabel("checked_in")
        : "",
      menuActions,
    };
  });
  const hasRideRows = rideRows.length > 0;
  const getGuestCardGroup = (guestRow: ArrivalGuestCardRow) => {
    if (props.mode === "meeting") {
      const meetingGroup = guestRow.taxiRideId === null
        ? null
        : meetingGroupByRideId.get(guestRow.taxiRideId) ?? null;
      const mainGroupLabel = meetingGroup?.label ?? strNoTaxi;
      const mainGroupOrder = meetingGroup?.order ?? orderedMeetingTaxiGroups.length;
      const houseOrder = guestRow.houseId === null
        ? houses.length
        : houseOrderById.get(guestRow.houseId) ?? houses.length;

      return {
        groupLabel: `${mainGroupLabel} | ${guestRow.houseName}`,
        groupIndex: mainGroupOrder * meetingGroupStride + houseOrder,
        actionButton: guestStatusesService.getNextStatus(guestRow.status, "mark_arrived")
          ? {
              caption: strSetArrived,
              action: () => {
                void onGuestStatusAction(guestRow, "mark_arrived");
              },
            }
          : null,
      };
    }

    if (guestRow.houseId === null) {
      return null;
    }

    if (guestRow.status === "arrived") {
      return {
        groupLabel: guestStatusesService.getStatusLabel("arrived"),
        groupIndex: 0,
        actionButton: guestStatusesService.getNextStatus(guestRow.status, "check_in")
          ? {
              caption: strCheckIn,
              action: () => {
                void onGuestStatusAction(guestRow, "check_in");
              },
            }
          : null,
      };
    }

    if (guestRow.status === "booked") {
      return {
        groupLabel: guestStatusesService.getStatusLabel("booked"),
        groupIndex: 1,
        actionButton: null,
      };
    }

    if (guestRow.status === "checked_in") {
      return {
        groupLabel: guestStatusesService.getStatusLabel("checked_in"),
        groupIndex: 2,
        actionButton: null,
      };
    }

    return null;
  };

  if (mapGuest) {
    return (
      <HouseMapView
        openMode="selection"
        guest={mapGuest}
        initialSelectionMode={mapSelectionMode}
        onRoomSelectActionClick={onRoomSelectActionClick}
        onGuestSwapActionClick={onGuestSwapActionClick}
        onCancelActionClick={onMapCancelActionClick}
      />
    );
  }

  return (
    <section>
      {(props.showTitle ?? true) && <h2 className="mb-4 text-xl font-bold">{strTitle}</h2>}
      {error && <p role="alert" className="mb-4 text-red-600">{error}</p>}
      {retreatContext.error && <p role="alert" className="mb-4 text-red-600">{strLoadError}</p>}
      {isSnapshotLoading && <p>{strLoading}</p>}
      {!isSnapshotLoading && props.mode === "meeting" && (
        <>
          <div className="project-meeting-taxi-grid">
            {rideRows.map(ride => (
              <label key={ride.id} className={ride.cardClassName}>
                <input type="radio" name="meeting-taxi" checked={ride.isSelected} onChange={ride.onChange} className="project-meeting-taxi-checkbox" />
                <span className="project-meeting-taxi-number">{ride.number}</span>
                <strong>{ride.arrivalTime}</strong>
                <span className="project-taxi-date">{ride.arrivalDate}</span>
                <span>{ride.driver}</span>
                <small>{ride.passengerCount}</small>
              </label>
            ))}
          </div>
          {!hasRideRows && <p className="mt-4 text-gray-600">{strNoRides}</p>}
        </>
      )}
      {!isSnapshotLoading && (
        <GuestsCards
          guests={guestCardRows}
          getGuestCardGroup={getGuestCardGroup}
          emptyMessage={strNoGuests}
        />
      )}
    </section>
  );
}