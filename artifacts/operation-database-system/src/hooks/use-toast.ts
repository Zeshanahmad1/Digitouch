import { useEffect, useState } from "react";

export type ToastProps = {
  id: string;
  title?: string;
  description?: string;
  action?: any;
  variant?: "default" | "destructive";
  duration?: number;
};

type Listener = (state: ToastProps[]) => void;
let memoryToasts: ToastProps[] = [];
const listeners = new Set<Listener>();
let count = 0;

function emit() {
  for (const fn of listeners) fn([...memoryToasts]);
}

export function toast(opts: Omit<ToastProps, "id">) {
  const id = String(++count);
  const item: ToastProps = { id, ...opts };
  memoryToasts = [item, ...memoryToasts].slice(0, 5);
  emit();
  const duration = opts.duration ?? 4500;
  if (duration > 0 && typeof window !== "undefined") {
    window.setTimeout(() => dismissToast(id), duration);
  }
  return {
    id,
    dismiss: () => dismissToast(id),
    update: (next: Partial<ToastProps>) => {
      memoryToasts = memoryToasts.map((t) => (t.id === id ? { ...t, ...next } : t));
      emit();
    },
  };
}

export function dismissToast(id?: string) {
  memoryToasts = id ? memoryToasts.filter((t) => t.id !== id) : [];
  emit();
}

export function useToast() {
  const [toasts, setToasts] = useState<ToastProps[]>(memoryToasts);
  useEffect(() => {
    listeners.add(setToasts);
    return () => {
      listeners.delete(setToasts);
    };
  }, []);
  return { toasts, toast, dismiss: dismissToast };
}
