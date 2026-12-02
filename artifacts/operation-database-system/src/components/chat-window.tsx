import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Send, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { closeChatWindow, toggleMinimizeChatWindow, type ChatWindowState } from "@/lib/comm-store";

export function ChatWindow({ win, meId }: { win: ChatWindowState; meId: number }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const msgs = useQuery({
    queryKey: ["chat-messages", win.conversationId],
    queryFn: () => apiFetch<any[]>(`/chat/conversations/${win.conversationId}/messages`),
    enabled: !win.minimized,
    refetchInterval: 8000,
  });

  const send = useMutation({
    mutationFn: (body: string) =>
      apiFetch(`/chat/conversations/${win.conversationId}/messages`, {
        method: "POST",
        body: JSON.stringify({ body }),
      }),
    onSuccess: () => {
      setText("");
      void qc.invalidateQueries({ queryKey: ["chat-messages", win.conversationId] });
    },
  });

  return (
    <div className="dm-win w-72 rounded-t-2xl border border-border bg-card shadow-2xl overflow-hidden flex flex-col">
      <div
        className="flex items-center justify-between px-3 py-2 bg-primary text-primary-foreground cursor-pointer"
        onClick={() => toggleMinimizeChatWindow(win.conversationId)}
      >
        <div className="truncate text-xs font-bold">{win.peer.name}</div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Minimize chat"
            onClick={(e) => {
              e.stopPropagation();
              toggleMinimizeChatWindow(win.conversationId);
            }}
            className="p-0.5 rounded hover:bg-white/20"
          >
            <Minus size={13} />
          </button>
          <button
            type="button"
            aria-label="Close chat"
            onClick={(e) => {
              e.stopPropagation();
              closeChatWindow(win.conversationId);
            }}
            className="p-0.5 rounded hover:bg-white/20"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {!win.minimized && (
        <>
          <div className="h-64 overflow-y-auto p-3 space-y-2 bg-background text-xs">
            {(msgs.data ?? []).slice(-30).map((m: any) => {
              const mine = Number(m.senderId) === meId;
              return (
                <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[85%] rounded-xl px-2.5 py-1.5 ${
                      mine ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
                    }`}
                  >
                    {m.body}
                  </div>
                </div>
              );
            })}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim() && !send.isPending) send.mutate(text.trim());
            }}
            className="flex items-center gap-1.5 border-t border-border p-2 bg-card"
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Write a reply…"
              className="flex-1 text-xs bg-muted/50 border border-border rounded-lg px-2.5 py-1.5 outline-none"
            />
            <button
              type="submit"
              disabled={!text.trim() || send.isPending}
              className="p-1.5 rounded-lg bg-primary text-primary-foreground disabled:opacity-50"
            >
              <Send size={13} />
            </button>
          </form>
        </>
      )}
    </div>
  );
}

export default ChatWindow;
