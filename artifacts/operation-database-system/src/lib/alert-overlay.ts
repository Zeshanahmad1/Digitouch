export type OverlayAlert = {
  id: string;
  title: string;
  detail?: string;
  tone?: "info" | "warn" | "error" | "ok";
  href?: string;
};

type Listener = (alerts: OverlayAlert[]) => void;
let queue: OverlayAlert[] = [];
const listeners = new Set<Listener>();

function emit() {
  for (const fn of listeners) fn([...queue]);
}

export function announce(alert: Omit<OverlayAlert, "id">) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  queue = [{ id, ...alert }, ...queue].slice(0, 4);
  emit();
  if (typeof window !== "undefined") {
    window.setTimeout(() => dismissAlert(id), 7000);
  }
}

export function dismissAlert(id: string) {
  queue = queue.filter((a) => a.id !== id);
  emit();
}

export function subscribeAlerts(fn: Listener) {
  listeners.add(fn);
  fn([...queue]);
  return () => {
    listeners.delete(fn);
  };
}
