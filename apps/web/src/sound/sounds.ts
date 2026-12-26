// The sounds of the game, as data: own short tones and noise, made in the
// browser. No file and nothing of anyone else.

export type SoundName =
  | 'draw'
  | 'discard'
  | 'add'
  | 'milestone'
  | 'deal'
  | 'block'
  | 'pass'
  | 'your-turn'
  | 'hand-end'
  | 'win'
  | 'lose';

/** One voice of a sound. Times are in seconds from its start, `peak` is the
 *  loudest gain, where 1 is full scale. `freq` of noise is the middle of the
 *  band it passes. With `to` the pitch glides there. */
export type Voice = {
  wave: 'sine' | 'triangle' | 'noise';
  freq: number;
  to?: number;
  at: number;
  length: number;
  peak: number;
};

const note = (freq: number, at: number, length: number, peak: number): Voice => ({
  wave: 'sine',
  freq,
  at,
  length,
  peak,
});

const paper = (freq: number, at: number, length: number, peak: number, to?: number): Voice => ({
  wave: 'noise',
  freq,
  at,
  length,
  peak,
  ...(to !== undefined && { to }),
});

export const SOUNDS: Record<SoundName, readonly Voice[]> = {
  // A card sliding off the pile: noise that rises.
  draw: [paper(1500, 0, 0.11, 0.12, 3200)],
  // A card landing: noise that falls, over a low tap.
  discard: [paper(2200, 0, 0.09, 0.11, 900), note(170, 0.02, 0.07, 0.08)],
  // A card joining a meld: a tap and a small high note.
  add: [paper(1800, 0, 0.05, 0.09), note(660, 0.03, 0.12, 0.08)],
  // Cards laid down, and three notes up.
  milestone: [
    paper(1600, 0, 0.08, 0.09),
    note(523.25, 0.04, 0.22, 0.11),
    note(659.25, 0.13, 0.22, 0.11),
    note(783.99, 0.22, 0.34, 0.11),
  ],
  // A short riffle of four cards, as one sound.
  deal: [0, 0.07, 0.14, 0.21].map((at) => paper(2000, at, 0.09, 0.09, 1400)),
  // A dull double knock.
  block: [
    { wave: 'triangle', freq: 196, to: 147, at: 0, length: 0.11, peak: 0.14 },
    { wave: 'triangle', freq: 165, to: 123, at: 0.11, length: 0.14, peak: 0.14 },
  ],
  // Two knocks that step up: a penalty handed to the next player.
  pass: [
    { wave: 'triangle', freq: 247, to: 330, at: 0, length: 0.1, peak: 0.14 },
    { wave: 'triangle', freq: 370, to: 494, at: 0.09, length: 0.15, peak: 0.14 },
  ],
  'your-turn': [note(587.33, 0, 0.18, 0.14), note(880, 0.12, 0.3, 0.14)],
  'hand-end': [note(659.25, 0, 0.25, 0.1), note(523.25, 0.16, 0.4, 0.1)],
  win: [
    note(523.25, 0, 0.2, 0.12),
    note(659.25, 0.12, 0.2, 0.12),
    note(783.99, 0.24, 0.2, 0.12),
    note(1046.5, 0.36, 0.55, 0.12),
  ],
  // Two soft notes a small step down: kind, no mocking slide.
  lose: [note(440, 0, 0.35, 0.09), note(392, 0.25, 0.6, 0.09)],
};

/** How long a sound lasts, in seconds. */
export function lengthOf(name: SoundName): number {
  return Math.max(...SOUNDS[name].map((voice) => voice.at + voice.length));
}
