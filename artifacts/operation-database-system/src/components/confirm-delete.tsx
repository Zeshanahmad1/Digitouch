// artifacts/operation-database-system/src/components/confirm-delete.tsx
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Trash2 } from "lucide-react";

type ConfirmOptions = {
  /** Optional second line, e.g. the name of the item being deleted. */
  detail?: string;
};

type ConfirmFn = (options?: ConfirmOptions) => Promise<boolean>;

const ConfirmDeleteContext = createContext<ConfirmFn | null>(null);

/**
 * Wrap the app once. Every deletion calls `await confirmDelete()` and only
 * proceeds when it resolves to true.
 */
export function ConfirmDeleteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<string | undefined>();
  const resolver = useRef<((value: boolean) => void) | null>(null);
  const noRef = useRef<HTMLButtonElement | null>(null);

  const confirmDelete = useCallback<ConfirmFn>((options) => {
    // A second request while one is open cancels the first.
    resolver.current?.(false);
    setDetail(options?.detail);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = useCallback((answer: boolean) => {
    setOpen(false);
    resolver.current?.(answer);
    resolver.current = null;
  }, []);

  useEffect(() => {
    if (!open) return;
    noRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  const value = useMemo(() => confirmDelete, [confirmDelete]);

  return (
    <ConfirmDeleteContext.Provider value={value}>
      {children}
      {open && (
        <div
          className="saas-modal-backdrop fixed inset-0 z-[1000] flex items-end justify-center bg-slate-900/40 p-4 backdrop-blur-[2px] sm:items-center"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) close(false);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-title"
            className="saas-modal w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-2xl"
          >
            <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <Trash2 size={20} />
            </div>
            <h2
              id="confirm-delete-title"
              className="text-base font-medium text-foreground"
            >
              Are you sure you want to delete?
            </h2>
            {detail && (
              <p className="mt-1.5 break-words text-sm font-medium text-muted-foreground">
                {detail}
              </p>
            )}
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                ref={noRef}
                type="button"
                onClick={() => close(false)}
                className="rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-medium text-foreground hover:bg-muted/50 focus:outline-none focus:ring-2 focus:ring-info/30"
              >
                No
              </button>
              <button
                type="button"
                onClick={() => close(true)}
                className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-destructive/30"
              >
                Yes
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmDeleteContext.Provider>
  );
}

/**
 * Returns the confirm function. Outside a provider it degrades to the
 * browser dialog so a missing wrapper can never silently allow a delete.
 */
export function useConfirmDelete(): ConfirmFn {
  const ctx = useContext(ConfirmDeleteContext);
  return (
    ctx ?? (async () => window.confirm("Are you sure you want to delete?"))
  );
}
