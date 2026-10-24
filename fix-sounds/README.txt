SOUND STUDIO  (independent of the other fixes; run from the project root, the folder that contains "artifacts/")

  unzip -o fix-sounds.zip
  node fix-sounds/apply_sounds.mjs
  pnpm --filter @workspace/api-server run check
  pnpm --filter @workspace/operation-database-system run typecheck

Restart the app. Bottom-right, above the assistant button, you get a small player:
  music note = open the Sound studio      play button = start / pause the music
Inside: music mood (Relax / Balance / Energy) or "My music" (add files from your device), music volume - / + / slider,
alert volume, and every alert sound with an on/off tick and a Test button.
If "Notification sounds" is off in Settings, no alert sound plays at all (the studio tells you).
