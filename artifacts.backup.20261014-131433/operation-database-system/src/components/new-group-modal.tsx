// @ts-nocheck -- see the note at the top of src/App.tsx
import { useRef, useState } from "react";
import { ImagePlus, Loader2, Users } from "lucide-react";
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

export function NewGroupModal({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (conversationId: number) => void;
}) {
  const qc = useQueryClient();
  const create = useCreateConversation();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const reset = () => {
    setName("");
    setDescription("");
    setAvatarUrl(null);
    setError(null);
  };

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
          memberIds: [],
          description: description.trim() || undefined,
          avatarUrl: avatarUrl ?? undefined,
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
          <DialogTitle>Create new group / channel</DialogTitle>
          <DialogDescription>
            Give the channel a name and icon so the team can recognize it at a
            glance.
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
