export type MoodDef = {
  label: string;
  hint: string;
  bpm: number;
  scale: number[];
  waveform: OscillatorType;
};

export const MOODS: Record<string, MoodDef> = {
  focus: {
    label: "Deep Focus",
    hint: "Warm D-minor pentatonic pulse for steady NOC triage",
    bpm: 72,
    scale: [293.66, 349.23, 392.0, 440.0, 523.25, 587.33],
    waveform: "sine",
  },
  calm: {
    label: "Night Watch",
    hint: "Low harmonic drift for overnight shift monitoring",
    bpm: 56,
    scale: [220.0, 261.63, 293.66, 329.63, 392.0, 440.0],
    waveform: "triangle",
  },
  ambient: {
    label: "Calm Drift",
    hint: "Soft major seventh chords with gentle breath spacing",
    bpm: 64,
    scale: [261.63, 329.63, 392.0, 493.88, 523.25, 659.25],
    waveform: "sine",
  },
  steady: {
    label: "Morning Shift",
    hint: "Clean crisp cadence for daytime ticket queues",
    bpm: 84,
    scale: [329.63, 392.0, 440.0, 493.88, 587.33, 659.25],
    waveform: "triangle",
  },
};
