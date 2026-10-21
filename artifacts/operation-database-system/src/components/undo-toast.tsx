import { toast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";

/**
 * A change that has ALREADY happened, with a one-click Undo for a few seconds.
 * This replaces the old "Are you sure? OK / Cancel" popup on Promote / Demote: the action is instant, and a
 * mistake is one click away from being reversed.
 */
export function showUndoToast({ title, description, onUndo, seconds = 8 }: { title: string; description?: string; onUndo: () => void; seconds?: number }) {
  toast({
    title,
    description,
    duration: seconds * 1000,
    action: (
      <ToastAction altText="Undo this change" onClick={() => onUndo()}>
        Undo
      </ToastAction>
    ),
  });
}

/** A short plain message (for example "Undone" or an error). */
export function showInfoToast(title: string, destructive = false) {
  toast({ title, duration: 4000, variant: destructive ? "destructive" : "default" });
}
