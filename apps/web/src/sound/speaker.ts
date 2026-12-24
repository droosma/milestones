// The Web Audio of the sounds. A browser allows sound only after a tap, so the
// context is made in the first one. Before that, or without Web Audio, a sound
// is dropped: nothing is saved up and no error shows.

import { type SoundName, SOUNDS, type Voice } from './sounds';

let context: AudioContext | null = null;
/** All sounds go through it; dropping it silences what plays. */
let output: GainNode | null = null;

/** Plays one voice into `destination` at `start`, at `level` of its peak. */
function sing(
  audio: BaseAudioContext,
  destination: AudioNode,
  voice: Voice,
  start: number,
  level: number,
): void {
  const { wave, freq, to, at, length, peak } = voice;
  const begin = start + at;
  const end = begin + length;
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0, begin);
  gain.gain.linearRampToValueAtTime(peak * level, begin + Math.min(0.012, length / 4));
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  gain.connect(destination);

  let source: AudioScheduledSourceNode;
  let pitch: AudioParam;
  if (wave === 'noise') {
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * length), audio.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.random() * 2 - 1;
    }
    const noise = audio.createBufferSource();
    noise.buffer = buffer;
    const band = audio.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 0.8;
    noise.connect(band);
    band.connect(gain);
    source = noise;
    pitch = band.frequency;
  } else {
    const tone = audio.createOscillator();
    tone.type = wave;
    tone.connect(gain);
    source = tone;
    pitch = tone.frequency;
  }
  pitch.setValueAtTime(freq, begin);
  if (to !== undefined) {
    pitch.exponentialRampToValueAtTime(to, end);
  }
  source.start(begin);
  source.stop(end);
}

/** Schedules the sound `name` on `audio`, also an offline one that measures it. */
export function schedule(
  audio: BaseAudioContext,
  destination: AudioNode,
  name: SoundName,
  start: number,
  level: number,
): void {
  for (const voice of SOUNDS[name]) {
    sing(audio, destination, voice, start, level);
  }
}

function wake(): void {
  try {
    if (context === null) {
      // Lets music of another app play on, where the browser can tell (Safari).
      const session = (navigator as { audioSession?: { type: string } }).audioSession;
      if (session !== undefined) session.type = 'ambient';
      context = new AudioContext();
    }
    if (context.state !== 'running') {
      context.resume().catch(() => {});
    }
  } catch {
    // No Web Audio: the game goes on without sound.
  }
}

/** Wakes the sound at each tap or key: the first one allows it, and a later one
 *  brings it back after the browser paused it. Returns the removal. */
export function listenForTap(): () => void {
  const events = ['pointerup', 'click', 'keydown'] as const;
  for (const event of events) window.addEventListener(event, wake, true);
  return () => {
    for (const event of events) window.removeEventListener(event, wake, true);
  };
}

/** Plays `name` in `delay` seconds, if sound is allowed by now. */
export function play(name: SoundName, level: number, delay = 0): void {
  // A paused context would keep the sound and play it later.
  if (context === null || context.state !== 'running') return;
  try {
    if (output === null) {
      output = context.createGain();
      output.connect(context.destination);
    }
    schedule(context, output, name, context.currentTime + delay, level);
  } catch {
    // A sound that cannot be made is left out.
  }
}

/** Stops what plays or waits to play. */
export function silence(): void {
  try {
    output?.disconnect();
  } catch {
    // Nothing left to stop.
  }
  output = null;
}

/** Forgets the context, so each test starts before the first tap. */
export function resetSpeaker(): void {
  context = null;
  output = null;
}
