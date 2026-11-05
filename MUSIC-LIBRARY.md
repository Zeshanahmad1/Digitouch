# Music Library (Sound studio -> "Library")

New in the Sound studio (bottom-right music button): a **Library** tab with 3 folders, 9 original tracks.

| Folder | Style | Tempo |
|---|---|---|
| `src/assets/music/vita-mahjong/` | soft acoustic-guitar fingerpicking, calm puzzle-game feel | 64-76 BPM |
| `src/assets/music/dopamine/` | bright, bouncy, major key, light beat | 118-126 BPM |
| `src/assets/music/serotonin/` | warm maj7 chords, soft pads and bells | 56-64 BPM |

All tracks were synthesised from scratch (no samples, no copyrighted melodies), so they are safe to ship.
The real Vita Mahjong soundtrack is commercial and cannot be copied; these are the same relaxing guitar style, written new.

## Add your own music / a new folder
1. Put the mp3 in `artifacts/operation-database-system/src/assets/music/<folder>/`
2. Nothing else: the app finds every .mp3 there by itself and bundles it into the build (so it can never be "not found" on the server).
   For a new folder you may add a nicer label in `FOLDER_INFO` in `src/lib/music-engine.ts`.
3. Rebuild: `pnpm --filter @workspace/operation-database-system run build`
Only add music you have the right to use.

## Code
- `src/lib/music-engine.ts` - bundled library, fast start, prefetch of the next track, no dropped clicks
- `src/components/sound-dock.tsx` - Sound studio design (now playing card, Melody/Library/My music, folder chips, track list, volume, alert sounds)
- `tools/make_music.py` - the generator (re-run to make new variations)
