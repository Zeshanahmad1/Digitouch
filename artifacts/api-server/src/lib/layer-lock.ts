/**
 * Cloud Administrator "layer": the console is in a read-only monitoring state until the
 * Cloud Administrator PROMOTES the session, and DEMOTES it again when finished (or it times out).
 * Sensitive account actions (changing roles, removing accounts) can require an active promotion.
 *
 * The lock is OFF unless CLOUD_LAYER_LOCK=on is set in the server secrets, so installing this
 * can never lock the owner out of role management by accident.
 */
export const LAYER_MINUTES = 15;

export const layerLockOn = (env?: string | null) => String(env ?? "").trim().toLowerCase() === "on";

export const elevationExpiry = (now: number, minutes = LAYER_MINUTES) => new Date(now + minutes * 60_000).toISOString();

export const isElevated = (until: unknown, now: number) => {
  const t = Date.parse(String(until ?? ""));
  return Number.isFinite(t) && t > now;
};

export const secondsRemaining = (until: unknown, now: number) => {
  const t = Date.parse(String(until ?? ""));
  return Number.isFinite(t) ? Math.max(0, Math.ceil((t - now) / 1000)) : 0;
};

/** What the browser needs to draw the layer bar. */
export function layerState(until: unknown, now: number, env?: string | null) {
  const elevated = isElevated(until, now);
  return { enforce: layerLockOn(env), elevated, expiresAt: elevated ? String(until) : null, secondsLeft: elevated ? secondsRemaining(until, now) : 0, minutes: LAYER_MINUTES };
}

/** True when an action that needs promotion may go ahead. */
export const mayActInLayer = (until: unknown, now: number, env?: string | null) => !layerLockOn(env) || isElevated(until, now);
