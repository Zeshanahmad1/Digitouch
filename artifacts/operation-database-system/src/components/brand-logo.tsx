import { useGetOrgSettings } from "@/lib/api-client-react";
import { LOGO_FALLBACK_SVG, resolveBrandLogo } from "@/lib/org-branding";

/** The organization logo, used in the sidebar, sign-in screens, and public pages. */
export function BrandLogo({
  size = 36,
  radius = 10,
  className = "",
}: {
  size?: number;
  radius?: number;
  className?: string;
}) {
  const { data } = useGetOrgSettings();
  const src = resolveBrandLogo(data?.logoUrl);
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      className={className}
      onError={(e) => {
        if (e.currentTarget.src !== LOGO_FALLBACK_SVG) {
          e.currentTarget.src = LOGO_FALLBACK_SVG;
        }
      }}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        objectFit: "cover",
        flex: "none",
        display: "block",
      }}
    />
  );
}
