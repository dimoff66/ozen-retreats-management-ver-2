import type { KeyStatus } from "@/services/guestKeysService";

type KeyBadgeProps = {
  status: KeyStatus;
  compact?: boolean;
};

export default function KeyBadge(props: KeyBadgeProps) {
  const strHasKey = "Has key";
  const strKeyReturned = "Key returned";

  if (props.status === "none") {
    return null;
  }

  const isReturned = props.status === "returned";
  const caption = isReturned ? strKeyReturned : strHasKey;

  return (
    <span
      className={`project-key-badge ${isReturned ? "project-key-badge-returned" : ""} ${props.compact ? "project-key-badge-compact" : ""}`}
      role="img"
      aria-label={caption}
      title={caption}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 fill-none stroke-current" strokeWidth="2">
        <circle cx="8" cy="15" r="4.5" />
        <path d="m11 12 9-9M16 7l3 3" />
      </svg>
      {!props.compact && caption}
    </span>
  );
}
