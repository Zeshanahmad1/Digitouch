// @ts-nocheck -- see the note at the top of src/App.tsx
import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Users, Check } from "lucide-react";
import { usePeople, type Person } from "@/hooks/use-people";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  getListConversationsQueryKey,
  useCreateConversation,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

const ROOM_META: Record<string, { title: string; hint: string; defaultName: string }> = {
  leaders: { title: "Leaders room", hint: "Only CEO, Director Operations, Admins and Cloud Admins can be added here.", defaultName: "Leaders room" },
  noc: { title: "NOC room", hint: "Only NOC agents (with a NOC level) can be added here.", defaultName: "NOC room" },
  managers: { title: "Managers room", hint: "Only Finance / HR / other managers can be added here.", defaultName: "Managers room" },
};

export function NewGroupModal({
  open,
  onOpenChange,
  onCreated,
  category,
  eligible,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (conversationId: number) => void;
  /** When set, this creates a standing Leaders / NOC / Managers room instead of an ad-hoc group. */
  category?: "leaders" | "noc" | "managers" | null;
  /** Restricts who can be added when `category` is set. */
  eligible?: (p: Person) => boolean;
}) {
  const qc = useQueryClient();
  const create = useCreateConversation();
  const people = usePeople(open);
  const meta = category ? ROOM_META[category] : null;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => { if (open && meta) setName(meta.defaultName); }, [open, category]);

  const reset = () => {
    setName("");
    setDescription("");
    setAvatarUrl(null);
    setError(null);
    setPicked([]);
  };
  const choices = (people.data ?? []).filter((p) => !eligible || eligible(p));

  const handleAvatar = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file for the group icon.");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError("Group icon must be smaller than 2MB.");
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => setAvatarUrl(String(reader.result));
    reader.readAsDataURL(file);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    // `description` and `avatarUrl` extend the base conversation contract;
    // the API stores whatever is sent alongside name/kind/memberIds.
    create.mutate(
      {
        data: {
          name: name.trim(),
          kind: "group",
          memberIds: picked,
          description: description.trim() || undefined,
          avatarUrl: avatarUrl ?? undefined,
          ...(category ? { category } : {}),
        } as never,
      },
      {
        onSuccess: (created) => {
          void qc.invalidateQueries({
            queryKey: getListConversationsQueryKey(),
          });
          reset();
          onOpenChange(false);
          const createdId = (created as unknown as { id?: number })?.id;
          if (createdId) onCreated?.(createdId);
        },
        onError: () =>
          setError("Could not create the group. Please try again."),
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{meta ? `Start a ${meta.title}` : "Create new group / channel"}</DialogTitle>
          <DialogDescription>
            {meta ? meta.hint : "Give the channel a name and icon so the team can recognize it at a glance."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-dashed border-primary/40 bg-primary/5 text-primary hover:bg-primary/10"
              aria-label="Upload group icon"
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt="Group icon preview"
                  className="h-full w-full object-cover"
                />
              ) : (
                <ImagePlus size={20} />
              )}
            </button>
            <div>
              <p className="text-xs font-bold">Group icon</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                PNG or JPG, up to 2MB.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => handleAvatar(event.target.files?.[0])}
              />
            </div>
          </div>
          <div>
            <label
              className="mb-1.5 block text-[11px] font-bold text-muted-foreground"
              htmlFor="group-name"
            >
              Group name
            </label>
            <input
              id="group-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Night shift operators"
              className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-xs font-bold outline-none focus:border-primary"
              autoFocus
            />
          </div>
          <div>
            <label
              className="mb-1.5 block text-[11px] font-bold text-muted-foreground"
              htmlFor="group-description"
            >
              Description
            </label>
            <textarea
              id="group-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What is this channel for?"
              className="min-h-[80px] w-full resize-none rounded-md border border-input bg-background p-3 text-xs leading-5 outline-none focus:border-primary"
            />
          </div>
          {category && (
            <div>
              <label className="mb-1.5 block text-[11px] font-bold text-muted-foreground">Add members ({picked.length} selected)</label>
              <div className="max-h-48 overflow-y-auto rounded-md border border-input">
                {choices.length === 0 && <p className="p-3 text-[11px] text-muted-foreground">No one eligible for this room yet.</p>}
                {choices.map((p) => {
                  const on = picked.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPicked((cur) => (on ? cur.filter((id) => id !== p.id) : [...cur, p.id]))}
                      className="flex w-full items-center justify-between gap-2 border-b border-input/60 px-3 py-2 text-left text-xs last:border-b-0 hover:bg-muted/60"
                      aria-pressed={on}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-bold">{p.name}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">{p.jobTitle || p.role}</span>
                      </span>
                      {on && <Check size={14} className="shrink-0 text-primary" />}
                    </button>
                  );
                })}
              </div>
            </div>)}
          {error && (
            <p className="text-[11px] font-bold text-destructive">{error}</p>
          )}
          <DialogFooter>
            <button
              type="submit"
              disabled={!name.trim() || create.isPending}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-xs font-extrabold text-primary-foreground transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {create.isPending ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Users size={14} />
              )}
              {create.isPending ? "Creating…" : "Create group"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
