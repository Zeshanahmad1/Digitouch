// @ts-nocheck -- loosely typed live-event payloads (see the note at the top of src/App.tsx)
import { useEffect } from "react";
import { onLive } from "@/lib/live-events";
import { playSound, soundForNotification, soundForTicketEvent } from "@/lib/alert-sounds";

/** Plays the right alert sound for live events: alarms (by severity), new tickets, customer replies, SLA, escalations, assignments. Renders nothing. */
export function SoundEvents() {
  useEffect(() => {
    const offs = [
      onLive("tickets-changed", (e) => { const id = soundForTicketEvent(String(e?.reason ?? ""), e?.severity); if (id) playSound(id); }),
      onLive("followup", () => playSound("followup")),
      onLive("notify", (e) => playSound(soundForNotification(String(e?.title ?? "")))),
    ];
    return () => offs.forEach((off) => off());
  }, []);
  return null;
}
