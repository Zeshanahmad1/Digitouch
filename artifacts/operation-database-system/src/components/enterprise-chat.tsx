import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Search,
  Phone,
  Plus,
  Send,
  Mic,
  MicOff,
  Paperclip,
  Check,
  CheckCheck,
  ArrowLeft,
  Pin,
  RefreshCw,
  FileText,
  Download,
  X,
  Hash,
  MessageSquare,
  Users,
  Copy,
  Info,
  Loader2,
  UserPlus,
  Image as ImageIcon,
  Settings,
  Volume2,
  VolumeX,
  SlidersHorizontal,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { useCurrentMember, useCurrentMemberState, roleLabel } from "@/hooks/use-current-member";
import { usePeople, type PersonLite } from "@/hooks/use-people";
import { onLive } from "@/lib/live-events";
import { ensureDirectConversation, startVoiceCall } from "@/lib/comm-store";
import { displayName } from "@/lib/display-name";
import { UserAvatar } from "@/components/user-avatar";
import { NewGroupModal } from "@/components/new-group-modal";

type ChatStyle = "whatsapp" | "slack" | "teams" | "telegram";
type FilterCategory = "all" | "contacts" | "personal" | "noc" | "managers" | "leaders" | "hr" | "finance";
type RoleFilter = "all" | "leaders" | "managers" | "noc" | "hr" | "finance";

function playChatChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch {
    /* audio not supported or blocked */
  }
}

interface Message {
  id: number;
  conversationId: number;
  senderId: number;
  senderName: string;
  senderRole?: string;
  body: string;
  createdAt: string;
  deliveryStatus?: "sent" | "delivered" | "read";
  pinnedAt?: string | null;
  quotedMessageId?: number | null;
  attachmentUrl?: string | null;
  attachmentName?: string | null;
  reactions?: Record<string, number[]>;
  audioUrl?: string | null;
  transcription?: string | null;
}

