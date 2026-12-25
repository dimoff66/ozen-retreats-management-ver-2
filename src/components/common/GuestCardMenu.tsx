import type { MouseEvent } from "react";
import type { GuestMenuAction } from "@/services/guestsService";

type GuestCardMenuProps = {
  actions: GuestMenuAction[];
  isPending: boolean;
};

export default function GuestCardMenu(props: GuestCardMenuProps) {
  const strGuestActions = "Guest actions";

  if (props.actions.length === 0) {
    return null;
  }

  const menuActions = props.actions.map(menuAction => {
    const onClickHandler = (event: MouseEvent<HTMLButtonElement>) => {
      event.currentTarget.closest("details")?.removeAttribute("open");
      menuAction.action();
    };

    return { ...menuAction, onClickHandler };
  });

  return (
    <details className="project-card-menu">
      <summary aria-label={strGuestActions} title={strGuestActions}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current">
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </summary>
      <div className="project-card-menu-popover">
        {menuActions.map(menuAction => (
          <button key={menuAction.id} type="button" disabled={props.isPending} onClick={menuAction.onClickHandler}>
            {menuAction.caption}
          </button>
        ))}
      </div>
    </details>
  );
}
