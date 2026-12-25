import type { MouseEvent } from "react";
import GuestCardMenu from "@/components/common/GuestCardMenu";
import KeyBadge from "@/components/common/KeyBadge";
import type { KeyStatus } from "@/services/guestKeysService";
import type { GuestMenuAction } from "@/services/guestsService";

export type RoomingGuestCardRow = {
  id: number;
  name: string;
  isOrganizer: boolean;
  keyStatus: KeyStatus;
  arrivalText: string;
  dietText: string;
  statusLabel: string;
  statusClassName: string;
  isPending: boolean;
  isDimmed: boolean;
  menuActions: GuestMenuAction[];
  onEdit?: () => void;
};

export default function RoomingGuestCard(props: { guest: RoomingGuestCardRow }) {
  const strOrganizer = "Organizer";
  const strArrival = "Arrival:";
  const strDiet = "Diet:";
  const guest = props.guest;

  // The whole card opens the form, except the context menu.
  const onCardClick = (event: MouseEvent<HTMLElement>) => {
    if (!(event.target as HTMLElement).closest("details")) {
      guest.onEdit?.();
    }
  };

  return (
    <article
      onClick={onCardClick}
      className={`project-rooming-guest ${guest.onEdit ? "project-rooming-editable" : ""} ${guest.isDimmed ? "project-rooming-dim" : ""}`}
    >
      <div className="project-rooming-guest-title">
        <div className="project-rooming-guest-name">
          {guest.onEdit
            ? <button type="button" title={guest.name} className="project-rooming-name-button">{guest.name}</button>
            : <strong title={guest.name}>{guest.name}</strong>}
          {guest.isOrganizer && <span role="img" aria-label={strOrganizer} className="project-rooming-star">★</span>}
        </div>
        <span className={`project-card-status ${guest.statusClassName}`}><i />{guest.statusLabel}</span>
        <GuestCardMenu actions={guest.menuActions} isPending={guest.isPending} />
      </div>
      <div className="project-rooming-guest-body">
        <div className="project-rooming-guest-info">
          <span>{strArrival} {guest.arrivalText}</span>
          <span className="project-rooming-diet" title={guest.dietText}>{strDiet} {guest.dietText}</span>
        </div>
        <KeyBadge status={guest.keyStatus} />
      </div>
    </article>
  );
}