export default function EnterpriseChat() {
  const qc = useQueryClient();
  const me = useCurrentMember();
  const { member: meState } = useCurrentMemberState();
  const people = usePeople();

  const [chatStyle, setChatStyle] = useState<ChatStyle>(() => {
    try {
      return (localStorage.getItem("ops-chat-style") as ChatStyle) || "whatsapp";
    } catch {
      return "whatsapp";
    }
  });

  const handleStyleChange = (style: ChatStyle) => {
    setChatStyle(style);
    try {
      localStorage.setItem("ops-chat-style", style);
    } catch {
      /* ignore */
    }
  };

  const [category, setCategory] = useState<FilterCategory>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedConvId, setSelectedConvId] = useState<number | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [openingPeerId, setOpeningPeerId] = useState<number | null>(null);
  const [chatNotice, setChatNotice] = useState<{ kind: "error" | "ok"; text: string } | null>(null);

  const [showRightDrawer, setShowRightDrawer] = useState(false);
  const [showProfileDrawer, setShowProfileDrawer] = useState(false);
  const [profilePeer, setProfilePeer] = useState<any>(null);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showChatSettings, setShowChatSettings] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try {
      return localStorage.getItem("ops-chat-sound") !== "0";
    } catch {
      return true;
    }
  });
  const [enterToSend, setEnterToSend] = useState(() => {
    try {
      return localStorage.getItem("ops-chat-enter-send") !== "0";
    } catch {
      return true;
    }
  });

  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [groupByRole, setGroupByRole] = useState(true);

  const [inputText, setInputText] = useState("");
  const [quotedMessage, setQuotedMessage] = useState<Message | null>(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<any>(null);

  const [typers, setTypers] = useState<Record<number, { name: string; at: number }>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const convsQuery = useQuery({
    queryKey: ["comm-conversations"],
    queryFn: () => apiFetch<any[]>("/chat/conversations"),
    refetchInterval: 6000,
  });

  const presenceQuery = useQuery({
    queryKey: ["chat-presence"],
    queryFn: () => apiFetch<any[]>("/chat/presence"),
    refetchInterval: 15000,
  });

  const presenceById = useMemo(() => {
    const map = new Map<number, any>();
    for (const p of presenceQuery.data ?? []) map.set(Number(p.id), p);
    return map;
  }, [presenceQuery.data]);

  const myId = Number(meState?.id ?? me?.id ?? 0);

  // Team contacts derived from signed-in / active members + live presence
  const teamContacts = useMemo(() => {
    const raw = (people.data ?? []).filter((p) => p.id !== myId && p.active !== false);
    const merged = raw.map((p) => {
      const pres = presenceById.get(p.id);
      return {
        ...p,
        online: Boolean(pres?.online ?? p.online),
        imageUrl: p.imageUrl || p.avatarUrl || null,
      };
    });
    const q = searchQuery.trim().toLowerCase();
    const filtered = merged.filter((p) => {
      const roleStr = String(p.role || "member").toLowerCase();
      // Tab Category filter
      if (category === "noc" && !["member", "read_only_member"].includes(roleStr)) return false;
      if (category === "managers" && !["admin", "super_admin", "manager"].includes(roleStr)) return false;
      if (category === "leaders" && !["superadmin", "ceo", "director"].includes(roleStr)) return false;
      if (category === "hr" && roleStr !== "hr_manager") return false;
      if (category === "finance" && roleStr !== "finance_manager") return false;

      // Dropdown Role filter
      if (roleFilter === "leaders" && !["superadmin", "ceo", "director"].includes(roleStr)) return false;
      if (roleFilter === "managers" && !["admin", "super_admin", "manager"].includes(roleStr)) return false;
      if (roleFilter === "noc" && !["member", "read_only_member"].includes(roleStr)) return false;
      if (roleFilter === "hr" && roleStr !== "hr_manager") return false;
      if (roleFilter === "finance" && roleStr !== "finance_manager") return false;

      if (!q) return true;
      return [p.name, p.email, p.designation, p.jobTitle, roleLabel(p.role as any)]
        .map((v) => String(v ?? "").toLowerCase())
        .some((v) => v.includes(q));
    });
    return filtered.sort((a, b) => Number(Boolean(b.online)) - Number(Boolean(a.online)) || a.name.localeCompare(b.name));
  }, [people.data, myId, presenceById, searchQuery, category, roleFilter]);

  const onlineContactsCount = useMemo(
    () => teamContacts.filter((c) => c.online).length,
    [teamContacts],
  );

  const conversations = convsQuery.data ?? [];
  const filteredConversations = conversations.filter((c: any) => {
    if (category === "contacts") return false;
    if (Boolean(c.archivedAt) !== showArchived) return false;
    if (category === "personal" && c.kind !== "direct") return false;
    if (category === "noc" && c.category !== "noc" && c.kind !== "channel") return false;
    if (category === "managers" && c.category !== "managers") return false;
    if (category === "leaders" && c.category !== "leaders") return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return String(c.name || "").toLowerCase().includes(q);
    }
    return true;
  });

  const activeConv =
    conversations.find((c: any) => c.id === selectedConvId) ||
    filteredConversations[0] ||
    null;

  const messagesQuery = useQuery({
    queryKey: ["dm-messages", activeConv?.id],
    queryFn: () =>
      activeConv ? apiFetch<Message[]>(`/chat/conversations/${activeConv.id}/messages`) : Promise.resolve([]),
    enabled: Boolean(activeConv?.id),
    refetchInterval: 4000,
  });

  const messagesList = messagesQuery.data ?? [];
  const visibleMessages = messagesList.filter((m) => {
    if (pinnedOnly && !m.pinnedAt) return false;
    return true;
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [visibleMessages.length, activeConv?.id]);

  useEffect(() => {
    if (!activeConv?.id) return;
    const convId = activeConv.id;
    const offs = [
      onLive<{ conversationId: number }>("chat", (ev) => {
        if (ev.conversationId === convId) {
          void qc.invalidateQueries({ queryKey: ["dm-messages", convId] });
        }
        void qc.invalidateQueries({ queryKey: ["comm-conversations"] });
      }),
      onLive<{ conversationId: number; memberId: number; name: string }>("typing", (ev) => {
        if (ev.conversationId === convId && ev.memberId !== myId) {
          setTypers((t) => ({ ...t, [ev.memberId]: { name: ev.name, at: Date.now() } }));
        }
      }),
      onLive<{ conversationId: number }>("chat-read", (ev) => {
        if (ev.conversationId === convId) {
          void qc.invalidateQueries({ queryKey: ["dm-messages", convId] });
        }
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [activeConv?.id, myId, qc]);

  useEffect(() => {
    if (!activeConv?.id) return;
    void apiFetch(`/chat/conversations/${activeConv.id}/read`, { method: "POST" })
      .then(() => qc.invalidateQueries({ queryKey: ["comm-conversations"] }))
      .catch(() => undefined);
  }, [activeConv?.id, qc]);

  useEffect(() => {
    if (!chatNotice) return;
    const t = window.setTimeout(() => setChatNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [chatNotice]);

  const sendMutation = useMutation({
    mutationFn: (payload: { body: string; attachmentName?: string; attachmentUrl?: string }) =>
      apiFetch<any>(`/chat/conversations/${activeConv!.id}/messages`, {
        method: "POST",
        body: JSON.stringify({
          body: payload.body,
          attachmentName: payload.attachmentName ?? null,
          attachmentUrl: payload.attachmentUrl ?? null,
          quotedMessageId: quotedMessage?.id ?? null,
        }),
      }),
    onSuccess: () => {
      setInputText("");
      setQuotedMessage(null);
      setShowAttachMenu(false);
      void qc.invalidateQueries({ queryKey: ["dm-messages", activeConv?.id] });
      void qc.invalidateQueries({ queryKey: ["comm-conversations"] });
    },
    onError: (err) => {
      setChatNotice({ kind: "error", text: err instanceof Error ? err.message : "Message could not be sent." });
    },
  });

  const pinMutation = useMutation({
    mutationFn: (msgId: number) =>
      apiFetch<any>(`/chat/messages/${msgId}/pin`, { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["dm-messages", activeConv?.id] });
    },
  });

  const reactionMutation = useMutation({
    mutationFn: ({ msgId, emoji }: { msgId: number; emoji: string }) =>
      apiFetch<any>(`/chat/messages/${msgId}/reactions`, {
        method: "POST",
        body: JSON.stringify({ emoji }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["dm-messages", activeConv?.id] });
    },
  });

  const searchGroundingMutation = useMutation({
    mutationFn: (query: string) =>
      apiFetch<any>("/ai/search-grounding", {
        method: "POST",
        body: JSON.stringify({ query }),
      }),
  });

  const handleOpenContact = async (person: PersonLite) => {
    setOpeningPeerId(person.id);
    setChatNotice(null);
    try {
      const convId = await ensureDirectConversation({
        id: person.id,
        name: person.name,
        imageUrl: person.imageUrl || person.avatarUrl || undefined,
      });
      await qc.invalidateQueries({ queryKey: ["comm-conversations"] });
      setShowArchived(false);
      if (category === "contacts") setCategory("all");
      setSelectedConvId(convId);
      setMobileShowThread(true);
    } catch (err) {
      setChatNotice({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not open chat with this teammate.",
      });
    } finally {
      setOpeningPeerId(null);
    }
  };

  const handleImageSelect = (file?: File) => {
    if (!file || !activeConv) return;
    if (!file.type.startsWith("image/")) {
      setChatNotice({ kind: "error", text: "Please select an image file (PNG, JPG, WebP, GIF)." });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setChatNotice({ kind: "error", text: "Images must be under 10 MB." });
      return;
    }
    setSelectedImageFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      setImagePreviewUrl(String(reader.result));
    };
    reader.readAsDataURL(file);
  };

  const handleSendMessage = async () => {
    const text = inputText.trim();
    if (!text && !selectedImageFile) return;
    if (!activeConv || sendMutation.isPending) return;

    if (selectedImageFile && imagePreviewUrl) {
      sendMutation.mutate({
        body: text || `📷 Shared image: ${selectedImageFile.name}`,
        attachmentName: selectedImageFile.name,
        attachmentUrl: imagePreviewUrl,
      });
      setSelectedImageFile(null);
      setImagePreviewUrl(null);
      setInputText("");
      if (soundEnabled) playChatChime();
      return;
    }

    if (text.startsWith("/search ")) {
      const q = text.slice(8).trim();
      setInputText("");
      sendMutation.mutate({ body: `🔍 Grounded Search: "${q}"...` });
      try {
        const res = await searchGroundingMutation.mutateAsync(q);
        const sourcesText = res.sources?.length
          ? `\n\nSources:\n${res.sources.map((s: any) => `• ${s.title} (${s.url})`).join("\n")}`
          : "";
        sendMutation.mutate({ body: `💡 Answer for "${q}":\n${res.text}${sourcesText}` });
      } catch (err) {
        sendMutation.mutate({ body: `❌ Search grounding unavailable: ${(err as Error).message}` });
      }
      if (soundEnabled) playChatChime();
      return;
    }

    if (text.startsWith("/ticket ")) {
      const ref = text.slice(8).trim().toUpperCase();
      sendMutation.mutate({ body: `🎫 Referenced Ticket: #${ref}` });
      setInputText("");
      if (soundEnabled) playChatChime();
      return;
    }

    if (text.startsWith("/alarm ")) {
      const alarm = text.slice(7).trim();
      sendMutation.mutate({ body: `🚨 NOC Alarm Flag: "${alarm}" — Triggered for shift review.` });
      setInputText("");
      if (soundEnabled) playChatChime();
      return;
    }

    if (text.startsWith("/dto ")) {
      const dto = text.slice(5).trim();
      sendMutation.mutate({ body: `📊 Traffic DTO Reference: ${dto} — Margin check initiated.` });
      setInputText("");
      if (soundEnabled) playChatChime();
      return;
    }

    sendMutation.mutate({ body: text });
    if (soundEnabled) playChatChime();
  };

  const handleFileAttach = (file?: File) => {
    if (!file || !activeConv) return;
    if (file.size > 10 * 1024 * 1024) {
      setChatNotice({ kind: "error", text: "Attachments must be under 10 MB." });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      sendMutation.mutate({
        body: `📎 Shared attachment: ${file.name}`,
        attachmentName: file.name,
        attachmentUrl: String(reader.result),
      });
      if (soundEnabled) playChatChime();
    };
    reader.readAsDataURL(file);
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        setIsTranscribing(true);

        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64 = String(reader.result);
          try {
            const res = await apiFetch<any>("/ai/transcribe", {
              method: "POST",
              body: JSON.stringify({ audioBase64: base64, mimeType: "audio/webm" }),
            });
            if (res?.text) {
              setInputText((prev) => (prev ? `${prev} ${res.text}` : res.text));
            }
          } catch {
            setChatNotice({ kind: "error", text: "Voice transcription service is unavailable right now." });
          } finally {
            setIsTranscribing(false);
          }
        };
        reader.readAsDataURL(audioBlob);
        stream.getTracks().forEach((track) => track.stop());
      };

      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setChatNotice({ kind: "error", text: "Microphone access is required to record voice notes." });
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      clearInterval(recordingTimerRef.current);
    }
  };

  const peerForConv = (c: any) => {
    if (!c || c.kind !== "direct") return null;
    const otherId = (c.memberIds ?? []).find((id: number) => Number(id) !== myId);
    if (!otherId) return null;
    const fromRoster = (people.data ?? []).find((p) => p.id === Number(otherId));
    const pres = presenceById.get(Number(otherId));
    if (!fromRoster && !pres) return null;
    return {
      ...(fromRoster || pres),
      online: Boolean(pres?.online ?? fromRoster?.online),
      imageUrl: fromRoster?.imageUrl || fromRoster?.avatarUrl || null,
    };
  };

  const activePeer = useMemo(() => peerForConv(activeConv), [activeConv, myId, people.data, presenceById]);

  const activeTypers = useMemo(() => {
    const cutoff = Date.now() - 6000;
    return Object.values(typers).filter((t) => t.at > cutoff);
  }, [typers]);

  // Balanced light + dark styling for all 4 layout skins
  const isWhatsApp = chatStyle === "whatsapp";
  const isSlack = chatStyle === "slack";
  const isTeams = chatStyle === "teams";

  const appShellClass = isWhatsApp
    ? "bg-card text-foreground dark:bg-[#111b21] dark:text-[#e9edef]"
    : isSlack
      ? "bg-card text-foreground dark:bg-slate-950 dark:text-slate-100"
      : isTeams
        ? "bg-card text-foreground dark:bg-[#1b1c24] dark:text-slate-100"
        : "bg-card text-foreground dark:bg-[#0e1621] dark:text-slate-100";

  const headerBg = isWhatsApp
    ? "bg-muted/60 border-border dark:bg-[#202c33] dark:border-[#2a3942]"
    : isSlack
      ? "bg-muted/70 border-border dark:bg-[#121016] dark:border-slate-800"
      : isTeams
        ? "bg-muted/60 border-border dark:bg-[#242632] dark:border-slate-800"
        : "bg-muted/60 border-border dark:bg-[#17212b] dark:border-slate-800";

  const sidebarBg = isWhatsApp
    ? "bg-card border-border dark:bg-[#111b21] dark:border-[#2a3942]"
    : isSlack
      ? "bg-card border-border dark:bg-[#19171d] dark:border-slate-800"
      : isTeams
        ? "bg-card border-border dark:bg-[#1f202b] dark:border-slate-800"
        : "bg-card border-border dark:bg-[#0e1621] dark:border-slate-800";

  const feedBg = isWhatsApp
    ? "bg-[#efeae2]/65 bg-[radial-gradient(hsl(var(--foreground)/0.07)_1px,transparent_1px)] [background-size:16px_16px] dark:bg-[#0b141a] dark:bg-[radial-gradient(#202c33_1px,transparent_1px)]"
    : "bg-background/70 dark:bg-transparent";

  return (
    <div className={`relative flex h-[calc(100dvh-110px)] min-h-[540px] w-full overflow-hidden rounded-3xl border border-border/80 shadow-xl ${appShellClass}`}>
      {/* LEFT SIDEBAR: Signed-In Contacts & Conversations */}
      <aside
        className={`${
          mobileShowThread ? "hidden sm:flex" : "flex"
        } w-full flex-col border-r sm:w-[340px] md:w-[380px] shrink-0 ${sidebarBg}`}
      >
        {/* Sidebar Header */}
        <div className={`flex h-16 shrink-0 items-center justify-between border-b px-4 ${headerBg}`}>
          <button
            type="button"
            className="flex min-w-0 cursor-pointer items-center gap-3 text-left transition hover:opacity-85"
            onClick={() => {
              setProfilePeer({ ...(meState || me), imageUrl: (meState as any)?.avatarUrl });
              setShowProfileDrawer(true);
            }}
          >
            <div className="relative shrink-0">
              <UserAvatar
                name={displayName(me?.name)}
                imageUrl={(meState as any)?.avatarUrl ?? undefined}
                size={40}
              />
              <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-card bg-emerald-500" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-black leading-tight text-foreground">
                {displayName(me?.name)}
              </p>
              <p className="truncate font-mono text-[10px] font-bold text-primary">
                {roleLabel((meState?.role || me?.role) as any)}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1.5">
            <select
              aria-label="Chat layout style"
              value={chatStyle}
              onChange={(e) => handleStyleChange(e.target.value as ChatStyle)}
              className="rounded-lg border border-border bg-background px-2 py-1 text-[11px] font-extrabold text-foreground outline-none focus:border-primary"
            >
              <option value="whatsapp">WhatsApp</option>
              <option value="slack">Slack</option>
              <option value="teams">Teams</option>
              <option value="telegram">Telegram</option>
            </select>

            <button
              type="button"
              onClick={() => setShowChatSettings(true)}
              className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
              title="Chat Settings & Preferences"
            >
              <Settings size={15} />
            </button>

            <button
              type="button"
              onClick={() => setShowNewGroup(true)}
              className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
              title="New group or channel"
            >
              <Plus size={15} />
            </button>

            <button
              type="button"
              onClick={() => {
                void convsQuery.refetch();
                void people.refetch();
              }}
              className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
              title="Refresh chats & contacts"
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="border-b border-border/70 p-3">
          <div className="relative flex items-center">
            <Search size={14} className="pointer-events-none absolute left-3 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search people, chats, or rooms…"
              className="w-full rounded-xl border border-input bg-background py-2 pl-9 pr-8 text-xs font-medium text-foreground outline-none focus:border-primary"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-3 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border/70 px-3 py-2 no-scrollbar">
          {(
            [
              ["all", "All"],
              ["contacts", `Contacts (${teamContacts.length})`],
              ["personal", "Direct"],
              ["noc", "NOC"],
              ["managers", "Managers"],
              ["leaders", "Leaders"],
              ["hr", "HR"],
              ["finance", "Finance"],
            ] as const
          ).map(([val, label]) => {
            const active = category === val;
            return (
              <button
                key={val}
                type="button"
                onClick={() => setCategory(val)}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition ${
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Conversations + Team Contacts Directory */}
        <div className="flex-1 overflow-y-auto divide-y divide-border/50">
          {category !== "contacts" && (
            <>
              {filteredConversations.map((c: any) => {
                const isSelected = activeConv?.id === c.id;
                const unread = Number(c.unreadCount ?? 0);
                const directPeer = peerForConv(c);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedConvId(c.id);
                      setMobileShowThread(true);
                    }}
                    className={`flex w-full cursor-pointer items-center gap-3 p-3 text-left transition ${
                      isSelected
                        ? "bg-primary/10 shadow-[inset_3px_0_0_hsl(var(--primary))]"
                        : "hover:bg-muted/50"
                    }`}
                  >
                    <div className="relative shrink-0">
                      {c.kind === "direct" ? (
                        <UserAvatar
                          name={directPeer?.name || displayName(c.name)}
                          imageUrl={directPeer?.imageUrl || undefined}
                          size={42}
                        />
                      ) : (
                        <div className="grid h-10 w-10 place-items-center rounded-full bg-primary/15 font-black text-primary">
                          <Hash size={17} />
                        </div>
                      )}
                      {directPeer && (
                        <span
                          className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-card ${
                            directPeer.online ? "bg-emerald-500" : "bg-muted-foreground/40"
                          }`}
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-extrabold text-foreground">
                          {displayName(c.name)}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                          {c.lastMessageAt
                            ? new Date(c.lastMessageAt).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : ""}
                        </span>
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p className="truncate text-[11px] text-muted-foreground">
                          {c.lastMessage || c.description || (c.kind === "direct" ? "Direct message" : "Channel")}
                        </p>
                        {unread > 0 && (
                          <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 font-mono text-[10px] font-black text-primary-foreground">
                            {unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}

              {filteredConversations.length === 0 && category !== "all" && category !== "personal" && (
                <div className="p-6 text-center text-xs text-muted-foreground">
                  No conversations match your current filter.
                </div>
              )}
            </>
          )}

          {/* Signed-in & active team contacts section */}
          {(category === "contacts" || category === "all" || category === "personal" || Boolean(searchQuery.trim())) && (
            <div className="bg-muted/20">
              <div className="flex items-center justify-between px-3 py-2 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                <span>
                  Signed-in &amp; Team Contacts ({onlineContactsCount} online / {teamContacts.length} total)
                </span>
                {people.isLoading && <Loader2 size={11} className="animate-spin" />}
              </div>

              {/* Role filter bar & grouping toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 px-3 py-1.5 bg-muted/30">
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal size={12} className="text-muted-foreground" />
                  <select
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}
                    className="rounded-lg border border-border bg-background px-2 py-0.5 text-[10px] font-bold text-foreground outline-none focus:border-primary"
                    aria-label="Filter contacts by role"
                  >
                    <option value="all">All Roles</option>
                    <option value="leaders">👑 Leadership (CEO, Director, Cloud Admin)</option>
                    <option value="managers">⚡ Operations Managers</option>
                    <option value="noc">🛠️ NOC Agents</option>
                    <option value="hr">👥 HR Managers</option>
                    <option value="finance">💰 Finance Managers</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => setGroupByRole((v) => !v)}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold border transition ${
                    groupByRole
                      ? "bg-primary/10 border-primary/30 text-primary"
                      : "border-border text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {groupByRole ? "Grouped" : "Flat List"}
                </button>
              </div>

              {teamContacts.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                  No matching team contacts found for this role filter.
                </div>
              ) : groupByRole ? (
                <div className="divide-y divide-border/40">
                  {[
                    { key: "leaders", label: "👑 Leadership & Executive", roles: ["ceo", "director", "superadmin"] },
                    { key: "managers", label: "⚡ Operations Management", roles: ["super_admin", "admin", "manager"] },
                    { key: "noc", label: "🛠️ NOC Engineering & Support", roles: ["member", "read_only_member"] },
                    { key: "hr", label: "👥 Human Resources", roles: ["hr_manager"] },
                    { key: "finance", label: "💰 Finance & Billing", roles: ["finance_manager"] },
                  ].map((sec) => {
                    const secContacts = teamContacts.filter((c) => sec.roles.includes(String(c.role || "member").toLowerCase()));
                    if (secContacts.length === 0) return null;
                    const secOnline = secContacts.filter((c) => c.online).length;
                    return (
                      <div key={sec.key} className="py-0.5">
                        <div className="flex items-center justify-between px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground bg-muted/40 border-b border-border/30">
                          <span>{sec.label} ({secContacts.length})</span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-mono text-[9px]">{secOnline} online</span>
                        </div>
                        <div className="divide-y divide-border/30">
                          {secContacts.map((person) => {
                            const busy = openingPeerId === person.id;
                            return (
                              <button
                                key={person.id}
                                type="button"
                                disabled={busy}
                                onClick={() => void handleOpenContact(person)}
                                className="flex w-full items-center gap-3 px-3 py-2 text-left transition hover:bg-muted/60 disabled:opacity-60"
                              >
                                <div className="relative shrink-0">
                                  <UserAvatar
                                    name={person.name}
                                    imageUrl={person.imageUrl || person.avatarUrl || undefined}
                                    size={36}
                                  />
                                  <span
                                    title={person.online ? "Online now" : "Offline"}
                                    className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-card ${
                                      person.online ? "bg-emerald-500" : "bg-muted-foreground/40"
                                    }`}
                                  />
                                </div>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="truncate text-xs font-extrabold text-foreground">
                                      {displayName(person.name)}
                                    </span>
                                    <span
                                      className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase ${
                                        person.online
                                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                          : "bg-muted text-muted-foreground"
                                      }`}
                                    >
                                      {person.online ? "Online" : "Offline"}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                                    {person.designation || person.jobTitle || roleLabel(person.role as any)}
                                    {person.statusText ? ` · ${person.statusText}` : ""}
                                  </p>
                                </div>

                                <span className="shrink-0 text-primary">
                                  {busy ? <Loader2 size={13} className="animate-spin" /> : <MessageSquare size={13} />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="divide-y divide-border/40">
                  {teamContacts.map((person) => {
                    const busy = openingPeerId === person.id;
                    return (
                      <button
                        key={person.id}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleOpenContact(person)}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-muted/60 disabled:opacity-60"
                      >
                        <div className="relative shrink-0">
                          <UserAvatar
                            name={person.name}
                            imageUrl={person.imageUrl || person.avatarUrl || undefined}
                            size={38}
                          />
                          <span
                            title={person.online ? "Online now" : "Offline"}
                            className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-card ${
                              person.online ? "bg-emerald-500" : "bg-muted-foreground/40"
                            }`}
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-extrabold text-foreground">
                              {displayName(person.name)}
                            </span>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase ${
                                person.online
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              {person.online ? "Online" : "Offline"}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                            {person.designation || person.jobTitle || roleLabel(person.role as any)}
                            {person.statusText ? ` · ${person.statusText}` : ""}
                          </p>
                        </div>

                        <span className="shrink-0 text-primary">
                          {busy ? <Loader2 size={14} className="animate-spin" /> : <MessageSquare size={14} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* CENTER THREAD WORKSPACE */}
      <main className={`${mobileShowThread ? "flex" : "hidden sm:flex"} relative flex-1 flex-col overflow-hidden`}>
        {chatNotice && (
          <div
            role="alert"
            className={`flex items-center justify-between gap-2 border-b px-4 py-2 text-xs font-bold ${
              chatNotice.kind === "error"
                ? "border-destructive/30 bg-destructive/10 text-destructive"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
            }`}
          >
            <span>{chatNotice.text}</span>
            <button type="button" onClick={() => setChatNotice(null)} aria-label="Dismiss alert">
              <X size={13} />
            </button>
          </div>
        )}

        {activeConv ? (
          <>
            {/* Thread Header */}
            <div className={`flex h-16 shrink-0 items-center justify-between border-b px-4 sm:px-5 ${headerBg}`}>
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted sm:hidden"
                  aria-label="Back to chats"
                >
                  <ArrowLeft size={17} />
                </button>
                <button
                  type="button"
                  className="flex min-w-0 cursor-pointer items-center gap-3 text-left"
                  onClick={() => {
                    if (activePeer) {
                      setProfilePeer(activePeer);
                      setShowProfileDrawer(true);
                    } else {
                      setShowRightDrawer((v) => !v);
                    }
                  }}
                >
                  {activeConv.kind === "direct" ? (
                    <UserAvatar
                      name={activePeer?.name || displayName(activeConv.name)}
                      imageUrl={activePeer?.imageUrl || undefined}
                      size={40}
                    />
                  ) : (
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/15 text-xs font-black text-primary">
                      <Hash size={17} />
                    </div>
                  )}
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-black leading-tight text-foreground">
                      {displayName(activeConv.name)}
                    </h2>
                    <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          activePeer
                            ? activePeer.online
                              ? "bg-emerald-500"
                              : "bg-muted-foreground/40"
                            : "bg-emerald-500"
                        }`}
                      />
                      {activeTypers.length
                        ? `${activeTypers.map((t) => t.name).join(", ")} typing…`
                        : activePeer
                          ? activePeer.online
                            ? "Online"
                            : activePeer.statusText || "Offline"
                          : "Active Channel · Live Updates"}
                    </p>
                  </div>
                </button>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => setPinnedOnly((v) => !v)}
                  aria-pressed={pinnedOnly}
                  className={`rounded-xl border p-2 transition ${
                    pinnedOnly
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                  title="Filter pinned messages"
                >
                  <Pin size={15} />
                </button>

                {activePeer && (
                  <button
                    type="button"
                    onClick={() => startVoiceCall(activeConv.id, activePeer)}
                    className="rounded-xl border border-border p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="Voice Call"
                  >
                    <Phone size={15} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowRightDrawer((v) => !v)}
                  className={`rounded-xl border p-2 transition ${
                    showRightDrawer
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                  title="Room & Team Details"
                >
                  <Info size={15} />
                </button>
              </div>
            </div>

            {/* Messages Feed */}
            <div className={`flex-1 overflow-y-auto p-4 space-y-3 ${feedBg}`}>
              <div className="flex justify-center my-2">
                <span className="rounded-full border border-border/60 bg-card/90 px-3 py-1 font-mono text-[10px] font-bold text-muted-foreground shadow-sm">
                  {pinnedOnly ? "Pinned Messages" : "Today"}
                </span>
              </div>

              {visibleMessages.length === 0 ? (
                <div className="my-12 text-center text-xs text-muted-foreground">
                  {pinnedOnly
                    ? "No pinned messages in this conversation."
                    : <>No messages yet. Send a message or type <code className="font-mono text-primary">/</code> for commands.</>}
                </div>
              ) : (
                visibleMessages.map((m) => {
                  const mine = m.senderId === myId;
                  const bubbleBg = mine
                    ? isWhatsApp
                      ? "bg-[#d9fdd3] text-slate-900 border-emerald-600/20 dark:bg-[#005c4b] dark:text-white dark:border-transparent"
                      : "bg-primary text-primary-foreground border-transparent"
                    : "bg-card text-card-foreground border-border dark:bg-[#202c33] dark:text-[#e9edef] dark:border-[#2a3942]";

                  const isImageAttachment =
                    m.attachmentUrl && /^data:image\/|\.(png|jpe?g|gif|webp)(\?|$)/i.test(m.attachmentUrl);

                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col group ${mine ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`relative max-w-[85%] sm:max-w-[70%] rounded-2xl border px-4 py-2.5 shadow-sm text-xs leading-relaxed ${bubbleBg}`}
                      >
                        {!mine && (
                          <div className="mb-1 flex items-center justify-between gap-3 font-mono text-[10px] font-bold text-primary dark:text-[#00a884]">
                            <span>{m.senderName}</span>
                            {m.senderRole && (
                              <span className="text-[9px] font-semibold text-muted-foreground">
                                {roleLabel(m.senderRole as any)}
                              </span>
                            )}
                          </div>
                        )}

                        {m.quotedMessageId && (
                          <div className="mb-2 rounded-lg border-l-2 border-primary/60 bg-black/5 dark:bg-black/25 p-2 text-[11px] opacity-90">
                            <span className="font-bold">Replying to message #{m.quotedMessageId}</span>
                          </div>
                        )}

                        {m.attachmentUrl && (
                          <div className="mb-2">
                            {isImageAttachment ? (
                              <img
                                src={m.attachmentUrl}
                                alt={m.attachmentName || "Attachment"}
                                className="max-h-56 rounded-xl border border-border/50 object-contain"
                              />
                            ) : (
                              <a
                                href={m.attachmentUrl}
                                download={m.attachmentName || "attachment"}
                                className="inline-flex items-center gap-2 rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-[11px] font-bold hover:underline"
                              >
                                <FileText size={14} />
                                <span>{m.attachmentName || "Download attachment"}</span>
                                <Download size={12} />
                              </a>
                            )}
                          </div>
                        )}

                        <div className="whitespace-pre-wrap break-words">{m.body}</div>

                        <div className="mt-1 flex items-center justify-end gap-1.5 font-mono text-[9px] opacity-75">
                          {m.pinnedAt && <Pin size={10} className="text-primary" />}
                          <span>
                            {new Date(m.createdAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                          {mine && (
                            <span title={m.deliveryStatus || "sent"}>
                              {m.deliveryStatus === "read" ? (
                                <CheckCheck size={13} className="text-sky-500 dark:text-[#53bdeb]" />
                              ) : m.deliveryStatus === "delivered" ? (
                                <CheckCheck size={13} />
                              ) : (
                                <Check size={13} />
                              )}
                            </span>
                          )}
                        </div>

                        <div className="absolute -top-3 right-2 hidden gap-1 rounded-full border border-border bg-card p-1 shadow-md group-hover:flex">
                          <button
                            type="button"
                            onClick={() => setQuotedMessage(m)}
                            className="p-1 text-muted-foreground hover:text-foreground"
                            title="Reply"
                          >
                            <MessageSquare size={11} />
                          </button>
                          <button
                            type="button"
                            onClick={() => reactionMutation.mutate({ msgId: m.id, emoji: "👍" })}
                            className="p-1 hover:scale-125"
                            title="Thumbs Up"
                          >
                            👍
                          </button>
                          <button
                            type="button"
                            onClick={() => reactionMutation.mutate({ msgId: m.id, emoji: "🚨" })}
                            className="p-1 hover:scale-125"
                            title="Alert"
                          >
                            🚨
                          </button>
                          <button
                            type="button"
                            onClick={() => pinMutation.mutate(m.id)}
                            className="p-1 text-muted-foreground hover:text-foreground"
                            title="Pin message"
                          >
                            <Pin size={11} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Bottom Composer */}
            <div className={`relative border-t p-3 ${headerBg}`}>
              {quotedMessage && (
                <div className="mb-2 flex items-center justify-between rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs text-primary">
                  <span className="truncate">Replying to: {quotedMessage.body}</span>
                  <button
                    type="button"
                    onClick={() => setQuotedMessage(null)}
                    className="p-1 text-primary hover:opacity-70"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              {showAttachMenu && (
                <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-2 text-xs shadow-sm">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground hover:brightness-110"
                  >
                    <FileText size={13} /> Upload Image or Document
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInputText("/ticket ");
                      setShowAttachMenu(false);
                    }}
                    className="rounded-lg border border-border px-2.5 py-1.5 font-bold hover:bg-muted"
                  >
                    Link Ticket (#DTT)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInputText("/dto ");
                      setShowAttachMenu(false);
                    }}
                    className="rounded-lg border border-border px-2.5 py-1.5 font-bold hover:bg-muted"
                  >
                    Link Traffic DTO
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAttachMenu(false)}
                    className="ml-auto text-muted-foreground hover:text-foreground"
                    aria-label="Close attachment menu"
                  >
                    <X size={14} />
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="sr-only"
                    onChange={(e) => {
                      handleFileAttach(e.target.files?.[0]);
                      e.currentTarget.value = "";
                    }}
                  />
                </div>
              )}

              {inputText.startsWith("/") && (
                <div className="mb-2 flex flex-wrap gap-1.5 rounded-xl border border-border bg-background p-2 text-xs">
                  <span className="px-1 text-[10px] font-bold uppercase text-muted-foreground">Slash Commands:</span>
                  {[
                    ["/search [query]", "Web-grounded lookup"],
                    ["/ticket [ref]", "Reference Ticket"],
                    ["/alarm [name]", "Flag Critical Alarm"],
                    ["/dto [ref]", "Link Traffic Margin"],
                  ].map(([cmd, hint]) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => setInputText(`${cmd.split(" ")[0]} `)}
                      className="rounded-lg bg-muted px-2 py-1 font-mono text-[10px] font-bold text-foreground hover:bg-primary hover:text-primary-foreground"
                    >
                      {cmd} <span className="opacity-70 font-normal">({hint})</span>
                    </button>
                  ))}
                </div>
              )}

              {imagePreviewUrl && (
                <div className="mb-2 flex items-center gap-3 rounded-2xl border border-primary/40 bg-card p-2.5 shadow-md">
                  <img src={imagePreviewUrl} alt="Preview" className="h-14 w-14 rounded-xl object-cover border border-border shadow-sm shrink-0" />
                  <div className="min-w-0 flex-1 text-xs">
                    <p className="font-bold truncate text-foreground">{selectedImageFile?.name}</p>
                    <p className="text-[10px] text-muted-foreground font-mono">
                      {Math.round((selectedImageFile?.size || 0) / 1024)} KB · Click Send to transmit picture with your note
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setSelectedImageFile(null); setImagePreviewUrl(null); }}
                    className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="Remove picture"
                  >
                    <X size={15} />
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowAttachMenu((v) => !v)}
                  className={`rounded-xl p-2.5 transition ${
                    showAttachMenu
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                  title="Attach file or link record"
                >
                  <Paperclip size={17} />
                </button>

                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="rounded-xl p-2.5 text-muted-foreground hover:bg-muted hover:text-foreground transition"
                  title="Upload picture or photo"
                >
                  <ImageIcon size={17} />
                </button>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    handleImageSelect(e.target.files?.[0]);
                    e.currentTarget.value = "";
                  }}
                />

                <div className="relative flex-1">
                  <input
                    type="text"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => {
                      if (enterToSend && e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendMessage();
                      }
                    }}
                    placeholder={
                      isRecording
                        ? "Recording audio... click mic to stop"
                        : imagePreviewUrl
                          ? "Add a caption or note for this image…"
                          : "Type an operational message, or / for slash commands…"
                    }
                    disabled={isRecording}
                    className="w-full rounded-2xl border border-input bg-background px-4 py-2.5 text-xs font-medium text-foreground outline-none focus:border-primary"
                  />
                </div>

                <button
                  type="button"
                  onClick={isRecording ? stopRecording : () => void startRecording()}
                  disabled={isTranscribing}
                  className={`rounded-2xl p-2.5 transition ${
                    isRecording
                      ? "bg-rose-600 text-white animate-pulse"
                      : isTranscribing
                        ? "bg-muted text-muted-foreground"
                        : "bg-muted text-muted-foreground hover:bg-primary/20 hover:text-primary"
                  }`}
                  title={
                    isRecording
                      ? `Recording: ${recordingSeconds}s (Click to stop & transcribe)`
                      : "Record Voice Note"
                  }
                >
                  {isTranscribing ? (
                    <Loader2 size={17} className="animate-spin" />
                  ) : isRecording ? (
                    <MicOff size={17} />
                  ) : (
                    <Mic size={17} />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void handleSendMessage()}
                  disabled={(!inputText.trim() && !imagePreviewUrl) || sendMutation.isPending}
                  className="rounded-2xl bg-primary p-2.5 font-bold text-primary-foreground transition hover:brightness-110 disabled:opacity-40"
                  title="Send Message"
                >
                  <Send size={16} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
              <Users size={24} />
            </div>
            <p className="text-sm font-extrabold text-foreground">Start a conversation</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              Select a channel on the left or click any signed-in teammate under Team Contacts to open a direct chat.
            </p>
            <button
              type="button"
              onClick={() => setCategory("contacts")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground shadow-sm"
            >
              <UserPlus size={14} /> Browse Team Contacts ({teamContacts.length})
            </button>
          </div>
        )}
      </main>

      {/* SLIDE-OVER RIGHT DRAWER */}
      {showRightDrawer && activeConv && (
        <aside className={`w-[300px] shrink-0 border-l p-5 space-y-5 overflow-y-auto ${headerBg}`}>
          <div className="flex items-center justify-between border-b border-border/70 pb-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
              Room & Team Info
            </h3>
            <button
              type="button"
              onClick={() => setShowRightDrawer(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X size={15} />
            </button>
          </div>

          <div>
            <p className="text-sm font-extrabold">{displayName(activeConv.name)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {activeConv.description || "Operational collaboration channel."}
            </p>
          </div>

          <div className="space-y-2 border-t border-border/70 pt-3">
            <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
              Team Contacts ({teamContacts.length})
            </span>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {teamContacts.slice(0, 12).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void handleOpenContact(p)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg p-1.5 text-left text-xs hover:bg-muted/70"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <UserAvatar name={p.name} imageUrl={p.imageUrl || p.avatarUrl || undefined} size={24} />
                    <span className="truncate font-semibold">{displayName(p.name)}</span>
                  </span>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      p.online ? "bg-emerald-500" : "bg-muted-foreground/40"
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 border-t border-border/70 pt-3">
            <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
              Quick Actions
            </span>
            <button
              type="button"
              onClick={() => {
                const transcript = visibleMessages
                  .map((m) => `[${m.createdAt}] ${m.senderName}: ${m.body}`)
                  .join("\n");
                void navigator.clipboard?.writeText(transcript);
                setChatNotice({ kind: "ok", text: "Transcript copied to clipboard." });
              }}
              className="flex w-full items-center gap-2 rounded-xl border border-border bg-background/60 p-2.5 text-xs font-bold hover:bg-muted"
            >
              <Copy size={13} /> Copy Transcript
            </button>
          </div>
        </aside>
      )}

      {/* PROFILE DRAWER */}
      {showProfileDrawer && profilePeer && (
        <aside className={`absolute left-0 top-0 bottom-0 z-20 w-[320px] max-w-full border-r p-6 space-y-6 shadow-2xl ${headerBg}`}>
          <div className="flex items-center justify-between border-b border-border/70 pb-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
              Member Profile
            </h3>
            <button
              type="button"
              onClick={() => setShowProfileDrawer(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X size={15} />
            </button>
          </div>

          <div className="flex flex-col items-center text-center">
            <UserAvatar
              name={displayName(profilePeer.name)}
              imageUrl={profilePeer.imageUrl || profilePeer.avatarUrl || undefined}
              size={80}
            />
            <h4 className="mt-3 text-base font-extrabold">{displayName(profilePeer.name)}</h4>
            <span className="mt-1 inline-block rounded-full bg-primary/15 px-3 py-0.5 text-xs font-black text-primary">
              {profilePeer.designation || roleLabel(profilePeer.role as any)}
            </span>
          </div>

          <div className="space-y-3 rounded-2xl border border-border bg-background/70 p-4 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Email</span>
              <span className="truncate font-mono font-bold text-foreground">{profilePeer.email || "—"}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Status</span>
              <span className={`font-bold ${profilePeer.online ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>
                {profilePeer.online ? "Online" : "Offline"}
              </span>
            </div>
            {profilePeer.statusText && (
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Note</span>
                <span className="font-semibold text-foreground">{profilePeer.statusText}</span>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* CHAT SETTINGS MODAL */}
      {showChatSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => setShowChatSettings(false)}>
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-border/70 pb-3">
              <div className="flex items-center gap-2">
                <Settings size={18} className="text-primary" />
                <h3 className="text-base font-extrabold text-foreground">Chat Settings &amp; Preferences</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowChatSettings(false)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-foreground">Chat Interface Skin</label>
                <p className="text-[11px] text-muted-foreground mb-2">Select your preferred enterprise chat layout styling.</p>
                <div className="grid grid-cols-2 gap-2">
                  {(["whatsapp", "slack", "teams", "telegram"] as const).map((style) => (
                    <button
                      key={style}
                      type="button"
                      onClick={() => handleStyleChange(style)}
                      className={`rounded-xl border p-2.5 text-left capitalize font-extrabold transition ${
                        chatStyle === style
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-background text-foreground hover:bg-muted"
                      }`}
                    >
                      {style}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border p-3 bg-background">
                <div>
                  <p className="font-bold text-foreground flex items-center gap-1.5">
                    {soundEnabled ? <Volume2 size={14} className="text-emerald-500" /> : <VolumeX size={14} className="text-muted-foreground" />}
                    Message Notification Audio Chime
                  </p>
                  <p className="text-[11px] text-muted-foreground">Play a soft synthesized chime when sending or receiving messages.</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => playChatChime()}
                    className="px-2 py-1 rounded bg-muted text-[10px] font-bold hover:bg-primary/20 text-foreground"
                  >
                    Test
                  </button>
                  <input
                    type="checkbox"
                    checked={soundEnabled}
                    onChange={(e) => {
                      setSoundEnabled(e.target.checked);
                      try { localStorage.setItem("ops-chat-sound", e.target.checked ? "1" : "0"); } catch {}
                    }}
                    className="h-4 w-4 rounded border-border text-primary"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border p-3 bg-background">
                <div>
                  <p className="font-bold text-foreground">Send Message on Enter</p>
                  <p className="text-[11px] text-muted-foreground">Press Enter to send directly, Shift+Enter for a new line.</p>
                </div>
                <input
                  type="checkbox"
                  checked={enterToSend}
                  onChange={(e) => {
                    setEnterToSend(e.target.checked);
                    try { localStorage.setItem("ops-chat-enter-send", e.target.checked ? "1" : "0"); } catch {}
                  }}
                  className="h-4 w-4 rounded border-border text-primary"
                />
              </div>

              <div className="rounded-xl border border-border p-3 bg-background flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <UserAvatar
                    name={displayName(me?.name)}
                    imageUrl={(meState as any)?.avatarUrl ?? undefined}
                    size={40}
                  />
                  <div>
                    <p className="font-bold text-foreground">{displayName(me?.name)}</p>
                    <p className="text-[10px] text-primary font-mono">{roleLabel((meState?.role || me?.role) as any)}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowChatSettings(false);
                    setProfilePeer({ ...(meState || me), imageUrl: (meState as any)?.avatarUrl });
                    setShowProfileDrawer(true);
                  }}
                  className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-bold hover:bg-muted text-foreground"
                >
                  View Profile
                </button>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowChatSettings(false)}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:brightness-110"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <NewGroupModal
        open={showNewGroup}
        onOpenChange={setShowNewGroup}
        onCreated={(id) => {
          setSelectedConvId(id);
          setMobileShowThread(true);
          void qc.invalidateQueries({ queryKey: ["comm-conversations"] });
        }}
      />
    </div>
  );
}
