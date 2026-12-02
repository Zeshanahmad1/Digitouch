import { useUser } from "@clerk/react";

/** Profile picture (explicit imageUrl, signed-in user photo, or initials when none is set). */
export function UserAvatar({
  name,
  imageUrl,
  size = 32,
  className = "sb-avatar",
}: {
  name: string;
  imageUrl?: string | null;
  size?: number;
  className?: string;
}) {
  const { user } = useUser();
  const initials =
    String(name || "")
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "??";
  const style = { width: size, height: size };
  const resolved = imageUrl !== undefined ? imageUrl || "" : user?.hasImage ? user.imageUrl : "";
  if (resolved) {
    return (
      <img
        src={resolved}
        alt=""
        aria-hidden="true"
        className={className}
        style={{ ...style, objectFit: "cover", padding: 0, borderRadius: "9999px" }}
      />
    );
  }
  return (
    <span className={className} aria-hidden="true" style={style}>
      {initials}
    </span>
  );
}
