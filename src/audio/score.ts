// "Signal & Clarity": a quiet, eight-bar ambient loop for analysis and presentations.
const bpm = 76;
const beat = 60 / bpm;
const sampleRate = 24_000;

type Bar = { bass: number; pad: number[]; melody: [beatOffset: number, midi: number][] };
const score: Bar[] = [
  { bass: 38, pad: [54, 57, 61, 64], melody: [[0.5, 69], [1.5, 76], [2.75, 73]] },
  { bass: 37, pad: [52, 57, 59, 64], melody: [[0.75, 71], [2.25, 69]] },
  { bass: 35, pad: [54, 57, 62, 64], melody: [[0.5, 66], [1.5, 73], [2.75, 74]] },
  { bass: 31, pad: [54, 57, 59, 62], melody: [[0.75, 69], [2.25, 67]] },
  { bass: 42, pad: [54, 57, 61, 64], melody: [[0.5, 69], [1.5, 76], [2.75, 78]] },
  { bass: 40, pad: [55, 59, 62, 66], melody: [[0.75, 78], [2.25, 76]] },
  { bass: 31, pad: [54, 55, 59, 62], melody: [[0.5, 74], [1.5, 71], [2.75, 69]] },
  { bass: 33, pad: [55, 57, 62, 64], melody: [[0.75, 71], [2, 73], [2.75, 69]] },
];

export async function renderScore(): Promise<AudioBuffer> {
  const duration = score.length * 4 * beat;
  const context = new OfflineAudioContext(1, Math.ceil(duration * sampleRate), sampleRate);
  const mix = context.createGain();
  mix.gain.setValueAtTime(0, 0);
  mix.gain.linearRampToValueAtTime(1, 0.1);
  mix.gain.setValueAtTime(1, duration - 0.18);
  mix.gain.linearRampToValueAtTime(0, duration);
  mix.connect(context.destination);

  function voice(midi: number, start: number, length: number, attack: number, level: number, type: OscillatorType) {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(level, start + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + length - 0.02);
    envelope.gain.linearRampToValueAtTime(0, start + length);
    oscillator.connect(envelope).connect(mix);
    oscillator.start(start);
    oscillator.stop(start + length);
  }

  score.forEach(({ bass, pad, melody }, bar) => {
    const start = bar * 4 * beat;
    voice(bass, start, 3.8 * beat, 0.22, 0.13, 'sine');
    pad.forEach((midi, i) => voice(midi, start + i * 0.045, 3.8 * beat, 0.52, 0.064, 'sine'));
    for (const [offset, midi] of melody) {
      const time = start + offset * beat;
      voice(midi, time, 0.88 * beat, 0.025, 0.12, 'triangle');
      voice(midi + 12, time, 0.36 * beat, 0.018, 0.028, 'sine');
      voice(midi, time + 0.29 * beat, 0.84 * beat, 0.04, 0.029, 'sine');
    }
  });
  return context.startRendering();
}
