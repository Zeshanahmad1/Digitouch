#!/usr/bin/env bash
# Team chat: WhatsApp-style bubbles (fit their text, soft colours, grouped, date chips, hover actions). Run from the workspace root. Safe to run twice.
set -euo pipefail
FE="artifacts/operation-database-system/src"
[ -f "$FE/App.tsx" ] || { echo "ERROR: $FE/App.tsx not found. cd to the workspace root first."; exit 1; }
python3 - "$FE/App.tsx" "$FE/index.css" <<'PY'
import sys
app_p, css_p = sys.argv[1:3]
app = open(app_p, encoding="utf-8").read()
css = open(css_p, encoding="utf-8").read()
done = []

# ------------------------------------------------------------------ App.tsx
if "chatDayLabel" in app:
    print("App.tsx already updated")
else:
    anchor = '''const formatDate = (value?: string) =>
  value
    ? new Date(value).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
'''
    assert app.count(anchor) == 1, "formatDate block not found exactly once"
    helpers = '''/** Chat helpers: short time inside a bubble, and the day label for the date chip. */
const chatTime = (value?: string) => (value ? new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
const chatDayKey = (value?: string) => (value ? new Date(value).toDateString() : "");
const chatDayLabel = (value?: string) => {
  if (!value) return "";
  const d = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "short", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
};
'''
    app = app.replace(anchor, anchor + helpers)

    start_marker = "visibleMessages.map((message) => {"
    assert app.count(start_marker) == 1, "message map not found exactly once"
    a = app.index(start_marker)
    end_marker = "                    );\n                  })\n                )}\n              </div>\n              <form\n                onSubmit={(event) => {\n                  event.preventDefault();\n                  submitMessage();"
    assert app.count(end_marker) == 1, "end of message map not found exactly once"
    b = app.index(end_marker, a) + len("                    );\n                  })\n")
    new_block = r'''visibleMessages.map((message, index) => {
                    const m = message as any;
                    const senderEmail = (
                      message as unknown as { senderEmail?: string | null }
                    ).senderEmail;
                    const senderRole =
                      (
                        message as unknown as {
                          senderRole?: "member" | "admin" | "superadmin" | null;
                        }
                      ).senderRole ?? "member";
                    const isMine = !!senderEmail && senderEmail === me?.email;
                    const prev = (index > 0 ? visibleMessages[index - 1] : undefined) as any;
                    const newDay = !prev || chatDayKey(prev.createdAt) !== chatDayKey(m.createdAt);
                    const startsGroup = newDay || prev.senderEmail !== m.senderEmail || prev.senderName !== m.senderName;
                    const react = async (emoji: string) => {
                      try {
                        await apiFetch(`/chat/messages/${message.id}/reactions`, { method: "POST", body: JSON.stringify({ emoji }) });
                        refresh();
                      } catch (e) {
                        setSendError(e instanceof Error ? e.message : "Reaction failed.");
                      }
                    };
                    const translated = translatedChatMessages[Number(message.id)];
                    const hasAttachment = !!message.attachmentUrl;
                    const hasReactions = !!m.reactions?.length;
                    const inlineMeta = !hasAttachment && !hasReactions && !translated;
                    const meta = (
                      <span className="chat-meta">
                        <span>{chatTime(m.createdAt)}</span>
                        {isMine && <MessageTicks status={m.deliveryStatus} />}
                      </span>
                    );
                    return (
                      <div key={message.id}>
                        {newDay && (
                          <div className="chat-day">
                            <span>{chatDayLabel(m.createdAt)}</span>
                          </div>
                        )}
                        <div className={`chat-row${isMine ? " is-mine" : ""}${startsGroup ? " is-first" : ""}`}>
                          {!isMine &&
                            (startsGroup ? (
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-extrabold text-primary">
                                {message.senderName.slice(0, 2).toUpperCase()}
                              </div>
                            ) : (
                              <div className="h-7 w-7 shrink-0" aria-hidden="true" />
                            ))}
                          <div className={`chat-bubble ${isMine ? "chat-bubble-out" : "chat-bubble-in"}`}>
                            {!isMine && startsGroup && (
                              <div className="chat-who">
                                <span>{message.senderName}</span>
                                {senderRole !== "member" && <RoleBadge role={senderRole} />}
                              </div>
                            )}
                            {message.quotedBody && <div className="chat-quote">{message.quotedBody}</div>}
                            {m.pinnedAt && <div className="chat-pin">📌 Pinned</div>}
                            <div className="chat-text">
                              {message.body}
                              {inlineMeta && meta}
                            </div>
                            {translated && (
                              <div className="chat-translation">
                                <div className="chat-translation-label">Translation · {chatTargetLanguage.toUpperCase()}</div>
                                <p className="whitespace-pre-wrap leading-5">{translated}</p>
                              </div>
                            )}
                            {hasReactions && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {m.reactions.map((reaction: any) => (
                                  <button
                                    key={reaction.emoji}
                                    type="button"
                                    title={`${reaction.count} reaction(s)`}
                                    onClick={() => void react(reaction.emoji)}
                                    className={`rounded-full border px-2 py-0.5 text-[10px] ${reaction.reacted ? "border-primary bg-primary/10" : "border-border bg-background"}`}
                                  >
                                    {reaction.emoji} {reaction.count}
                                  </button>
                                ))}
                              </div>
                            )}
                            {hasAttachment && isAudioAttachment(message) && (
                              <audio controls className="mt-1 h-9 max-w-[260px]" src={message.attachmentUrl} />
                            )}
                            {hasAttachment && !isAudioAttachment(message) && (
                              <a
                                href={message.attachmentUrl}
                                download={message.attachmentName ?? "attachment"}
                                className="mt-1 inline-flex items-center gap-2 rounded border border-border px-2 py-1 text-[10px] font-bold text-primary"
                              >
                                <Download size={12} />
                                {message.attachmentName ?? "Download attachment"}
                              </a>
                            )}
                            {!inlineMeta && <div className="chat-meta-row">{meta}</div>}
                            <div className="chat-tools" role="toolbar" aria-label="Message actions">
                              {["👍", "❤️", "😂", "👀", "✅"].map((emoji) => (
                                <button key={emoji} type="button" aria-label={`React ${emoji}`} title={`React ${emoji}`} onClick={() => void react(emoji)}>
                                  {emoji}
                                </button>
                              ))}
                              <span className="chat-tools-sep" aria-hidden="true" />
                              <button type="button" onClick={() => void translateChatMessage(Number(message.id), String(message.body ?? ""))}>
                                Translate
                              </button>
                              <button
                                type="button"
                                aria-label="Copy message text"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(String(message.body ?? "")).catch(() => undefined);
                                }}
                              >
                                Copy
                              </button>
                              {isAdmin && (
                                <button type="button" aria-label="Quote message" onClick={() => setQuote({ id: message.id, body: message.body })}>
                                  Quote
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await apiFetch(`/chat/messages/${message.id}/pin`, { method: "POST", body: JSON.stringify({ pinned: !m.pinnedAt }) });
                                      refresh();
                                    } catch (e) {
                                      setSendError(e instanceof Error ? e.message : "Pin update failed.");
                                    }
                                  }}
                                >
                                  {m.pinnedAt ? "Unpin" : "Pin"}
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  aria-label={`Delete message from ${message.senderName}`}
                                  className="hover:!text-destructive"
                                  onClick={async () =>
                                    (await confirmDelete({ detail: "This message." })) &&
                                    remove.mutate({ messageId: message.id }, { onSuccess: refresh })
                                  }
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
'''
    app = app[:a] + new_block + app[b:]
    done.append("App.tsx")

