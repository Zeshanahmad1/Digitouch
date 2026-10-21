import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCurrentMemberState } from "@/hooks/use-current-member";
import { useVoiceCallEngine } from "@/hooks/use-voice-call";
import { useConversationsLite } from "@/hooks/use-people";
import { openDirectChat, registerCallStarter, useChatWindows } from "@/lib/comm-store";
import { onLive } from "@/lib/live-events";
import { apiFetch } from "@/lib/api-fetch";
import { toast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { ChatWindow } from "@/components/chat-window";
import { CallOverlay } from "@/components/call-overlay";
import { useCommStyles } from "@/components/comm-ui";

/**
 * Mounted once in the app shell: the docked chat windows, the voice-call engine and its overlay, and the two background jobs
 * that make the ticks real-time (mark "Delivered" the moment a message reaches this browser; tell me when someone writes).
 */
export function CommunicationsDock() {
  useCommStyles();
  const { member } = useCurrentMemberState();
  const windows = useChatWindows();
  const call = useVoiceCallEngine(member ? { id: member.id, name: member.name } : undefined);
  const convs = useConversationsLite(Boolean(member));
  const qc = useQueryClient();

  useEffect(() => {
    registerCallStarter((conversationId, peer) => void call.start(conversationId, peer));
    return () => registerCallStarter(null);
  }, [call.start]);

  useEffect(() => {
    if (!member) return;
    const meId = member.id;
    return onLive<{ conversationId: number; senderId: number; senderName: string }>("chat", (ev) => {
      if (ev.senderId === meId) return;
      const conv = (convs.data ?? []).find((c) => c.id === ev.conversationId);
      if (!conv || (conv.kind !== "direct" && conv.kind !== "channel")) {
        // a conversation we do not know yet (for example a new private chat): refresh the list
        void qc.invalidateQueries({ queryKey: ["comm-conversations"] });
        return;
      }
      const open = windows.find((w) => w.conversationId === ev.conversationId && !w.minimized);
      if (open) return; // the open window handles it (and marks it read)
      void apiFetch(`/chat/conversations/${ev.conversationId}/delivered`, { method: "POST" }).catch(() => undefined);
      if (conv.kind === "direct") {
        const personId = (conv.memberIds ?? []).find((id) => id !== meId);
        toast({
          title: ev.senderName,
          description: "sent you a message",
          duration: 6000,
          action: (
            <ToastAction altText={`Open chat with ${ev.senderName}`} onClick={() => { if (personId) void openDirectChat({ id: personId, name: ev.senderName }); }}>
              Open
            </ToastAction>
          ),
        });
      }
    });
  }, [member, convs.data, windows, qc]);

  if (!member) return null;
  return (
    <>
      <div className="dm-dock">
        {windows.map((w) => (
          <ChatWindow key={w.conversationId} win={w} meId={member.id} />
        ))}
      </div>
      <CallOverlay engine={call} />
    </>
  );
}
