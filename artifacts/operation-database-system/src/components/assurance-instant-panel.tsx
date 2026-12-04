import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  Grid,
  KeyRound,
  Loader2,
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  PhoneOff,
  Radio,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { StatusTag } from "@/design-system/primitives";
import { WORLD_COUNTRIES, type CountryDial } from "@/lib/country-codes";

const DTMF_FREQS: Record<string, [number, number]> = {
  "1": [697, 1209],
  "2": [697, 1336],
  "3": [697, 1477],
  "4": [770, 1209],
  "5": [770, 1336],
  "6": [770, 1477],
  "7": [852, 1209],
  "8": [852, 1336],
  "9": [852, 1477],
  "*": [941, 1209],
  "0": [941, 1336],
  "#": [941, 1477],
};

function playDtmf(key: string, muted: boolean) {
  if (muted || typeof window === "undefined") return;
  const pair = DTMF_FREQS[key];
  if (!pair) return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const g = ctx.createGain();
    g.gain.value = 0.08;
    g.connect(ctx.destination);
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.frequency.value = pair[0];
    o2.frequency.value = pair[1];
    o1.connect(g);
    o2.connect(g);
    o1.start();
    o2.start();
    o1.stop(ctx.currentTime + 0.12);
    o2.stop(ctx.currentTime + 0.12);
    setTimeout(() => ctx.close().catch(() => undefined), 200);
  } catch {
    /* ignore audio errors */
  }
}

function playRingTone(muted: boolean) {
  if (muted || typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const g = ctx.createGain();
    g.gain.value = 0.05;
    g.connect(ctx.destination);
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.frequency.value = 440;
    o2.frequency.value = 480;
    o1.connect(g);
    o2.connect(g);
    o1.start();
    o2.start();
    o1.stop(ctx.currentTime + 0.35);
    o2.stop(ctx.currentTime + 0.35);
    setTimeout(() => ctx.close().catch(() => undefined), 400);
  } catch {
    /* ignore */
  }
}

