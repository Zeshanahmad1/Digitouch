import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Hash, LogOut, Lock, Plus, Trash2, UserPlus, Users } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api-fetch";
import { onLive } from "@/lib/live-events";
import { ensureDirectConversation, openChannelChat, openDirectChat } from "@/lib/comm-store";
import { useCurrentMemberState } from "@/hooks/use-current-member";
import { unreadFor, useConversationsLite, useMyStatus, usePeople } from "@/hooks/use-people";
import { Avatar, useCommStyles } from "@/components/comm-ui";

const PRESETS = [
  { id: "available", label: "Available" },
  { id: "busy", label: "Busy" },
  { id: "in_a_meeting", label: "In a meeting" },
  { id: "away", label: "Away" },
  { id: "dnd", label: "Do not disturb" },
] as const;

interface Channel {
  id: number;
  name: string;
  slug: string;
  category: string;
  visibility: "public" | "private";
  description: string;
  memberCount: number;
  joined: boolean;
  createdBy: number;
  createdByName: string;
}

/** Where a chat opens: the Team chat page passes its own opener so the chat shows in the big pane; elsewhere it is a docked window. */
type OpenChat = (conversationId: number, title: string) => void;

const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

function MyStatus({ meId }: { meId: number }) {
  const qc = useQueryClient();
  const status = useMyStatus(meId);
  const [preset, setPreset] = useState("available");
  const [text, setText] = useState("");
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (status.data && !dirty) {
      setPreset(status.data.inCall ? "in_a_call" : status.data.preset);
      setText(status.data.text);
    }
  }, [status.data, dirty]);
  const save = useMutation({
    mutationFn: () => apiFetch("/users/me/status", { method: "PUT", body: JSON.stringify({ preset, text }) }),
    onSuccess: () => {
      setDirty(false);
      void qc.invalidateQueries({ queryKey: ["my-status"] });
    },
  });
  return (
    <form
      className="pp-mine"
      aria-label="Your status"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <select
        aria-label="Status"
        value={preset}
        onChange={(e) => {
          const next = e.target.value;
          setPreset(next);
          setText(PRESETS.find((p) => p.id === next)?.label ?? "");
          setDirty(true);
        }}
      >
        {preset === "in_a_call" && <option value="in_a_call">In a call</option>}
        {PRESETS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
      <input
        aria-label="Custom status text"
        value={text}
        maxLength={60}
        placeholder="What are you up to?"
        onChange={(e) => {
          setText(e.target.value);
          setDirty(true);
        }}
      />
      {dirty && (
        <button type="submit" className="pp-btn" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Update status"}
        </button>
      )}
      {save.isError && <span className="pp-err">{errText(save.error, "Could not save the status.")}</span>}
    </form>
  );
}