# ------------------------------------------------------------------ index.css
if ".chat-row" in css:
    print("index.css already updated")
else:
    old = '''  .chat-wallpaper { background: hsl(var(--muted)); }
  .chat-bubble { border: 1px solid hsl(var(--border)); box-shadow: var(--shadow-sm); }
  .chat-bubble-in { background: hsl(var(--card)); color: hsl(var(--card-foreground)); }
  .chat-bubble-out { background: hsl(var(--primary)); color: hsl(var(--primary-foreground)); border-color: transparent; }
  .chat-bubble-out :is(.text-muted-foreground, .font-mono, small) { color: hsl(var(--primary-foreground) / .78) !important; }
'''
    assert css.count(old) == 1, "old chat-bubble CSS not found exactly once"
    new = '''  /* Team chat: bubbles fit their text (like WhatsApp), soft colours that follow light/dark mode.
     To change the colours edit only .chat-bubble-in (received) and .chat-bubble-out (sent). */
  .chat-wallpaper { background: hsl(var(--muted)); }
  .chat-day { display: flex; justify-content: center; margin: 14px 0 6px; }
  .chat-day > span { padding: 3px 10px; border-radius: 999px; border: 1px solid hsl(var(--border)); background: hsl(var(--card)); color: hsl(var(--muted-foreground)); font-size: 11px; font-weight: 700; }
  .chat-row { display: flex; align-items: flex-end; gap: 8px; margin-top: 2px; }
  .chat-row.is-first { margin-top: 10px; }
  .chat-row.is-mine { flex-direction: row-reverse; }
  .chat-bubble { position: relative; width: fit-content; min-width: 0; max-width: min(78%, 34rem); padding: 6px 10px 5px; border: 1px solid hsl(var(--border)); border-radius: 12px; box-shadow: 0 1px 1px hsl(0 0% 0% / .06); font-size: 13px; line-height: 1.35rem; }
  .chat-row.is-first:not(.is-mine) .chat-bubble { border-top-left-radius: 3px; }
  .chat-row.is-first.is-mine .chat-bubble { border-top-right-radius: 3px; }
  .chat-bubble-in { background: hsl(var(--card)); color: hsl(var(--card-foreground)); }
  .chat-bubble-out { background: hsl(var(--primary) / .14); background: color-mix(in srgb, hsl(var(--primary)) 14%, hsl(var(--card))); color: hsl(var(--foreground)); border-color: hsl(var(--primary) / .2); }
  .chat-who { display: flex; align-items: center; gap: 6px; margin-bottom: 1px; font-size: 11.5px; font-weight: 800; color: hsl(var(--primary)); }
  .chat-text { white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
  .chat-meta { float: right; display: inline-flex; align-items: center; gap: 4px; margin: 6px 0 -3px 12px; font-size: 10.5px; line-height: 1; white-space: nowrap; color: hsl(var(--muted-foreground)); }
  .chat-meta-row { display: flex; justify-content: flex-end; margin-top: 2px; }
  .chat-meta-row .chat-meta { float: none; margin: 0; }
  .chat-quote { margin: 2px 0 4px; padding: 3px 8px; border-left: 3px solid hsl(var(--primary) / .5); border-radius: 4px; background: hsl(var(--foreground) / .05); color: hsl(var(--muted-foreground)); font-size: 12px; }
  .chat-pin { margin-bottom: 2px; color: hsl(var(--primary)); font-size: 9.5px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; }
  .chat-translation { margin-top: 4px; padding: 4px 8px; border-radius: 6px; background: hsl(var(--foreground) / .05); font-size: 12px; }
  .chat-translation-label { margin-bottom: 2px; color: hsl(var(--primary)); font-size: 9px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; }
  .chat-tools { position: absolute; top: -16px; z-index: 5; display: flex; align-items: center; gap: 2px; padding: 2px 4px; border: 1px solid hsl(var(--border)); border-radius: 999px; background: hsl(var(--card)); color: hsl(var(--muted-foreground)); box-shadow: 0 2px 8px hsl(0 0% 0% / .14); font-size: 10.5px; font-weight: 700; white-space: nowrap; opacity: 0; pointer-events: none; transition: opacity .12s; }
  .chat-row.is-mine .chat-tools { right: 0; }
  .chat-row:not(.is-mine) .chat-tools { left: 0; }
  .chat-row:hover .chat-tools, .chat-tools:focus-within { opacity: 1; pointer-events: auto; }
  .chat-tools button { padding: 2px 6px; border-radius: 999px; line-height: 1.4; }
  .chat-tools button:hover { background: hsl(var(--muted)); color: hsl(var(--foreground)); }
  .chat-tools-sep { width: 1px; height: 14px; margin: 0 2px; background: hsl(var(--border)); }
  @media (hover: none) { .chat-tools { position: static; flex-wrap: wrap; margin-top: 4px; border-radius: 10px; opacity: 1; pointer-events: auto; } }
'''
    css = css.replace(old, new)
    done.append("index.css")

for p, t in ((app_p, app), (css_p, css)):
    if p.split("/")[-1] in done:
        open(p, "w", encoding="utf-8").write(t)
        print("updated", p)
if not done:
    print("nothing to do")
PY
echo "Done. Next: pnpm --filter @workspace/operation-database-system run check"
