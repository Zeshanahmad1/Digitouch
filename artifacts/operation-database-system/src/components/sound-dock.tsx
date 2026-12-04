// @ts-nocheck -- UI only; the sound logic is typed in src/lib (see the note at the top of src/App.tsx)
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Bell, Music, Pause, Play, SkipForward, Trash2, Upload, Volume2, VolumeX, X } from "lucide-react";
import { MOODS } from "@/lib/music-theory";
import { SOUNDS, SOUND_IDS, playSound } from "@/lib/alert-sounds";
import { getPrefs, setPrefs, subscribePrefs } from "@/lib/sound-prefs";
import { addTracks, getMusicState, musicToggle, nextTrack, pickLibraryTrack, removeTrack, setMood, setSource, subscribeMusic, wireMusic } from "@/lib/music-engine";
import { notificationSoundsOn } from "@/lib/notification-sound";

const GROUPS = ["Alarms", "Tickets", "Team"];
const FOLDER_ICON = { "vita-mahjong": "🎸", "pressure-relief": "🫧", serotonin: "🌿" };
const seg = (on) => `flex-1 rounded-lg px-2 py-1.5 text-xs font-bold transition-colors ${on ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted"}`;
const chip = (on) => `inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold transition-colors ${on ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-primary/60"}`;

function VolumeRow({ label, value, onChange, icon }) {
  const pct = Math.round(value * 100);
  const step = (d) => onChange(Math.max(0, Math.min(1, Math.round((value + d) * 10) / 10)));
  return (
    <div className="flex items-center gap-2">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground" aria-hidden="true">{icon}</span>
      <button type="button" className="tk-icon-btn" aria-label={`${label} down`} onClick={() => step(-0.1)}>−</button>
      <input type="range" min="0" max="100" step="1" value={pct} aria-label={label} className="min-w-0 flex-1 accent-[hsl(var(--primary))]" onChange={(e) => onChange(Number(e.target.value) / 100)} />
      <button type="button" className="tk-icon-btn" aria-label={`${label} up`} onClick={() => step(0.1)}>+</button>
      <span className="w-9 text-right text-[11px] font-bold tabular-nums">{pct}%</span>
    </div>
  );
}

function Equalizer({ on }) {
  return (
    <span className="inline-flex h-4 items-end gap-[2px]" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={`w-[3px] rounded-sm bg-primary ${on ? "animate-pulse" : ""}`} style={{ height: on ? `${40 + ((i * 37) % 60)}%` : "25%", animationDelay: `${i * 140}ms` }} />
      ))}
    </span>
  );
}

