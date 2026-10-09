import { useUser } from "@clerk/react";

/** Profile picture (from the account) or initials when none is set. */
export function UserAvatar({
  name,
  size = 32,
  className = "sb-avatar",
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  const { user } = useUser();
  const initials =
    name
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "??";
  const style = { width: size, height: size };
  if (user?.hasImage && user.imageUrl) {
    return (
      <img
        src={user.imageUrl}
        alt=""
        aria-hidden="true"
        className={className}
        style={{ ...style, objectFit: "cover", padding: 0 }}
      />
    );
  }
  return (
    <span className={className} aria-hidden="true" style={style}>
      {initials}
    </span>
  );
}