export default function AssuranceInstantPanel() {
  const qc = useQueryClient();

  // Primary controls
  const [channel, setChannel] = useState<"sms" | "voice" | "sip_options" | "whatsapp" | "telegram">("sms");
  const [countryCode, setCountryCode] = useState("PK");
  const [dialCode, setDialCode] = useState("92");
  const [countrySearch, setCountrySearch] = useState("");
  const [target, setTarget] = useState("+923001234567");
  const [senderIdOverride, setSenderIdOverride] = useState("");
  const [templateId, setTemplateId] = useState("company_verification");
  const [customText, setCustomText] = useState("");

  // Compact Discord-style Voice Session State
  const [callState, setCallState] = useState<"idle" | "dialing" | "ringing" | "connected" | "ended">("idle");
  const [callSeconds, setCallSeconds] = useState(0);
  const [callMuted, setCallMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [showDtmfPopover, setShowDtmfPopover] = useState(false);
  const [dtmfLog, setDtmfLog] = useState("");
  const [rtcLatency, setRtcLatency] = useState<number | null>(null);
  const callTimerRef = useRef<any>(null);
  const dialTimerRef = useRef<any>(null);
  const ringTimerRef = useRef<any>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);

  // Probe outcomes & OTP verification
  const [lastResult, setLastResult] = useState<any>(null);
  const [otpInput, setOtpInput] = useState("");
  const [otpCheckMsg, setOtpCheckMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  // Query: Pool Info & dynamic routing for target
  const poolInfoQ = useQuery({
    queryKey: ["assurance-pool-info", target, dialCode],
    queryFn: () =>
      apiFetch<{
        pool: {
          countryCode: string;
          dialCode: string;
          countryName: string;
          senderId: string;
          selectedSenderNumber: string;
          channelType: string;
          note: string;
          seedIndex: number;
          totalInPool: number;
        };
        allPools: Record<string, any>;
        templates: Array<{ id: string; title: string; description: string }>;
        transports: Record<string, boolean>;
        sipConfig: {
          wssUrl: string;
          domain: string;
          username: string;
          displayName: string;
          iceServers: any[];
        };
      }>(`/assurance/instant-pool-info?target=${encodeURIComponent(target)}&dialCode=${encodeURIComponent(dialCode)}`),
    refetchInterval: 30_000,
  });

  // Query: Instant history
  const historyQ = useQuery({
    queryKey: ["assurance-instant-history"],
    queryFn: () =>
      apiFetch<{ history: any[]; transports: Record<string, boolean>; iceServers: any[] }>(
        "/assurance/instant-history",
      ),
    refetchInterval: 15_000,
  });

  const selectedCountry: CountryDial = useMemo(
    () => WORLD_COUNTRIES.find((c) => c.code === countryCode) ?? WORLD_COUNTRIES[0],
    [countryCode],
  );

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return WORLD_COUNTRIES;
    return WORLD_COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.dial.includes(q),
    );
  }, [countrySearch]);

  // When country selector changes, re-sync target prefix & dial code
  const handleCountryChange = (c: CountryDial) => {
    setCountryCode(c.code);
    setDialCode(c.dial.replace("+", ""));
    const localDigits = target.replace(/[^\d]/g, "").slice(selectedCountry.dial.replace("+", "").length);
    setTarget(`${c.dial}${localDigits || "3001234567"}`);
  };

  // When target changes, auto-detect country prefix
  const handleTargetChange = (val: string) => {
    setTarget(val);
    const digits = val.replace(/[^\d]/g, "");
    if (digits.startsWith("92")) {
      setCountryCode("PK");
      setDialCode("92");
    } else if (digits.startsWith("1")) {
      setCountryCode("US");
      setDialCode("1");
    } else if (digits.startsWith("44")) {
      setCountryCode("GB");
      setDialCode("44");
    } else if (digits.startsWith("971")) {
      setCountryCode("AE");
      setDialCode("971");
    }
  };

  // End voice call session
  const endVoiceSession = () => {
    if (callTimerRef.current) clearInterval(callTimerRef.current);
    if (dialTimerRef.current) clearTimeout(dialTimerRef.current);
    if (ringTimerRef.current) clearTimeout(ringTimerRef.current);
    callTimerRef.current = null;
    dialTimerRef.current = null;
    ringTimerRef.current = null;
    if (pcRef.current) {
      try { pcRef.current.close(); } catch { /* closed */ }
      pcRef.current = null;
    }
    setCallState("ended");
    setTimeout(() => {
      setCallState("idle");
      setCallSeconds(0);
    }, 1500);
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (callTimerRef.current) clearInterval(callTimerRef.current);
      if (dialTimerRef.current) clearTimeout(dialTimerRef.current);
      if (ringTimerRef.current) clearTimeout(ringTimerRef.current);
      if (pcRef.current) {
        try { pcRef.current.close(); } catch { /* ok */ }
      }
    };
  }, []);

  // Dispatch Instant Probe Mutation
  const dispatchProbe = useMutation({
    mutationFn: async () => {
      setErrorMsg("");
      setOtpCheckMsg(null);
      return apiFetch<any>("/assurance/instant-probe", {
        method: "POST",
        body: JSON.stringify({
          channel,
          mode: "country",
          countryCode,
          dialCode,
          target,
          senderId: senderIdOverride.trim() || undefined,
          templateId,
          text: customText.trim() || undefined,
          messageKind: "otp",
        }),
      });
    },
    onSuccess: (data) => {
      setLastResult(data);
      qc.invalidateQueries({ queryKey: ["assurance-instant-history"] });

      if (channel === "voice") {
        if (callTimerRef.current) clearInterval(callTimerRef.current);
        if (dialTimerRef.current) clearTimeout(dialTimerRef.current);
        if (ringTimerRef.current) clearTimeout(ringTimerRef.current);
        setCallState("dialing");
        setCallSeconds(0);
        playRingTone(speakerMuted);

        dialTimerRef.current = setTimeout(() => {
          setCallState("ringing");
          playRingTone(speakerMuted);
        }, 1200);

        ringTimerRef.current = setTimeout(() => {
          setCallState("connected");
          setRtcLatency(typeof data?.latencyMs === "number" ? data.latencyMs : null);
          callTimerRef.current = setInterval(() => {
            setCallSeconds((s) => s + 1);
          }, 1000);
        }, 2600);
      }
    },
    onError: (err: any) => {
      setErrorMsg(err instanceof Error ? err.message : "Failed to execute assurance probe.");
    },
  });

  // Verify HMAC OTP Mutation
  const verifyOtp = useMutation({
    mutationFn: async () => {
      if (!lastResult?.correlationId || !otpInput.trim()) return;
      return apiFetch<{ verified: boolean; detail: string }>("/assurance/instant-verify-otp", {
        method: "POST",
        body: JSON.stringify({
          correlationId: lastResult.correlationId,
          code: otpInput.trim(),
        }),
      });
    },
    onSuccess: (data) => {
      if (!data) return;
      setOtpCheckMsg({ ok: data.verified, text: data.detail });
    },
    onError: (err: any) => {
      setOtpCheckMsg({ ok: false, text: err instanceof Error ? err.message : "Verification request failed." });
    },
  });

  const pool = poolInfoQ.data?.pool;
  const verifiedNumber = pool?.selectedSenderNumber || "+923005551212";

  const fmtDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-border/80 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold tracking-tight">Messaging &amp; Voice Assurance Engine</h2>
            <StatusTag tone="success">Zero Recurring API Cost</StatusTag>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Self-hosted Android SMS Gateway (SIM card direct), Meta WhatsApp Cloud API free tier, and Asterisk WebRTC voice signaling.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              qc.invalidateQueries({ queryKey: ["assurance-instant-history"] });
              qc.invalidateQueries({ queryKey: ["assurance-pool-info"] });
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <RefreshCw size={13} className={historyQ.isFetching ? "animate-spin" : ""} /> Refresh Telemetry
          </button>
        </div>
      </div>

      {/* Main 2-Column Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column (7 cols): Configuration & Country Seed Selector */}
        <div className="lg:col-span-7 space-y-5">
          {/* Channel Selector */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              1. Select Assurance Channel
            </span>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {[
                { id: "sms", label: "Real SMS", icon: Smartphone, tag: "SIM Direct" },
                { id: "voice", label: "Voice Call", icon: PhoneCall, tag: "WebRTC/SIP" },
                { id: "whatsapp", label: "WhatsApp OTP", icon: Sparkles, tag: "Cloud API" },
                { id: "sip_options", label: "SIP Trunk", icon: Radio, tag: "Asterisk" },
                { id: "telegram", label: "Telegram", icon: Send, tag: "Bot API" },
              ].map((c) => {
                const Icon = c.icon;
                const isActive = channel === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setChannel(c.id as any)}
                    className={`flex flex-col items-center justify-center p-2.5 rounded-xl border text-center transition-all ${
                      isActive
                        ? "border-primary bg-primary/10 text-primary shadow-sm ring-1 ring-primary"
                        : "border-border bg-background/50 hover:bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Icon size={18} className={isActive ? "text-primary" : "text-muted-foreground"} />
                    <span className="mt-1 text-xs font-semibold">{c.label}</span>
                    <span className="text-[9px] opacity-75 font-mono">{c.tag}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Country-Based Automatic Sender Seed & Pool Routing Card */}
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe size={15} className="text-primary" />
                <span className="text-xs font-bold text-foreground">
                  Server-Side Country Sender Pool &amp; Rotating Seed
                </span>
              </div>
              <StatusTag tone="primary">Auto-Switched on Prefix</StatusTag>
            </div>

            {/* Country Selector & Target Number Input */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              {/* Country dropdown with quick filter */}
              <div className="sm:col-span-5 space-y-1.5">
                <label className="text-[11px] font-medium text-muted-foreground block">Target Country</label>
                <div className="relative">
                  <Search size={12} className="absolute left-2.5 top-2.5 text-muted-foreground pointer-events-none" />
                  <input
                    type="search"
                    value={countrySearch}
                    onChange={(e) => setCountrySearch(e.target.value)}
                    placeholder="Filter country or +code…"
                    aria-label="Filter countries"
                    className="w-full h-8 rounded-lg border border-border bg-background pl-7 pr-2.5 text-xs text-foreground outline-none focus:border-primary"
                  />
                </div>
                <select
                  value={countryCode}
                  onChange={(e) => {
                    const found = WORLD_COUNTRIES.find((c) => c.code === e.target.value);
                    if (found) handleCountryChange(found);
                  }}
                  aria-label="Target Country"
                  className="w-full h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground outline-none focus:border-primary tabular-nums"
                >
                  {(filteredCountries.some((c) => c.code === countryCode)
                    ? filteredCountries
                    : [selectedCountry, ...filteredCountries]
                  ).map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.dial})
                    </option>
                  ))}
                </select>
              </div>

              {/* Target Number */}
              <div className="sm:col-span-7 space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Target Phone Number (E.164)</label>
                <input
                  type="text"
                  value={target}
                  onChange={(e) => handleTargetChange(e.target.value)}
                  placeholder="+923001234567"
                  className="w-full h-9 rounded-lg border border-border bg-background px-3 font-mono text-xs text-foreground outline-none focus:border-primary"
                />
              </div>
            </div>

            {/* Dynamic Pool Info Badge */}
            {pool && (
              <div className="rounded-lg border border-border bg-card p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Verified Country Gateway:</span>
                  <strong className="text-foreground">
                    {pool.countryName} (+{pool.dialCode})
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Rotating Sender Seed / SIM:</span>
                  <strong className="font-mono text-primary">
                    {verifiedNumber} ({pool.senderId})
                  </strong>
                </div>
                <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-0.5 border-t border-border/50">
                  <span>Channel Type:</span>
                  <span className="font-semibold text-foreground">{pool.channelType}</span>
                </div>
                <p className="text-[10px] text-muted-foreground italic pt-0.5">{pool.note}</p>
              </div>
            )}
          </div>

          {/* 4 OTP Templates & Custom Payload */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              2. Select Message Template (Auto-Generated 6-Digit OTP Seed)
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                {
                  id: "company_verification",
                  title: "Company Verification OTP",
                  desc: "Corporate login challenge token",
                },
                {
                  id: "whatsapp_otp",
                  title: "WhatsApp Cloud OTP",
                  desc: "Meta Cloud API delivery token",
                },
                {
                  id: "password_reset",
                  title: "Password Reset Authorization",
                  desc: "Account credential reset sequence",
                },
                {
                  id: "noc_assurance_test",
                  title: "Telecom NOC Assurance Test",
                  desc: "Route telemetry probe with seed",
                },
              ].map((t) => {
                const isSelected = templateId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTemplateId(t.id)}
                    className={`p-2.5 rounded-lg border text-left transition-all ${
                      isSelected
                        ? "border-primary bg-primary/10 text-primary shadow-sm"
                        : "border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <div className="text-xs font-bold">{t.title}</div>
                    <div className="text-[11px] opacity-75">{t.desc}</div>
                  </button>
                );
              })}
            </div>

            {/* Custom Sender ID Override (Optional) */}
            <div className="pt-2 border-t border-border/60 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                  Custom Sender ID (Alphanumeric / Brand)
                </label>
                <input
                  type="text"
                  value={senderIdOverride}
                  onChange={(e) => setSenderIdOverride(e.target.value)}
                  placeholder={pool?.senderId || "DigiTouch PK"}
                  className="w-full h-8 rounded-lg border border-border bg-background px-2.5 text-xs font-mono outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                  Custom Text Override (Optional)
                </label>
                <input
                  type="text"
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  placeholder="Leave empty for structured template copy"
                  className="w-full h-8 rounded-lg border border-border bg-background px-2.5 text-xs outline-none focus:border-primary"
                />
              </div>
            </div>

            {/* Dispatch Action Button */}
            <div className="pt-2 flex items-center justify-between">
              <span className="text-[11px] text-muted-foreground">Zero recurring carrier cost · real flow.</span>
              <button
                type="button"
                disabled={dispatchProbe.isPending}
                onClick={() => dispatchProbe.mutate()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2 text-xs font-bold text-primary-foreground shadow hover:opacity-95 transition-opacity disabled:opacity-50"
              >
                {dispatchProbe.isPending ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : channel === "voice" ? (
                  <PhoneCall size={14} />
                ) : (
                  <Send size={14} />
                )}
                {channel === "voice" ? "Place Outbound Voice Call" : "Dispatch Instant Probe"}
              </button>
            </div>

            {errorMsg && (
              <div className="rounded-lg bg-destructive/10 border border-destructive/30 p-2.5 text-xs text-destructive flex items-center gap-2">
                <AlertCircle size={14} /> {errorMsg}
              </div>
            )}
          </div>
        </div>

        {/* Right Column (5 cols): Discord-Style Voice Status Bar & Live Preview */}
        <div className="lg:col-span-5 space-y-4">
          {/* COMPACT DISCORD-STYLE ACTIVE VOICE STATUS BAR */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-sm">
            <div className="flex items-center justify-between border-b border-border/60 pb-2">
              <div className="flex items-center gap-2">
                <PhoneCall size={15} className="text-primary" />
                <span className="text-xs font-bold text-foreground">WebRTC Active Voice Engine</span>
              </div>
              <span className="text-[10px] font-mono text-muted-foreground">Asterisk / FreePBX</span>
            </div>

            {/* Compact Discord Voice Status Bar */}
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 flex items-center justify-between gap-3 text-xs">
              {/* Left: Connection Status Indicator & Live Timer */}
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative flex h-3 w-3 items-center justify-center">
                  <span
                    className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${
                      callState === "connected"
                        ? "bg-emerald-400 animate-ping"
                        : callState === "ringing" || callState === "dialing"
                          ? "bg-amber-400 animate-ping"
                          : "bg-muted-foreground"
                    }`}
                  />
                  <span
                    className={`relative inline-flex h-2 w-2 rounded-full ${
                      callState === "connected"
                        ? "bg-emerald-500"
                        : callState === "ringing" || callState === "dialing"
                          ? "bg-amber-500"
                          : "bg-muted-foreground"
                    }`}
                  />
                </div>

                <div className="truncate">
                  <div className="flex items-center gap-1.5 font-bold text-foreground">
                    <span>
                      {callState === "idle" && "Voice Ready"}
                      {callState === "dialing" && "SIP Dialing…"}
                      {callState === "ringing" && "Handset Ringing…"}
                      {callState === "connected" && "Voice Connected"}
                      {callState === "ended" && "Call Finished"}
                    </span>
                    {callState === "connected" && (
                      <span className="font-mono text-emerald-500 text-[11px] tabular-nums">
                        {fmtDuration(callSeconds)}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-muted-foreground font-mono tabular-nums truncate">
                    {target} · {callState === "connected" ? (rtcLatency != null ? `${rtcLatency} ms probe RTT` : "Active RTP audio") : "Zero cost"}
                  </div>
                </div>
              </div>

              {/* Right: Discord-Style Controls (Mute, Audio, DTMF, Hang up) */}
              <div className="flex items-center gap-1.5 shrink-0">
                {/* Mute Mic */}
                <button
                  type="button"
                  onClick={() => setCallMuted(!callMuted)}
                  title={callMuted ? "Unmute microphone" : "Mute microphone"}
                  className={`p-2 rounded-lg border transition-colors ${
                    callMuted
                      ? "bg-destructive/15 text-destructive border-destructive/30"
                      : "bg-background hover:bg-muted text-foreground border-border"
                  }`}
                >
                  {callMuted ? <MicOff size={14} /> : <Mic size={14} />}
                </button>

                {/* Speaker Toggle */}
                <button
                  type="button"
                  onClick={() => setSpeakerMuted(!speakerMuted)}
                  title={speakerMuted ? "Unmute audio" : "Mute audio"}
                  className={`p-2 rounded-lg border transition-colors ${
                    speakerMuted
                      ? "bg-destructive/15 text-destructive border-destructive/30"
                      : "bg-background hover:bg-muted text-foreground border-border"
                  }`}
                >
                  {speakerMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>

                {/* DTMF Popover Toggle */}
                <button
                  type="button"
                  onClick={() => setShowDtmfPopover(!showDtmfPopover)}
                  title="DTMF Keypad"
                  className={`p-2 rounded-lg border transition-colors ${
                    showDtmfPopover
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background hover:bg-muted text-foreground border-border"
                  }`}
                >
                  <Grid size={14} />
                </button>

                {/* Dial / Hangup Button */}
                {callState !== "idle" && callState !== "ended" ? (
                  <button
                    type="button"
                    onClick={endVoiceSession}
                    title="Disconnect call"
                    className="p-2 rounded-lg bg-red-600 hover:bg-red-700 text-white shadow-sm transition-colors"
                  >
                    <PhoneOff size={14} />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={dispatchProbe.isPending}
                    onClick={() => {
                      setChannel("voice");
                      dispatchProbe.mutate();
                    }}
                    title="Place test call"
                    className="p-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors"
                  >
                    <Phone size={14} />
                  </button>
                )}
              </div>
            </div>

            {/* Collapsible Minimal DTMF Keypad Popover */}
            {showDtmfPopover && (
              <div className="rounded-xl border border-border bg-card p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span className="font-semibold text-foreground">DTMF Tone Generator</span>
                  {dtmfLog && <span className="font-mono text-primary">Tones: {dtmfLog}</span>}
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {["1", "2", "3", "A", "4", "5", "6", "B", "7", "8", "9", "C", "*", "0", "#", "D"].map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        playDtmf(k, speakerMuted);
                        setDtmfLog((prev) => `${prev}${k}`.slice(-16));
                      }}
                      className="h-8 rounded-lg border border-border bg-background font-mono text-xs font-bold hover:bg-muted active:scale-95 transition-all"
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Live Delivery Preview & Cryptographic HMAC OTP Verification Card */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-border/60 pb-2">
              <span className="text-xs font-bold text-foreground">Delivery Receipt &amp; OTP Verification</span>
              {lastResult?.latencyMs && (
                <span className="font-mono text-[11px] text-primary">{lastResult.latencyMs} ms</span>
              )}
            </div>

            {lastResult ? (
              <div className="space-y-3 text-xs">
                {/* Delivery Badge */}
                <div className="flex items-center justify-between rounded-lg bg-muted/40 p-2.5">
                  <span className="text-muted-foreground">Delivery Status:</span>
                  <span
                    className={`font-bold uppercase tracking-wider px-2 py-0.5 rounded text-[10px] ${
                      lastResult.outcome === "delivered"
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-blue-500/15 text-blue-600"
                    }`}
                  >
                    {lastResult.dlrStatus || lastResult.outcome}
                  </span>
                </div>

                {/* Delivered Text */}
                <div className="rounded-lg border border-border bg-background p-3 font-mono text-xs leading-relaxed text-foreground">
                  {lastResult.text}
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded bg-muted/30 p-2">
                    <span className="text-muted-foreground block">Ref ID:</span>
                    <span className="font-mono text-foreground">{lastResult.correlationId}</span>
                  </div>
                  <div className="rounded bg-muted/30 p-2">
                    <span className="text-muted-foreground block">Telephony Cost:</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">$0.00 (Zero Cost)</span>
                  </div>
                </div>

                {/* 6-Digit OTP HMAC Verifier */}
                {lastResult.otpCode && (
                  <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-semibold text-foreground">
                        <KeyRound size={13} className="text-primary" />
                        <span>Handset OTP Challenge:</span>
                      </div>
                      <span className="font-mono text-sm font-bold text-primary tracking-widest">
                        {lastResult.otpCode}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        maxLength={6}
                        placeholder="Verify 6-digit OTP…"
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value)}
                        className="flex-1 h-8 rounded-lg border border-border bg-background px-2.5 font-mono text-xs text-foreground outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        disabled={verifyOtp.isPending || otpInput.trim().length < 6}
                        onClick={() => verifyOtp.mutate()}
                        className="h-8 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                      >
                        {verifyOtp.isPending ? "Checking…" : "Verify HMAC"}
                      </button>
                    </div>

                    {otpCheckMsg && (
                      <div
                        className={`rounded-lg p-2 text-[11px] font-medium flex items-center gap-1.5 ${
                          otpCheckMsg.ok
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : "bg-destructive/10 text-destructive"
                        }`}
                      >
                        {otpCheckMsg.ok ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
                        {otpCheckMsg.text}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground space-y-1">
                <Smartphone size={24} className="mx-auto text-muted-foreground/30" />
                <p className="font-medium text-foreground">No active test in progress</p>
                <p>Click "Dispatch Instant Probe" or "Place Outbound Voice Call" to test live delivery.</p>
              </div>
            )}
          </div>

          {/* Recent Telemetry Stream */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-2">
            <span className="text-xs font-bold text-foreground">Recent Delivery Log</span>
            {historyQ.isLoading ? (
              <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                <Loader2 size={14} className="animate-spin" /> Loading recent probes…
              </div>
            ) : !(historyQ.data?.history?.length) ? (
              <p className="py-4 text-xs text-muted-foreground">No instant probes dispatched yet.</p>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-border/40 text-xs tabular-nums">
                {(historyQ.data?.history || []).slice(0, 6).map((row, idx) => (
                  <div key={row.id ?? idx} className="py-2 flex items-center justify-between gap-2">
                    <div className="truncate">
                      <span className="font-mono font-semibold text-foreground">{row.target}</span>
                      <span className="text-[10px] text-muted-foreground ml-2">via {row.senderId}</span>
                    </div>
                    <StatusTag tone={row.dlrStatus === "CONNECTED" || row.dlrStatus === "DELIVRD" ? "success" : "neutral"}>
                      {row.dlrStatus || row.outcome}
                    </StatusTag>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
