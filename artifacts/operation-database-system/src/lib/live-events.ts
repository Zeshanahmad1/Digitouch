/**
 * ONE shared connection to the live event stream (/api/realtime/stream) for the new people / chat / call features.
 * Components subscribe by event name; the connection opens with the first subscriber and closes after the last one leaves.
 * (The older components keep their own connections untouched.)
 */
type Handler = (data: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any

const handlers = new Map<string, Set<Handler>>();
const bound = new Set<string>();
let source: EventSource | null = null;
let subscribers = 0;
let connected = false;

function bind(type: string): void {
  if (!source || bound.has(type)) return;
  bound.add(type);
  source.addEventListener(type, (event) => {
    let data: unknown = null;
    try {
      data = JSON.parse((event as MessageEvent).data as string);
    } catch {
      return;
    }
    handlers.get(type)?.forEach((fn) => {
      try {
        fn(data);
      } catch {
        /* one broken listener must not stop the others */
      }
    });
  });
}

function open(): void {
  if (source || typeof EventSource === "undefined") return;
  source = new EventSource("/api/realtime/stream", { withCredentials: true });
  const es = source;
  es.addEventListener("open", () => { connected = true; });
  es.addEventListener("error", () => { connected = es.readyState === 1; });
  bound.clear();
  for (const type of handlers.keys()) bind(type);
}

/** Calls `fn` for every `type` event. Returns the function that unsubscribes. "ready" fires on every (re)connect. */
export function onLive<T = any>(type: string, fn: (data: T) => void): () => void { // eslint-disable-line @typescript-eslint/no-explicit-any
  let set = handlers.get(type);
  if (!set) {
    set = new Set();
    handlers.set(type, set);
  }
  set.add(fn as Handler);
  subscribers += 1;
  open();
  bind(type);
  return () => {
    set?.delete(fn as Handler);
    subscribers -= 1;
    if (subscribers <= 0) {
      subscribers = 0;
      source?.close();
      source = null;
      connected = false;
      bound.clear();
    }
  };
}

/** True while the shared live stream is connected (screens may then poll less often). */
export function isLive(): boolean {
  return connected;
}

/**
 * Opens a token-scoped public SSE channel (/api/public/realtime/:token) for guest
 * support chat and tracking pages without touching the authenticated /api/realtime/stream.
 */
export function subscribePublicLive(
  token: string,
  onEvent: (eventType: string, data: any) => void, // eslint-disable-line @typescript-eslint/no-explicit-any
  onStatus?: (connected: boolean) => void,
): () => void {
  if (!token || typeof EventSource === "undefined") return () => {};
  const es = new EventSource(`/api/public/realtime/${encodeURIComponent(token)}`);
  const eventTypes = ["ready", "support-chat", "ticket:message", "ticket:updated", "complaint:updated"];
  const listeners = new Map<string, (e: Event) => void>();

  es.addEventListener("open", () => onStatus?.(true));
  es.addEventListener("error", () => onStatus?.(es.readyState === 1));

  for (const type of eventTypes) {
    const handler = (event: Event) => {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse((event as MessageEvent).data as string);
      } catch {
        parsed = null;
      }
      onEvent(type, parsed);
    };
    listeners.set(type, handler);
    es.addEventListener(type, handler);
  }

  return () => {
    for (const [type, handler] of listeners) es.removeEventListener(type, handler);
    es.close();
    onStatus?.(false);
  };
}
