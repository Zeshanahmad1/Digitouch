import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";

const MAX_SECONDS = 120;

function pickMimeType(): string {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg",
  ];
  for (const type of candidates) {
    if (
      typeof MediaRecorder !== "undefined" &&
      MediaRecorder.isTypeSupported?.(type)
    ) {
      return type;
    }
  }
  return "";
}

function extensionFor(mimeType: string) {
  if (mimeType.includes("webm")) return "webm";
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("ogg")) return "ogg";
  return "webm";
}

export function VoiceRecorderButton({
  disabled,
  onRecorded,
}: {
  disabled?: boolean;
  onRecorded: (dataUrl: string, fileName: string) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const finishRecording = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    setRecording(false);
    setSeconds(0);
  };

  const startRecording = async () => {
    setError(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setError("This browser cannot record audio.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        stopTracks();
        const reader = new FileReader();
        reader.onload = () => {
          const ext = extensionFor(recorder.mimeType || "audio/webm");
          onRecorded(String(reader.result), `voice-note-${Date.now()}.${ext}`);
        };
        reader.readAsDataURL(blob);
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
      setSeconds(0);
      timerRef.current = setInterval(() => {
        setSeconds((value) => {
          if (value + 1 >= MAX_SECONDS) {
            recorderRef.current?.stop();
            finishRecording();
            return 0;
          }
          return value + 1;
        });
      }, 1000);
    } catch {
      setError("Microphone access was denied.");
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    finishRecording();
  };

  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current);
      recorderRef.current?.stop();
      stopTracks();
    },
    [],
  );

  const label = recording
    ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
    : undefined;

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={recording ? "Stop recording" : "Record a voice note"}
        title={error ?? undefined}
        disabled={disabled}
        onClick={recording ? stopRecording : startRecording}
        className={`flex items-center gap-1.5 rounded-md border p-2.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
          recording
            ? "border-destructive/40 bg-destructive/10 text-destructive"
            : "border-border text-muted-foreground hover:bg-muted"
        }`}
      >
        {recording ? <Square size={15} /> : <Mic size={15} />}
        {label && <span className="font-mono tabular-nums">{label}</span>}
      </button>
      {error && (
        <p className="absolute bottom-full left-0 mb-1 w-max max-w-[180px] rounded bg-destructive px-2 py-1 text-[10px] font-bold text-destructive-foreground">
          {error}
        </p>
      )}
    </div>
  );
}
