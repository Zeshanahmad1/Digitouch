/**
 * Optional real picture for the Digi-Touch backdrop. If the file public/brand/site-bg.jpg exists, it is laid under a dark
 * veil on the sign-in page and on the public portals (the CSS variables below are read by index.css and the sign-in styles).
 * If it does not exist nothing changes: the built-in dark-glass logo scene is used.
 */
export function applySiteBackground(base: string = (import.meta.env.BASE_URL || "/").replace(/\/$/, "")): void {
  if (typeof Image === "undefined" || typeof document === "undefined") return;
  const url = `${base}/brand/site-bg.jpg`;
  const img = new Image();
  img.onload = () => {
    const style = document.documentElement.style;
    style.setProperty("--dt-site-bg", `url("${url}")`);
    style.setProperty("--dt-site-veil", "linear-gradient(180deg, rgba(5, 7, 10, .55), rgba(5, 7, 10, .84))");
  };
  img.src = url;
}
