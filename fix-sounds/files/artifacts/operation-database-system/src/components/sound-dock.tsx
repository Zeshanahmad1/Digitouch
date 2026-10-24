// @ts-nocheck -- UI only; the sound logic is typed in src/lib (see the note at the top of src/App.tsx)
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Bell, Music, Pause, Play, SkipForward, Trash2, Upload, Volume2, VolumeX, X } from "lucide-react";
import { MOODS } from "@/lib/music-theory";
import { SOUNDS, SOUND_IDS, playSound } from "@/lib/alert-sounds";
import { getPrefs, setPrefs, subscribePrefs } from "@/lib/sound-prefs";
import { addTracks, getMusicState, musicToggle, nextTrack, removeTrack, setMood, setSource, subscribeMusic, wireMusic } from "@/lib/music-engine";
import { notificationSoundsOn } from "@/lib/notification-sound";

const GROUPS = ["Alarms", "Tickets", "Team"];

function VolumeRow({ label, value, onChange, icon }) {
  const pct = Math.round(value * 100);
  const step = (d) => onChange(Math.max(0, Math.min(1, Math.round((value + d) * 10) / 10)));
  return (
    <div className="flex items-center gap-2">
      <span className="w-5 text-muted-foreground" aria-hidden="true">{icon}</span>
      <button type="button" className="tk-btn tk-btn-ghost" aria-label={`${label} down`} onClick={() => step(-0.1)}>−</button>
      <input type="range" min="0" max="100" step="1" value={pct} aria-label={label} className="min-w-0 flex-1" onChange={(e) => onChange(Number(e.target.value) / 100)} />
      <button type="button" className="tk-btn tk-btn-ghost" aria-label={`${label} up`} onClick={() => step(0.1)}>+</button>
      <span className="w-9 text-right text-[11px] tabular-nums">{pct}%</span>
    </div>
  );
}