function ChannelsSection({ meId, isAdmin, onOpen }: { meId: number; isAdmin: boolean; onOpen?: OpenChat }) {
  const openChannel: OpenChat = onOpen ?? openChannelChat;
  const qc = useQueryClient();
  const people = usePeople();
  const convs = useConversationsLite();
  const channels = useQuery({ queryKey: ["chat-channels"], queryFn: () => apiFetch<Channel[]>("/chat/channels"), refetchInterval: 60_000 });
  useEffect(() => onLive("channels-changed", () => void qc.invalidateQueries({ queryKey: ["chat-channels"] })), [qc]);

  const [open, setOpen] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [members, setMembers] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [addingTo, setAddingTo] = useState<number | null>(null);
  const [addIds, setAddIds] = useState<number[]>([]);

  const list = channels.data ?? [];
  const categories = useMemo(() => [...new Set(list.map((c) => c.category))], [list]);
  const grouped = useMemo(() => {
    const map = new Map<string, Channel[]>();
    for (const c of list) map.set(c.category, [...(map.get(c.category) ?? []), c]);
    return [...map.entries()];
  }, [list]);

  const create = useMutation({
    mutationFn: () => apiFetch<Channel>("/chat/channels", { method: "POST", body: JSON.stringify({ name, visibility, category, description, memberIds: members }) }),
    onSuccess: (c) => {
      setCreating(false);
      setName("");
      setCategory("");
      setDescription("");
      setMembers([]);
      setError("");
      void qc.invalidateQueries({ queryKey: ["chat-channels"] });
      void qc.invalidateQueries({ queryKey: ["comm-conversations"] });
      openChannel(c.id, c.name);
    },
    onError: (e) => setError(errText(e, "Could not create the channel.")),
  });

  async function join(c: Channel) {
    try {
      await apiFetch(`/chat/channels/${c.id}/join`, { method: "POST" });
      void qc.invalidateQueries({ queryKey: ["chat-channels"] });
      void qc.invalidateQueries({ queryKey: ["comm-conversations"] });
      openChannel(c.id, c.name);
    } catch (e) {
      setError(errText(e, "Could not join the channel."));
    }
  }

  async function leave(c: Channel) {
    try {
      await apiFetch(`/chat/channels/${c.id}/leave`, { method: "POST" });
      void qc.invalidateQueries({ queryKey: ["chat-channels"] });
      void qc.invalidateQueries({ queryKey: ["comm-conversations"] });
    } catch (e) {
      setError(errText(e, "Could not leave the channel."));
    }
  }

  async function addMembers(c: Channel) {
    if (addIds.length === 0) return;
    try {
      await apiFetch(`/chat/channels/${c.id}/members`, { method: "POST", body: JSON.stringify({ memberIds: addIds }) });
      setAddingTo(null);
      setAddIds([]);
      setError("");
      void qc.invalidateQueries({ queryKey: ["chat-channels"] });
    } catch (e) {
      setError(errText(e, "Could not add the people."));
    }
  }

  async function removeChannel(c: Channel) {
    if (confirmDelete !== c.id) {
      setConfirmDelete(c.id);
      return;
    }
    try {
      await apiFetch(`/chat/channels/${c.id}`, { method: "DELETE" });
      setConfirmDelete(null);
      void qc.invalidateQueries({ queryKey: ["chat-channels"] });
    } catch (e) {
      setError(errText(e, "Could not delete the channel."));
    }
  }

  return (
    <div>
      <button type="button" className="pp-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
        <span>Channels</span>
        <span className="pp-count">{list.filter((c) => c.joined).length}</span>
      </button>
      {open && (
        <>
          {list.length === 0 && !channels.isLoading && <div className="pp-empty">No channels yet. Create the first one.</div>}
          {grouped.map(([cat, items]) => (
            <div key={cat}>
              <div className="pp-cat">{cat}</div>
              {items.map((c) => {
                const unread = (convs.data ?? []).find((x) => x.id === c.id)?.unreadCount ?? 0;
                const manager = c.createdBy === meId || isAdmin;
                return (
                  <div key={c.id}>
                    <div style={{ display: "flex", alignItems: "center" }}>
                    <button type="button" className="pp-row" title={c.description || c.name} onClick={() => (c.joined ? openChannel(c.id, c.name) : void join(c))}>
                      {c.visibility === "private" ? <Lock size={14} aria-label="Private channel" /> : <Hash size={14} aria-label="Public channel" />}
                      <span className="pp-text">
                        <span className="pp-name">{c.name}</span>
                        <span className="pp-status">
                          {c.visibility === "private" ? "Private" : "Public"} · {c.memberCount} {c.memberCount === 1 ? "member" : "members"}
                        </span>
                      </span>
                      {unread > 0 && <span className="pp-badge">{unread}</span>}
                      {!c.joined && <span className="pp-link">Join</span>}
                    </button>
                    {manager && (
                      <button type="button" className="pp-link" aria-label={`Add people to ${c.name}`} title="Add people" onClick={() => { setAddingTo(addingTo === c.id ? null : c.id); setAddIds([]); setError(""); }}>
                        <UserPlus size={12} />
                      </button>
                    )}
                    {c.joined && (
                      <button type="button" className="pp-link" aria-label={`Leave ${c.name}`} title="Leave channel" onClick={() => void leave(c)}>
                        <LogOut size={12} />
                      </button>
                    )}
                    {manager && (
                      <button type="button" className="pp-link" aria-label={confirmDelete === c.id ? `Confirm delete ${c.name}` : `Delete channel ${c.name}`} title={confirmDelete === c.id ? "Click again to delete" : "Delete channel"} onClick={() => void removeChannel(c)}>
                        {confirmDelete === c.id ? "Sure?" : <Trash2 size={12} />}
                      </button>
                    )}
                    </div>
                    {addingTo === c.id && (
                      <form className="pp-form" aria-label={`Add people to ${c.name}`} onSubmit={(e) => { e.preventDefault(); void addMembers(c); }}>
                        <label htmlFor={`add-${c.id}`}>Add people to {c.name}</label>
                        <select id={`add-${c.id}`} multiple size={4} value={addIds.map(String)} onChange={(e) => setAddIds([...e.target.selectedOptions].map((o) => Number(o.value)))}>
                          {(people.data ?? []).map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                        {error && <span className="pp-err" role="alert">{error}</span>}
                        <div style={{ display: "flex", gap: 6 }}>
                          <button type="submit" className="pp-btn" disabled={addIds.length === 0}>Add</button>
                          <button type="button" className="pp-btn ghost" onClick={() => { setAddingTo(null); setAddIds([]); setError(""); }}>Cancel</button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          {error && !creating && <div className="pp-err">{error}</div>}
          {creating ? (
            <form
              className="pp-form"
              aria-label="New channel"
              onSubmit={(e) => {
                e.preventDefault();
                setError("");
                create.mutate();
              }}
            >
              <label htmlFor="ch-name">Channel name</label>
              <input id="ch-name" value={name} maxLength={40} required autoFocus placeholder="for example noc-night-shift" onChange={(e) => setName(e.target.value)} />
              <label htmlFor="ch-vis">Who can see it</label>
              <select id="ch-vis" value={visibility} onChange={(e) => setVisibility(e.target.value === "private" ? "private" : "public")}>
                <option value="public">Public: everyone can find and join</option>
                <option value="private">Private: only people you add</option>
              </select>
              <label htmlFor="ch-cat">Category</label>
              <input id="ch-cat" list="ch-cats" value={category} maxLength={30} placeholder="General" onChange={(e) => setCategory(e.target.value)} />
              <datalist id="ch-cats">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
              <label htmlFor="ch-desc">Description (optional)</label>
              <input id="ch-desc" value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} />
              <label htmlFor="ch-people">Add people (optional)</label>
              <select id="ch-people" multiple size={4} value={members.map(String)} onChange={(e) => setMembers([...e.target.selectedOptions].map((o) => Number(o.value)))}>
                {(people.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              {error && <span className="pp-err" role="alert">{error}</span>}
              <div style={{ display: "flex", gap: 6 }}>
                <button type="submit" className="pp-btn" disabled={create.isPending || name.trim().length < 2}>
                  {create.isPending ? "Creating…" : "Create channel"}
                </button>
                <button type="button" className="pp-btn ghost" onClick={() => { setCreating(false); setError(""); }}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button type="button" className="pp-link" onClick={() => setCreating(true)}>
              <Plus size={12} style={{ display: "inline", verticalAlign: "-2px" }} aria-hidden="true" /> New channel
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** Sidebar block: other signed-in people (photo, name, live status) and channels. Clicking a person opens a private 1-to-1 chat. */
export function PeopleSidebar({ onOpenConversation }: { onOpenConversation?: OpenChat } = {}) {
  useCommStyles();
  const { member } = useCurrentMemberState();
  const people = usePeople(Boolean(member));
  const convs = useConversationsLite(Boolean(member));
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState("");
  const [showOffline, setShowOffline] = useState(false);
  const [error, setError] = useState("");

  const all = people.data ?? [];
  const online = all.filter((p) => p.online);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((p) => (showOffline || p.online || q) && (!q || p.name.toLowerCase().includes(q) || (p.statusText ?? "").toLowerCase().includes(q)));
  }, [all, query, showOffline]);

  if (!member) return null;

  async function openWith(p: (typeof all)[number]) {
    setError("");
    try {
      const person = { id: p.id, name: p.name, imageUrl: p.imageUrl };
      if (onOpenConversation) onOpenConversation(await ensureDirectConversation(person), p.name);
      else await openDirectChat(person);
    } catch (e) {
      setError(errText(e, "Could not open the chat."));
    }
  }

  return (
    <div className="pp-wrap" aria-label="People and channels">
      <button type="button" className="pp-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Users size={14} aria-hidden="true" />
        <span>People</span>
        <span className="pp-count">{online.length} online</span>
      </button>
      {open && (
        <>
          <MyStatus meId={member.id} />
          <input className="pp-search" type="search" aria-label="Search people" placeholder="Search people" value={query} onChange={(e) => setQuery(e.target.value)} />
          {people.isLoading && <div className="pp-empty">Loading…</div>}
          {people.isError && <div className="pp-err">Could not load the team list.</div>}
          {!people.isLoading && shown.length === 0 && <div className="pp-empty">{all.length === 0 ? "No other team members yet." : "Nobody is online right now."}</div>}
          {shown.map((p) => {
            const unread = unreadFor(convs.data, member.id, p.id);
            return (
              <button key={p.id} type="button" className="pp-row" title={`Chat with ${p.name}`} onClick={() => void openWith(p)}>
                <Avatar name={p.name} imageUrl={p.imageUrl} state={p.online ? (p.inCall ? "call" : "on") : "off"} />
                <span className="pp-text">
                  <span className="pp-name">{p.name}</span>
                  <span className="pp-status">{p.online ? (p.inCall ? "In a call" : p.statusText) : "Offline"}</span>
                </span>
                {unread > 0 && <span className="pp-badge" aria-label={`${unread} unread`}>{unread}</span>}
              </button>
            );
          })}
          {all.length > online.length && (
            <button type="button" className="pp-link" onClick={() => setShowOffline((v) => !v)}>
              {showOffline ? "Hide offline" : `Show offline (${all.length - online.length})`}
            </button>
          )}
          {error && <div className="pp-err">{error}</div>}
        </>
      )}
      <ChannelsSection meId={member.id} isAdmin={member.isAdmin} onOpen={onOpenConversation} />
    </div>
  );
}
