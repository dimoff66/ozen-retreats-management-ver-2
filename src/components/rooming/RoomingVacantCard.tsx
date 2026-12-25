import type { ChangeEvent } from "react";

type RoomingVacantCardProps = {
  roomName: string;
  guests: { id: number; name: string }[];
  canAssign: boolean;
  isDisabled: boolean;
  isDimmed: boolean;
  onGuestSelect: (guestId: number) => void;
  onNewGuest: () => void;
};

export default function RoomingVacantCard(props: RoomingVacantCardProps) {
  const strVacant = "vacant";
  const strSelectGuest = "Select guest";
  const strNewGuest = "New guest";
  const strAssign = "Assign guest to";
  const newGuestValue = "new";

  const onSelectChange = (event: ChangeEvent<HTMLSelectElement>) => {
    if (event.target.value === newGuestValue) {
      props.onNewGuest();
    } else if (event.target.value) {
      props.onGuestSelect(Number(event.target.value));
    }
  };

  return (
    <article className={`project-rooming-guest project-rooming-vacant ${props.isDimmed ? "project-rooming-dim" : ""}`}>
      <div className="project-rooming-guest-title">
        <em className="project-rooming-guest-name">{strVacant}</em>
        {props.canAssign && (
          <select
            value=""
            onChange={onSelectChange}
            disabled={props.isDisabled}
            aria-label={`${strAssign} ${props.roomName}`}
          >
            <option value="">{strSelectGuest}</option>
            <option value={newGuestValue}>{strNewGuest}</option>
            {props.guests.map(guest => <option key={guest.id} value={guest.id}>{guest.name}</option>)}
          </select>
        )}
      </div>
    </article>
  );
}