/** Bottom-right player: music play / pause, mood, volume, your own tracks, and the alert sounds (volume, on/off, test). */
export function SoundDock() {
  const prefs = useSyncExternalStore(subscribePrefs, getPrefs);
  const music = useSyncExternalStore(subscribeMusic, getMusicState);
  const [open, setOpen] = useState(false);
  const file = useRef(null);
  useEffect(() => { wireMusic(); }, []);
  const mine = prefs.source === "mine";
  const alertsOff = !notificationSoundsOn();

  return (
    <div className="fixed bottom-[4.75rem] right-4 z-[58] flex flex-col items-end gap-2 print:hidden">
      {open && (
        <div role="dialog" aria-label="Sound studio" className="max-h-[75vh] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-border bg-card p-3 shadow-xl">
          <div className="flex items-center justify-between">
            <p className="text-sm font-extrabold">Sound studio</p>
            <button type="button" className="tk-btn tk-btn-ghost" aria-label="Close" onClick={() => setOpen(false)}><X size={14} /></button>
          </div>

          <p className="mt-2 text-xs font-bold">Music</p>
          <p className="text-[11px] text-muted-foreground">{music.playing ? `Playing: ${music.nowPlaying}` : "Stopped"}</p>
          <div className="mt-1 flex items-center gap-2">
            <button type="button" className="tk-btn" aria-pressed={music.playing} onClick={musicToggle}>
              {music.playing ? <Pause size={14} /> : <Play size={14} />} {music.playing ? "Pause" : "Play"}
            </button>
            {mine && <button type="button" className="tk-btn tk-btn-ghost" onClick={() => void nextTrack()} disabled={music.tracks.length < 2}><SkipForward size={14} /> Next</button>}
          </div>
          <div className="mt-2 flex gap-1" role="group" aria-label="Music source">
            <button type="button" className="tk-btn tk-btn-ghost" aria-pressed={!mine} onClick={() => setSource("built-in")}>Built-in melody</button>
            <button type="button" className="tk-btn tk-btn-ghost" aria-pressed={mine} onClick={() => setSource("mine")}>My music</button>
          </div>
          {!mine && (
            <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label="Mood">
              {Object.entries(MOODS).map(([key, m]) => (
                <button key={key} type="button" title={m.hint} className="tk-btn tk-btn-ghost" aria-pressed={prefs.mood === key} onClick={() => setMood(key)}>{m.label}</button>
              ))}
            </div>
          )}
          {!mine && <p className="mt-1 text-[11px] text-muted-foreground">{MOODS[prefs.mood].label}: {MOODS[prefs.mood].hint} · {MOODS[prefs.mood].bpm} BPM</p>}
          <div className="mt-2"><VolumeRow label="Music volume" value={prefs.musicVolume} icon={prefs.musicVolume === 0 ? <VolumeX size={14} /> : <Music size={14} />} onChange={(v) => setPrefs({ musicVolume: v })} /></div>

          {mine && (
            <div className="mt-2">
              <input ref={file} type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac" multiple hidden onChange={(e) => { if (e.target.files?.length) void addTracks(e.target.files); e.target.value = ""; }} />
              <button type="button" className="tk-btn tk-btn-ghost" onClick={() => file.current?.click()}><Upload size={14} /> Add music from this device</button>
              <p className="mt-1 text-[11px] text-muted-foreground">Files stay in this browser only (up to 12 tracks, 30 MB each). Use music you have the right to play.</p>
              {music.tracks.map((t) => (
                <div key={t.id} className="mt-1 flex items-center gap-1 text-[11px]">
                  <button type="button" className="min-w-0 flex-1 truncate text-left font-bold" aria-pressed={prefs.trackId === t.id} onClick={() => { setPrefs({ trackId: t.id }); if (music.playing) void nextTrack().then(() => undefined); }}>
                    {prefs.trackId === t.id ? "▶ " : ""}{t.name}
                  </button>
                  <button type="button" className="tk-btn tk-btn-ghost" aria-label={`Remove ${t.name}`} onClick={() => void removeTrack(t.id)}><Trash2 size={12} /></button>
                </div>
              ))}
              {!music.tracks.length && <p className="mt-1 text-[11px]">No tracks yet.</p>}
            </div>
          )}
          {music.error && <p role="alert" className="mt-2 text-[11px] font-bold text-destructive">{music.error}</p>}

          <p className="mt-3 text-xs font-bold">Alert sounds</p>
          {alertsOff && <p className="text-[11px] font-bold text-destructive">Notification sounds are switched off in Settings, so nothing below will play.</p>}
          <div className="mt-1"><VolumeRow label="Alert volume" value={prefs.alertVolume} icon={prefs.alertVolume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />} onChange={(v) => setPrefs({ alertVolume: v })} /></div>
          <p className="text-[11px] text-muted-foreground">The music lowers itself while an alert plays.</p>
          {GROUPS.map((g) => (
            <div key={g} className="mt-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{g}</p>
              {SOUND_IDS.filter((id) => SOUNDS[id].group === g).map((id) => (
                <div key={id} className="flex items-center gap-2 py-0.5 text-[11px]">
                  <label className="flex min-w-0 flex-1 items-center gap-2">
                    <input type="checkbox" checked={!prefs.muted[id]} onChange={(e) => setPrefs({ muted: { ...prefs.muted, [id]: !e.target.checked } })} />
                    <span className="truncate"><b>{SOUNDS[id].label}</b> · {SOUNDS[id].hint}</span>
                  </label>
                  <button type="button" className="tk-btn tk-btn-ghost" aria-label={`Test ${SOUNDS[id].label}`} onClick={() => playSound(id, { force: true })}><Bell size={12} /> Test</button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center gap-1 rounded-full border border-border bg-card p-1 shadow-lg">
        <button type="button" className="tk-btn tk-btn-ghost rounded-full" aria-label="Sound studio" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Music size={16} />
        </button>
        <button type="button" className="tk-btn rounded-full" aria-label={music.playing ? "Pause music" : "Play music"} aria-pressed={music.playing} onClick={musicToggle}>
          {music.playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
      </div>
    </div>
  );
}
