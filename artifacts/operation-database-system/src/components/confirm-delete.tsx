// artifacts/operation-database-system/src/components/confirm-delete.tsx
import { createContext, useContext, type ReactNode } from "react";

type ConfirmOptions = {
  /** Kept for call-site compatibility; deletes no longer show a dialog. */
  detail?: string;
};
type ConfirmFn = (options?: ConfirmOptions) => Promise<boolean>;

/**
 * FAST DELETE: every deletion call-site still does `await confirmDelete()`,
 * which now resolves immediately — Click Delete → deleted → UI updates, with
 * no popup. (Permissions are enforced by the server, not by this dialog.)
 */
const instantConfirm: ConfirmFn = () => Promise.resolve(true);
const ConfirmDeleteContext = createContext<ConfirmFn>(instantConfirm);

export function ConfirmDeleteProvider({ children }: { children: ReactNode }) {
  return (
    <ConfirmDeleteContext.Provider value={instantConfirm}>
      {children}
    </ConfirmDeleteContext.Provider>
  );
}

export function useConfirmDelete(): ConfirmFn {
  return useContext(ConfirmDeleteContext);
}
