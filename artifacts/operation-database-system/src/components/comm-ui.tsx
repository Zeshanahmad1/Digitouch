/** Shared bits for People, chat windows and calls: styles (injected once), avatar. */
import { useEffect } from "react";

export const COMM_CSS = `
/* People + channels block inside Team chat. Uses the same tokens, radii and type scale as the conversation list next to it. */
.pp-wrap{max-height:420px;overflow-y:auto;overflow-x:hidden;color:hsl(var(--foreground))}
.pp-head{display:flex;align-items:center;gap:8px;width:100%;padding:12px 20px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:hsl(var(--muted-foreground));background:none;border:0;border-top:2px solid hsl(var(--border)/.7);cursor:pointer;text-align:left}
.pp-wrap>.pp-head:first-child{border-top:0}
.pp-head .pp-count{margin-left:auto;font-size:10px;font-weight:700;padding:1px 8px;border-radius:99px;background:hsl(var(--accent));color:hsl(var(--accent-foreground));letter-spacing:0;text-transform:none}
.pp-search,.pp-mine select,.pp-mine input,.pp-form input,.pp-form select,.pp-form textarea{box-sizing:border-box;width:100%;padding:8px 12px;border-radius:8px;border:1px solid hsl(var(--input));background:hsl(var(--background));color:inherit;font-size:12px;outline:none}
.pp-search{display:block;width:calc(100% - 40px);margin:4px 20px 10px}
.pp-search:focus,.pp-mine select:focus,.pp-mine input:focus,.pp-form input:focus,.pp-form select:focus{border-color:hsl(var(--primary))}
.pp-row{display:flex;align-items:center;gap:12px;width:100%;padding:10px 20px;background:none;border:0;border-top:2px solid hsl(var(--border)/.5);color:inherit;text-align:left;cursor:pointer}
.pp-row:hover,.pp-row:focus-visible{background:hsl(var(--muted)/.4);outline:none}
.pp-av{position:relative;flex:none;display:grid;place-items:center;border-radius:var(--radius-md);background:hsl(var(--secondary));color:hsl(var(--secondary-foreground));font-weight:800;overflow:visible}
.pp-av img{width:100%;height:100%;border-radius:var(--radius-md);object-fit:cover}
.pp-dot{position:absolute;right:-3px;bottom:-3px;width:10px;height:10px;border-radius:50%;border:2px solid hsl(var(--card));background:hsl(var(--muted-foreground)/.6)}
.pp-dot.on{background:hsl(var(--success))}.pp-dot.call{background:hsl(var(--warning))}
.pp-name{display:block;font-size:12px;font-weight:800;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pp-status{display:block;margin-top:2px;font-size:10px;letter-spacing:.05em;text-transform:uppercase;color:hsl(var(--muted-foreground));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pp-text{min-width:0;flex:1}
.pp-badge{flex:none;min-width:20px;padding:2px 6px;border-radius:99px;background:hsl(var(--primary));color:hsl(var(--primary-foreground));font-size:9px;font-weight:900;text-align:center}
.pp-empty{padding:10px 20px;font-size:11px;color:hsl(var(--muted-foreground))}
.pp-link{display:inline-flex;align-items:center;background:none;border:0;color:hsl(var(--primary));font-size:11px;font-weight:700;cursor:pointer;padding:8px 12px;border-radius:8px}
.pp-link:hover{background:hsl(var(--muted)/.5)}
.pp-wrap>.pp-link{padding:8px 20px}
.pp-mine,.pp-form{margin:4px 20px 10px;padding:10px;border-radius:12px;border:2px solid hsl(var(--border));background:hsl(var(--muted)/.35);display:grid;gap:8px}
.pp-cat{padding:10px 20px 4px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:hsl(var(--muted-foreground))}
.pp-form label{font-size:10px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:hsl(var(--muted-foreground))}
.pp-btn{padding:8px 12px;border-radius:10px;border:2px solid transparent;background:hsl(var(--primary));color:hsl(var(--primary-foreground));font-size:12px;font-weight:800;cursor:pointer}
.pp-btn:hover{filter:brightness(1.07)}
.pp-btn.ghost{background:transparent;color:inherit;border-color:hsl(var(--border))}
.pp-btn.ghost:hover{background:hsl(var(--muted)/.6)}
.pp-btn:disabled{opacity:.5;cursor:not-allowed}
.pp-err{padding:4px 20px;font-size:11px;color:hsl(var(--destructive))}
.pp-form .pp-err,.pp-mine .pp-err{padding:0}

.dm-dock{position:fixed;right:16px;bottom:0;z-index:60;display:flex;align-items:flex-end;gap:12px;pointer-events:none}
.dm-win{pointer-events:auto;width:340px;max-width:calc(100vw - 24px);display:flex;flex-direction:column;border:1px solid hsl(var(--border));border-bottom:0;border-radius:var(--radius-card) var(--radius-card) 0 0;background:hsl(var(--card));color:hsl(var(--card-foreground));box-shadow:0 10px 40px hsl(0 0% 0%/.28);overflow:hidden}
.dm-win.min{width:230px}
.dm-head{display:flex;align-items:center;gap:8px;padding:8px 10px;background:hsl(var(--primary));color:hsl(var(--primary-foreground));cursor:pointer}
.dm-head .t{min-width:0;flex:1}.dm-head b{display:block;font-size:13px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dm-head small{display:block;font-size:11px;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dm-ib{display:grid;place-items:center;width:28px;height:28px;border-radius:8px;background:hsl(0 0% 100%/.14);border:0;color:inherit;cursor:pointer}
.dm-ib:hover{background:hsl(0 0% 100%/.26)}.dm-ib:disabled{opacity:.45;cursor:not-allowed}
.dm-body{height:340px;overflow-y:auto;padding:10px;background:hsl(var(--muted));display:flex;flex-direction:column;gap:3px}
.dm-msg{display:flex}.dm-msg.me{justify-content:flex-end}
.dm-b{width:fit-content;max-width:82%;padding:6px 10px 4px;border-radius:12px;border:2px solid hsl(var(--border));background:hsl(var(--card));font-size:13px;line-height:1.35;white-space:pre-wrap;overflow-wrap:anywhere}
.dm-msg.me .dm-b{background:color-mix(in srgb,hsl(var(--primary)) 14%,hsl(var(--card)));border-color:hsl(var(--primary)/.2)}
.dm-who{display:block;margin-bottom:2px;font-size:12px;font-weight:800;color:hsl(var(--primary))}
.dm-role{font-weight:600;color:hsl(var(--muted-foreground))}
.dm-meta{display:flex;justify-content:flex-end;align-items:center;gap:4px;margin-top:1px;font-size:10px;color:hsl(var(--muted-foreground))}
.dm-tick{display:inline-flex}.dm-tick.read{color:#2563eb}.dm-tick.sent,.dm-tick.delivered{color:hsl(var(--muted-foreground))}
.dm-typing{height:18px;padding:0 12px;font-size:11px;font-style:italic;color:hsl(var(--muted-foreground));background:hsl(var(--muted))}
.dm-form{display:flex;gap:6px;padding:8px;border-top:2px solid hsl(var(--border));background:hsl(var(--card))}
.dm-form textarea{flex:1;resize:none;max-height:90px;padding:7px 10px;border-radius:10px;border:1px solid hsl(var(--border));background:hsl(var(--background));color:inherit;font:inherit;font-size:13px;outline:none}
.dm-form textarea{font-size:15px}
.dm-form textarea::placeholder{color:hsl(220 12% 34%);opacity:1;font-size:15px}
:root.dark .dm-form textarea::placeholder{color:hsl(215 18% 76%);opacity:1}
.dm-form textarea:focus{border-color:hsl(var(--primary))}
.dm-send{padding:0 12px;border-radius:10px;border:0;background:hsl(var(--primary));color:hsl(var(--primary-foreground));font-weight:800;font-size:12px;cursor:pointer}
.dm-send:disabled{opacity:.5;cursor:not-allowed}
.dm-err{padding:4px 12px;font-size:11px;color:hsl(var(--destructive))}
.dm-day{align-self:center;margin:6px 0 2px;padding:1px 9px;border-radius:99px;background:hsl(var(--card));border:2px solid hsl(var(--border));font-size:10px;font-weight:700;color:hsl(var(--muted-foreground))}
@media(max-width:640px){.dm-dock{right:0;left:0;gap:0}.dm-win{width:100%;max-width:100%;border-radius:14px 14px 0 0}.dm-win.min{width:auto;flex:1}.dm-body{height:55vh}}

.cl-ov{position:fixed;inset:0;z-index:90;display:grid;place-items:center;background:hsl(0 0% 0%/.5);padding:16px}
.cl-card{width:min(340px,100%);padding:22px;border-radius:20px;background:hsl(var(--card));color:hsl(var(--card-foreground));border:1px solid hsl(var(--border));box-shadow:0 20px 60px hsl(0 0% 0%/.4);text-align:center}
.cl-card h3{margin:10px 0 2px;font-size:17px;font-weight:800}.cl-card p{margin:0;font-size:12px;color:hsl(var(--muted-foreground))}
.cl-av{display:grid;place-items:center;margin:0 auto;width:76px;height:76px;border-radius:50%;background:hsl(var(--primary)/.12);color:hsl(var(--primary));font-size:26px;font-weight:800;overflow:hidden}
.cl-av img{width:100%;height:100%;object-fit:cover}
.cl-ring{animation:cl-pulse 1.4s ease-out infinite}
@keyframes cl-pulse{0%{box-shadow:0 0 0 0 hsl(var(--primary)/.45)}100%{box-shadow:0 0 0 22px hsl(var(--primary)/0)}}
.cl-actions{display:flex;justify-content:center;gap:22px;margin-top:20px}
.cl-btn{display:grid;place-items:center;width:56px;height:56px;border-radius:50%;border:0;color:#fff;cursor:pointer}
.cl-btn.go{background:#16a34a}.cl-btn.stop{background:#dc2626}.cl-btn.mute{background:hsl(var(--muted));color:hsl(var(--foreground))}.cl-btn.mute.on{background:#f59e0b;color:#fff}
.cl-bar{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:90;display:flex;align-items:center;gap:10px;padding:8px 10px 8px 14px;border-radius:99px;background:hsl(var(--card));color:hsl(var(--card-foreground));border:1px solid hsl(var(--border));box-shadow:0 8px 30px hsl(0 0% 0%/.3);font-size:13px;font-weight:700}
.cl-bar .cl-btn{width:36px;height:36px}
.cl-dot{width:9px;height:9px;border-radius:50%;background:#22c55e;animation:cl-blink 1.6s infinite}
@keyframes cl-blink{50%{opacity:.35}}
.cl-notice{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:91;padding:9px 16px;border-radius:99px;background:hsl(var(--foreground));color:hsl(var(--background));font-size:13px;font-weight:700;box-shadow:0 8px 30px hsl(0 0% 0%/.3)}
@media(prefers-reduced-motion:reduce){.cl-ring,.cl-dot{animation:none}}
`;

/** Adds the styles to the page once, whichever component mounts first. */
export function useCommStyles(): void {
  useEffect(() => {
    if (document.getElementById("comm-styles")) return;
    const style = document.createElement("style");
    style.id = "comm-styles";
    style.textContent = COMM_CSS;
    document.head.appendChild(style);
  }, []);
}

export const initialsOf = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return (parts[0] as string).slice(0, 2).toUpperCase();
  return `${(parts[0] as string)[0]}${(parts[parts.length - 1] as string)[0]}`.toUpperCase();
};

export function Avatar({ name, imageUrl, size = 30, state }: { name: string; imageUrl?: string | null; size?: number; state?: "on" | "off" | "call" }) {
  return (
    <span className="pp-av" style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }} aria-hidden="true">
      {imageUrl ? <img src={imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : initialsOf(name)}
      {state && <span className={`pp-dot ${state === "on" ? "on" : state === "call" ? "call" : ""}`} />}
    </span>
  );
}
