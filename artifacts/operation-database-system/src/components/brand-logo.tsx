const base = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");

/** The Digi-Touch logo, used in the sidebar and on every public page. Decorative: the brand name is always printed next to it. */
export function BrandLogo({ size = 36, radius = 10 }: { size?: number; radius?: number }) {
  return <img src={`${base}/digi-touch-logo.jpg`} alt="" width={size} height={size} style={{ width: size, height: size, borderRadius: radius, objectFit: "cover", flex: "none", display: "block" }} />;
}
