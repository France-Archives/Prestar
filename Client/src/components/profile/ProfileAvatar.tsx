import { Camera } from "lucide-react";

interface ProfileAvatarProps {
  name: string;
  photoUrl?: string | null;
  size?: "sm" | "md" | "lg";
  onChangePhoto?: () => void;
  className?: string;
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase() || "?";
}

/** Shared circular avatar used in the header, profile drawer, and /app/profile. */
export default function ProfileAvatar({
  name,
  photoUrl = null,
  size = "md",
  onChangePhoto,
  className = "",
}: ProfileAvatarProps) {
  const initials = getInitials(name);

  return (
    <div className={`p-avatar p-avatar--${size} ${className}`.trim()}>
      <span className="p-avatar__circle" aria-hidden={Boolean(onChangePhoto)}>
        {photoUrl ? (
          <img
            src={photoUrl}
            alt={`Profile photo of ${name}`}
            className="p-avatar__img"
            width={size === "lg" ? 88 : size === "md" ? 72 : 44}
            height={size === "lg" ? 88 : size === "md" ? 72 : 44}
            decoding="async"
          />
        ) : (
          <span className="p-avatar__initials">{initials}</span>
        )}
      </span>
      {onChangePhoto && (
        <button
          type="button"
          className="p-avatar__cam-hit"
          aria-label="Change profile photo"
          title="Change profile photo"
          onClick={onChangePhoto}
        >
          <span className="p-avatar__cam-badge" aria-hidden="true">
            <Camera size={14} strokeWidth={2.1} />
          </span>
        </button>
      )}
    </div>
  );
}