/** Bottom-right player: music play / pause, source, library folders, your own tracks, volume, and the alert sounds. */
export function SoundDock() {
  const prefs = useSyncExternalStore(subscribePrefs, getPrefs, getPrefs);
  const music = useSyncExternalStore(subscribeMusic, getMusicState, getMusicState);
  const [open, setOpen] = useState(false);
  const file = useRef(null);
  useEffect(() => { wireMusic(); }, []);
  const mine = prefs.source === "mine";
  const lib = prefs.source === "library";
  const libraryList = Array.isArray(music.library) ? music.library : [];
  const tracksList = Array.isArray(music.tracks) ? music.tracks : [];
  const folder = libraryList.find((f) => f.id === prefs.libraryFolder) ?? libraryList[0];
  const moodDef = MOODS[prefs.mood] ?? MOODS.focus;
  const alertsOff = !notificationSoundsOn();
  const canNext = lib ? (folder?.tracks?.length ?? 0) > 1 : mine ? tracksList.length > 1 : false;

  return (
    <div className="fixed bottom-[4.75rem] right-3 z-[58] flex flex-col items-end gap-2 print:hidden sm:right-4">
      {open && (
        <div role="dialog" aria-label="Sound studio" className="max-h-[78vh] w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-border bg-card shadow-2xl">
          <div className="flex items-center justify-between border-b border-border bg-primary/10 px-4 py-3">
            <p className="flex items-center gap-2 text-sm font-extrabold"><Music size={16} aria-hidden="true" /> Sound studio</p>
            <button type="button" className="tk-icon-btn" aria-label="Close sound studio" onClick={() => setOpen(false)}><X size={14} /></button>
          </div>

          <div className="space-y-3 p-4">
            {/* Now playing */}
            <section aria-label="Now playing" className="flex items-center gap-3 rounded-xl border border-border bg-muted/40 p-3">
              <button type="button" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-md transition-transform active:scale-95" aria-label={music.playing ? "Pause music" : "Play music"} aria-pressed={music.playing} onClick={musicToggle}>
                {music.playing ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground"><Equalizer on={music.playing} />{music.playing ? "Now playing" : "Stopped"}</p>
                <p className="truncate text-sm font-extrabold">{music.nowPlaying || "Press play to start"}</p>
              </div>
              {canNext && <button type="button" className="tk-icon-btn" aria-label="Next track" onClick={() => void nextTrack()}><SkipForward size={14} /></button>}
            </section>

            {/* Source */}
            <div className="flex gap-1 rounded-xl bg-muted/60 p-1" role="group" aria-label="Music source">
              <button type="button" className={seg(!mine && !lib)} aria-pressed={!mine && !lib} onClick={() => setSource("built-in")}>Melody</button>
              <button type="button" className={seg(lib)} aria-pressed={lib} onClick={() => setSource("library")}>Library</button>
              <button type="button" className={seg(mine)} aria-pressed={mine} onClick={() => setSource("mine")}>My music</button>
            </div>

            {!mine && !lib && (
              <div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Mood">
                  {Object.entries(MOODS).map(([key, m]) => (
                    <button key={key} type="button" title={m.hint} className={chip(prefs.mood === key)} aria-pressed={prefs.mood === key} onClick={() => setMood(key)}>{m.label}</button>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] text-muted-foreground">{moodDef.hint} · {moodDef.bpm} BPM</p>
              </div>
            )}

            {lib && (
              <div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Music folder">
                  {libraryList.map((f) => (
                    <button key={f.id} type="button" title={f.hint} className={chip(folder?.id === f.id)} aria-pressed={folder?.id === f.id} onClick={() => { if (f.tracks?.[0]?.src) pickLibraryTrack(f.id, f.tracks[0].src); }}>
                      <span aria-hidden="true">{FOLDER_ICON[f.id] ?? "🎵"}</span> {f.label}
                    </button>
                  ))}
                </div>
                {folder && <p className="mt-1.5 text-[11px] text-muted-foreground">{folder.hint}</p>}
                <ul className="mt-2 space-y-1">
                  {(folder?.tracks ?? []).map((t) => {
                    const on = prefs.libraryTrack === t.src;
                    return (
                      <li key={t.src}>
                        <button type="button" aria-pressed={on} onClick={() => pickLibraryTrack(folder.id, t.src)} className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-bold transition-colors ${on ? "border-primary bg-primary/10" : "border-transparent hover:bg-muted"}`}>
                          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground" aria-hidden="true">{on && music.playing ? <Equalizer on /> : <Play size={11} />}</span>
                          <span className="min-w-0 flex-1 truncate">{t.title}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {!libraryList.length && <p className="mt-2 text-[11px] text-destructive">No library music is built into this app. Rebuild it so the music files are included.</p>}
              </div>
            )}

            {mine && (
              <div>
                <input ref={file} type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac" multiple hidden onChange={(e) => { if (e.target.files?.length) void addTracks(e.target.files); e.target.value = ""; }} />
                <button type="button" className="tk-btn tk-btn-primary w-full justify-center" onClick={() => file.current?.click()}><Upload size={14} /> Add music from this device</button>
                <p className="mt-1.5 text-[11px] text-muted-foreground">Files stay in this browser only (up to 12 tracks, 30 MB each). Use music you have the right to play.</p>
                <ul className="mt-2 space-y-1">
                  {tracksList.map((t) => (
                    <li key={t.id} className="flex items-center gap-1">
                      <button type="button" aria-pressed={prefs.trackId === t.id} className={`min-w-0 flex-1 truncate rounded-lg border px-3 py-2 text-left text-xs font-bold ${prefs.trackId === t.id ? "border-primary bg-primary/10" : "border-transparent hover:bg-muted"}`} onClick={() => { setPrefs({ trackId: t.id }); if (music.playing) void nextTrack().then(() => undefined); }}>
                        {prefs.trackId === t.id ? "▶ " : ""}{t.name}
                      </button>
                      <button type="button" className="tk-icon-btn" aria-label={`Remove ${t.name}`} onClick={() => void removeTrack(t.id)}><Trash2 size={12} /></button>
                    </li>
                  ))}
                </ul>
                {!tracksList.length && <p className="mt-2 text-[11px] text-muted-foreground">No tracks yet.</p>}
              </div>
            )}

            {music.error && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] font-bold text-destructive">{music.error}</p>}

            <VolumeRow label="Music volume" value={prefs.musicVolume} icon={prefs.musicVolume === 0 ? <VolumeX size={14} /> : <Music size={14} />} onChange={(v) => setPrefs({ musicVolume: v })} />

            {/* Alert sounds */}
            <details className="rounded-xl border border-border">
              <summary className="cursor-pointer select-none px-3 py-2 text-xs font-extrabold">Alert sounds</summary>
              <div className="space-y-2 border-t border-border px-3 py-3">
                {alertsOff && <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] font-bold text-destructive">Notification sounds are switched off in Settings, so nothing below will play.</p>}
                <VolumeRow label="Alert volume" value={prefs.alertVolume} icon={prefs.alertVolume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />} onChange={(v) => setPrefs({ alertVolume: v })} />
                <p className="text-[11px] text-muted-foreground">The music lowers itself while an alert plays.</p>
                {GROUPS.map((g) => (
                  <div key={g}>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{g}</p>
                    {SOUND_IDS.filter((id) => SOUNDS[id]?.group === g).map((id) => (
                      <div key={id} className="flex items-center gap-2 py-1 text-[11px]">
                        <label className="flex min-w-0 flex-1 items-center gap-2">
                          <input type="checkbox" className="accent-[hsl(var(--primary))]" checked={!prefs.muted?.[id]} onChange={(e) => setPrefs({ muted: { ...(prefs.muted ?? {}), [id]: !e.target.checked } })} />
                          <span className="truncate"><b>{SOUNDS[id]?.label ?? id}</b> · {SOUNDS[id]?.hint ?? ""}</span>
                        </label>
                        <button type="button" className="tk-btn tk-btn-ghost !px-2 !py-1" aria-label={`Test ${SOUNDS[id]?.label ?? id}`} onClick={() => playSound(id, { force: true })}><Bell size={12} /> Test</button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </details>
          </div>
        </div>
      )}
      <div className="flex items-center gap-1 rounded-full border border-border bg-card p-1 shadow-lg">
        <button type="button" className="tk-btn tk-btn-ghost rounded-full" aria-label="Sound studio" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Music size={16} />
        </button>
        <button type="button" className="tk-btn tk-btn-primary rounded-full" aria-label={music.playing ? "Pause music" : "Play music"} aria-pressed={music.playing} onClick={musicToggle}>
          {music.playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
      </div>
    </div>
  );
}
